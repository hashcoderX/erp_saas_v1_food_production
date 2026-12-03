<?php

namespace App\Services\Accounting;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Exceptions report: the things a reviewer should look at, taken from the audit log and the bank ledger.
 *
 * Routine entries (attendance marked, normal payroll approval, a completed bank reconciliation) are left out.
 * What stays is what breaks the normal flow: money records deleted, stock taken that the system did not have,
 * approvals reversed, failed Super Admin confirmations, bank balances changed outside the app, and so on.
 * Each item also gets a flag when it happened out of hours (before 06:00, after 22:00, or on a Sunday).
 */
class ExceptionsReport
{
    /** action => [category, severity, plain label]. Actions not listed here are routine and not reported. */
    private const RULES = [
        'deleted' => ['Money record deleted', 'high', 'Posted money record deleted'],
        'stock_shortage' => ['Stock shortage', 'high', 'More stock taken than the system showed'],
        'superadmin_confirm_failed' => ['Access and security', 'high', 'Wrong Super Admin confirmation'],
        'password_reset_refused' => ['Access and security', 'high', 'Password reset refused'],
        'bank_reconciliation_undone' => ['Bank', 'high', 'Bank reconciliation undone'],
        'payroll_deleted' => ['Payroll', 'medium', 'Payroll record deleted'],
        'attendance_changed' => ['Attendance', 'medium', 'Attendance changed after it was marked'],
        'attendance_deleted' => ['Attendance', 'medium', 'Attendance record deleted'],
        'password_reset' => ['Access and security', 'medium', 'Password reset by someone else'],
        'account_unlocked' => ['Access and security', 'medium', 'Sign-in lockout lifted'],
        'superadmin_confirmed' => ['Access and security', 'low', 'Super Admin approved a widget change'],
        'signed_out_everywhere' => ['Access and security', 'low', 'Signed out on every device'],
    ];

    /** Payroll moves that undo an earlier decision. */
    private const PAYROLL_REVERSALS = ['approved' => ['pending', 'rejected'], 'paid' => ['pending', 'approved', 'rejected']];

    public const SEVERITY_ORDER = ['high' => 0, 'medium' => 1, 'low' => 2];

    public function build(string $from, string $to): array
    {
        $start = Carbon::parse($from)->startOfDay();
        $end = Carbon::parse($to)->endOfDay();

        $items = array_merge($this->fromAuditLog($start, $end), $this->fromBankLedger($start, $end));

        usort($items, fn ($a, $b) => [self::SEVERITY_ORDER[$a['severity']], $b['at']] <=> [self::SEVERITY_ORDER[$b['severity']], $a['at']]);

        $bySeverity = ['high' => 0, 'medium' => 0, 'low' => 0];
        $byCategory = [];
        $byUser = [];
        $outOfHours = 0;
        foreach ($items as $i) {
            $bySeverity[$i['severity']]++;
            $byCategory[$i['category']] ??= ['category' => $i['category'], 'count' => 0, 'high' => 0];
            $byCategory[$i['category']]['count']++;
            $byCategory[$i['category']]['high'] += $i['severity'] === 'high' ? 1 : 0;
            $u = $i['user'] ?: 'Not signed in / outside the app';
            $byUser[$u] ??= ['user' => $u, 'count' => 0, 'high' => 0, 'out_of_hours' => 0];
            $byUser[$u]['count']++;
            $byUser[$u]['high'] += $i['severity'] === 'high' ? 1 : 0;
            $byUser[$u]['out_of_hours'] += $i['out_of_hours'] ? 1 : 0;
            $outOfHours += $i['out_of_hours'] ? 1 : 0;
        }
        usort($byCategory, fn ($a, $b) => [$b['high'], $b['count']] <=> [$a['high'], $a['count']]);
        usort($byUser, fn ($a, $b) => [$b['high'], $b['count']] <=> [$a['high'], $a['count']]);

        return [
            'company' => (function () { $c = DB::table('companies')->orderBy('id')->first(['name', 'address']); return ['name' => $c->name ?? '', 'address' => $c->address ?? '']; })(),
            'from' => $start->toDateString(),
            'to' => $end->toDateString(),
            'totals' => ['items' => count($items), 'out_of_hours' => $outOfHours] + $bySeverity,
            'by_category' => array_values($byCategory),
            'by_user' => array_values($byUser),
            'items' => $items,
            'notes' => [
                'Routine activity (attendance marked, normal payroll approvals, completed bank reconciliations) is not listed.',
                'Out of hours means before 06:00, after 22:00, or on a Sunday.',
                'Bank lines come from the bank ledger, which records every change to a bank balance — including changes made directly in the database.',
            ],
        ];
    }

    private function fromAuditLog(Carbon $start, Carbon $end): array
    {
        if (!Schema::hasTable('audit_logs')) {
            return [];
        }

        $rows = DB::table('audit_logs')
            ->whereBetween('created_at', [$start, $end])
            ->orderByDesc('created_at')
            ->limit(5000)
            ->get();

        $items = [];
        foreach ($rows as $r) {
            $rule = self::RULES[$r->action] ?? null;
            $before = $r->before ? json_decode($r->before, true) : null;
            $after = $r->after ? json_decode($r->after, true) : null;

            if (!$rule && str_starts_with($r->action, 'payroll_')) {
                $was = (string) ($before['status'] ?? '');
                $now = (string) ($after['status'] ?? substr($r->action, 8));
                if (in_array($now, self::PAYROLL_REVERSALS[$was] ?? [], true)) {
                    $rule = ['Payroll', 'high', "Payroll decision reversed ({$was} → {$now})"];
                }
            }
            if (!$rule) {
                continue;
            }

            [$category, $severity, $label] = $rule;
            // A money delete without a reason should never happen (the guard requires one), so flag it louder.
            $flags = [];
            if ($r->action === 'deleted' && trim((string) $r->reason) === '') {
                $flags[] = 'No reason given';
            }

            $items[] = $this->item(
                'audit-' . $r->id,
                $r->created_at,
                $category,
                $severity,
                $label,
                (string) $r->summary,
                $r->user_name,
                $this->subject($r->subject_type, $r->subject_id),
                $r->reason,
                $before,
                $after,
                $r->ip,
                $flags,
            );
        }

        return $items;
    }

    private function fromBankLedger(Carbon $start, Carbon $end): array
    {
        if (!Schema::hasTable('bank_ledger_entries')) {
            return [];
        }

        $rows = DB::table('bank_ledger_entries as l')
            ->join('company_bank_accounts as a', 'a.id', '=', 'l.company_bank_account_id')
            ->leftJoin('users as u', 'u.id', '=', 'l.user_id')
            ->whereBetween('l.created_at', [$start, $end])
            ->where(function ($q) {
                $q->where('l.description', 'like', 'Balance changed outside the app%')
                    ->orWhere('l.description', 'like', 'Bank balance edited in company settings%')
                    ->orWhere('l.source', 'bank_adjustment');
            })
            ->orderByDesc('l.created_at')
            ->limit(2000)
            ->get(['l.*', 'a.bank_name', 'a.account_no', 'u.name as user_name']);

        $items = [];
        foreach ($rows as $r) {
            $outside = str_starts_with((string) $r->description, 'Balance changed outside the app');
            $edited = str_starts_with((string) $r->description, 'Bank balance edited in company settings');
            [$severity, $label] = match (true) {
                $outside => ['high', 'Bank balance changed outside the app'],
                $edited => ['high', 'Bank balance typed over in company settings'],
                default => ['medium', 'Manual bank adjustment'],
            };
            $account = trim(($r->bank_name ?? 'Bank') . ' ' . ($r->account_no ?? ''));
            $amount = (float) $r->amount;
            $items[] = $this->item(
                'bank-' . $r->id,
                $r->created_at,
                'Bank',
                $severity,
                $label,
                "{$account}: " . ($amount >= 0 ? '+' : '−') . number_format(abs($amount), 2) . ', balance now ' . number_format((float) $r->balance_after, 2) . ($r->description ? " · {$r->description}" : ''),
                $r->user_name,
                ['type' => 'Bank account', 'id' => (int) $r->company_bank_account_id, 'label' => $account],
                null,
                ['balance' => round((float) $r->balance_after - $amount, 2)],
                ['balance' => (float) $r->balance_after, 'change' => $amount],
                null,
                $outside ? ['No user — direct database change'] : [],
            );
        }

        return $items;
    }

    private function item(string $id, string $at, string $category, string $severity, string $label, string $summary, ?string $user, ?array $subject, ?string $reason, ?array $before, ?array $after, ?string $ip, array $flags): array
    {
        $t = Carbon::parse($at);
        $outOfHours = $t->hour < 6 || $t->hour >= 22 || $t->isSunday();
        if ($outOfHours) {
            $flags[] = 'Out of hours';
        }

        return [
            'id' => $id,
            'at' => $t->toDateTimeString(),
            'category' => $category,
            'severity' => $severity,
            'label' => $label,
            'summary' => $summary,
            'user' => $user,
            'subject' => $subject,
            'reason' => $reason,
            'changes' => $this->changes($before, $after),
            'ip' => $ip,
            'flags' => $flags,
            'out_of_hours' => $outOfHours,
        ];
    }

    /** Field-by-field view of before/after, so the reviewer sees exactly what changed. */
    private function changes(?array $before, ?array $after): array
    {
        $skip = ['created_at', 'updated_at', 'deleted_at'];
        $keys = array_values(array_diff(array_unique(array_merge(array_keys($before ?? []), array_keys($after ?? []))), $skip));
        $out = [];
        foreach (array_slice($keys, 0, 40) as $k) {
            $b = $before[$k] ?? null;
            $a = $after[$k] ?? null;
            if (is_array($b) || is_array($a)) {
                continue;
            }
            $out[] = ['field' => $k, 'before' => $b, 'after' => $a, 'changed' => $before !== null && $after !== null && (string) $b !== (string) $a];
        }

        return $out;
    }

    private function subject(?string $type, ?int $id): ?array
    {
        if (!$type) {
            return null;
        }
        $base = class_basename($type);
        $label = trim(preg_replace('/(?<!^)[A-Z]/', ' $0', $base));

        return ['type' => $label, 'id' => $id, 'label' => $label . ($id ? " #{$id}" : '')];
    }
}
