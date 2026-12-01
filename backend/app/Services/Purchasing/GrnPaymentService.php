<?php

namespace App\Services\Purchasing;

use App\Models\Company;
use App\Models\CompanyBankAccount;
use App\Models\GoodsReceivedNote;
use App\Models\GrnPayment;
use App\Models\MainCashTransaction;
use App\Models\PurchaseOrder;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Supplier payments for GRNs, kept apart from the GRN so that money moves only after approval.
 *
 * Accounting:
 *  - When goods are received the supplier is owed the GRN amount (accounts payable goes up).
 *  - Raising a payment is a request only: no balance changes and the payable stays open.
 *  - Approving it records the payment: Dr Accounts payable (supplier), Cr Cash / Bank / Cheques.
 *    The paying account is reduced, the supplier's outstanding goes down and the GRN is marked paid.
 *  - Rejecting it changes nothing in the books.
 */
class GrnPaymentService
{
    public const TYPES = ['cash', 'bank_transfer', 'bank_deposit', 'cheque', 'party_cheque', 'card'];

    public const TYPE_LABELS = [
        'cash' => 'Cash',
        'bank_transfer' => 'Bank transfer',
        'bank_deposit' => 'Bank deposit',
        'cheque' => 'Company cheque',
        'party_cheque' => 'Customer cheque',
        'card' => 'Card',
    ];

    /** Which company balance a payment type is paid from. */
    public static function balanceField(string $type): ?string
    {
        return match ($type) {
            'cash' => 'current_cash_balance',
            'cheque', 'party_cheque' => 'current_cheque_balance',
            'bank_transfer', 'bank_deposit', 'card' => 'current_bank_balance',
            default => null,
        };
    }

    public static function usesBankAccount(string $type): bool
    {
        return in_array($type, ['bank_transfer', 'bank_deposit'], true);
    }

    /** Amount still free to request: net amount less approved and pending payments. */
    public function unrequestedAmount(GoodsReceivedNote $grn, ?int $ignorePaymentId = null): float
    {
        $pending = (float) $grn->payments()
            ->where('status', 'pending')
            ->when($ignorePaymentId, fn ($q) => $q->where('id', '!=', $ignorePaymentId))
            ->sum('amount');

        return round(max((float) $grn->net_amount - (float) $grn->paid_amount - $pending, 0), 2);
    }

    /**
     * Raise a payment for approval. Nothing is deducted here.
     *
     * @param  array{payment_type:string, amount:float|int|string, company_id?:int|null, bank_account_id?:int|null, reference?:string|null, bank_name?:string|null, cheque_number?:string|null, cheque_date?:string|null, payment_date?:string|null, note?:string|null}  $data
     */
    public function raise(GoodsReceivedNote $grn, array $data, string $source, ?int $userId): GrnPayment
    {
        $type = (string) ($data['payment_type'] ?? '');
        $amount = round((float) ($data['amount'] ?? 0), 2);

        if (!in_array($type, self::TYPES, true)) {
            $this->fail('payment_type', 'Choose how the supplier is paid.');
        }
        if ($amount <= 0) {
            $this->fail('amount', 'The payment amount must be more than zero.');
        }

        $free = $this->unrequestedAmount($grn);
        if ($amount - $free > 0.004) {
            $this->fail('amount', 'Only LKR ' . number_format($free, 2) . ' of ' . $grn->grn_number . ' is left to pay, counting payments already waiting for approval.');
        }

        $companyId = (int) ($data['company_id'] ?? 0) ?: null;
        $bankAccountId = (int) ($data['bank_account_id'] ?? 0) ?: null;
        if (self::usesBankAccount($type)) {
            $account = $bankAccountId ? CompanyBankAccount::find($bankAccountId) : null;
            if (!$account) {
                $this->fail('bank_account_id', 'Choose the bank account the money goes out from.');
            }
            $companyId = (int) $account->company_id;
        } elseif (!$companyId) {
            $this->fail('company_id', 'Choose the company account the money goes out from.');
        }

        $supplierId = PurchaseOrder::whereKey($grn->purchase_order_id)->value('supplier_id');

        return GrnPayment::create([
            'payment_number' => $this->nextNumber(),
            'goods_received_note_id' => $grn->id,
            'supplier_id' => $supplierId,
            'source' => $source,
            'payment_type' => $type,
            'amount' => $amount,
            'company_id' => $companyId,
            'bank_account_id' => self::usesBankAccount($type) ? $bankAccountId : null,
            'reference' => $this->clean($data['reference'] ?? null),
            'bank_name' => $this->clean($data['bank_name'] ?? null),
            'cheque_number' => $this->clean($data['cheque_number'] ?? null),
            'cheque_date' => $data['cheque_date'] ?? null,
            'payment_date' => $data['payment_date'] ?? now()->toDateString(),
            'note' => $this->clean($data['note'] ?? null),
            'status' => 'pending',
            'requested_by' => $userId,
        ]);
    }

    /** Approve: take the money out of the chosen account and settle the supplier's payable. */
    public function approve(GrnPayment $payment, ?int $userId, ?string $note = null): GrnPayment
    {
        return DB::transaction(function () use ($payment, $userId, $note) {
            /** @var GrnPayment $payment */
            $payment = GrnPayment::query()->lockForUpdate()->findOrFail($payment->id);
            if ($payment->status !== 'pending') {
                $this->fail('status', "{$payment->payment_number} was already {$payment->status}.");
            }

            /** @var GoodsReceivedNote $grn */
            $grn = GoodsReceivedNote::query()->lockForUpdate()->findOrFail($payment->goods_received_note_id);
            if ($grn->store_status === 'rejected') {
                $this->fail('grn', "The store sent {$grn->grn_number} back to purchasing. Approve the payment after the GRN is corrected and accepted.");
            }

            $amount = round((float) $payment->amount, 2);
            $due = round(max((float) $grn->net_amount - (float) $grn->paid_amount, 0), 2);
            if ($amount - $due > 0.004) {
                $this->fail('amount', "{$grn->grn_number} has only LKR " . number_format($due, 2) . ' left to pay. Reject this payment and raise a new one for the right amount.');
            }

            [$sourceLabel, $company] = $this->takeMoney($payment, $amount);
            $supplierName = $payment->supplier?->name ?? PurchaseOrder::with('supplier')->find($grn->purchase_order_id)?->supplier?->name;
            $typeLabel = self::TYPE_LABELS[$payment->payment_type] ?? $payment->payment_type;

            $cash = MainCashTransaction::create([
                'date' => $payment->payment_date ?? now(),
                'type' => 'out',
                'amount' => $amount,
                'reference' => $payment->reference ?: $payment->payment_number,
                'note' => "GRN payment {$payment->payment_number} · {$grn->grn_number}"
                    . ($supplierName ? " · {$supplierName}" : '')
                    . " · {$typeLabel} from {$sourceLabel}",
                'created_by' => $userId,
            ]);

            $oldPayable = round(max((float) $grn->net_amount - (float) $grn->paid_amount, 0), 2);
            $paid = round((float) $grn->paid_amount + $amount, 2);
            $net = (float) $grn->net_amount;
            $grn->update([
                'paid_amount' => $paid,
                'payment_status' => $paid + 0.004 >= $net ? 'paid' : ($paid > 0 ? 'partial' : 'unpaid'),
                'paid_at' => $payment->payment_date ?? now(),
                'payment_company_id' => $grn->payment_company_id ?: $company?->id,
                'payment_note' => trim(($grn->payment_note ? $grn->payment_note . "\n" : '')
                    . "{$payment->payment_number}: LKR " . number_format($amount, 2) . " by {$typeLabel} from {$sourceLabel}"),
            ]);
            $this->moveSupplierOutstanding((int) $grn->purchase_order_id, round(max($net - $paid, 0), 2) - $oldPayable);

            $payment->update([
                'status' => 'approved',
                'decided_by' => $userId,
                'decided_at' => now(),
                'decision_note' => $this->clean($note),
                'main_cash_transaction_id' => $cash->id,
            ]);

            return $payment->fresh();
        });
    }

    public function reject(GrnPayment $payment, ?int $userId, string $reason): GrnPayment
    {
        return DB::transaction(function () use ($payment, $userId, $reason) {
            $payment = GrnPayment::query()->lockForUpdate()->findOrFail($payment->id);
            if ($payment->status !== 'pending') {
                $this->fail('status', "{$payment->payment_number} was already {$payment->status}.");
            }
            $payment->update([
                'status' => 'rejected',
                'decided_by' => $userId,
                'decided_at' => now(),
                'decision_note' => $this->clean($reason),
            ]);

            return $payment->fresh();
        });
    }

    /** Balance the payment would come out of, for the approval screen. */
    public function sourceBalance(GrnPayment $payment): array
    {
        if (self::usesBankAccount($payment->payment_type)) {
            $account = $payment->bankAccount;

            return [
                'label' => $account ? trim(($account->bank_name ?? 'Bank') . ' ' . ($account->account_no ?? '')) : 'Bank account',
                'ledger' => 'Bank',
                'available' => $account ? round((float) $account->current_balance, 2) : null,
            ];
        }

        $field = self::balanceField($payment->payment_type);
        $company = $payment->company;
        $ledger = match ($field) {
            'current_cash_balance' => 'Cash in hand',
            'current_cheque_balance' => 'Cheques',
            default => 'Bank',
        };

        return [
            'label' => ($company?->name ?? 'Company') . ' · ' . strtolower($ledger),
            'ledger' => $ledger,
            'available' => $company && $field ? round((float) $company->{$field}, 2) : null,
        ];
    }

    /** @return array{0:string, 1:?Company} */
    private function takeMoney(GrnPayment $payment, float $amount): array
    {
        if (self::usesBankAccount($payment->payment_type)) {
            $account = CompanyBankAccount::query()->lockForUpdate()->find($payment->bank_account_id);
            if (!$account) {
                $this->fail('bank_account_id', 'The bank account on this payment no longer exists. Reject it and raise a new one.');
            }
            $available = round((float) $account->current_balance, 2);
            if ($available + 0.004 < $amount) {
                $this->fail('amount', 'Not enough money in ' . ($account->bank_name ?? 'the bank account') . ' ' . ($account->account_no ?? '') . '. Available: LKR ' . number_format($available, 2) . '.');
            }
            $account->update(['current_balance' => round($available - $amount, 2)]);

            $company = $account->company_id ? Company::query()->lockForUpdate()->find($account->company_id) : null;
            if ($company) {
                $company->update(['current_bank_balance' => round((float) $company->bankAccounts()->sum('current_balance'), 2)]);
            }

            return [trim(($account->bank_name ?? 'Bank') . ' ' . ($account->account_no ?? '')), $company];
        }

        $field = self::balanceField($payment->payment_type);
        $company = $payment->company_id ? Company::query()->lockForUpdate()->find($payment->company_id) : null;
        if (!$company || !$field) {
            $this->fail('company_id', 'The company account on this payment no longer exists. Reject it and raise a new one.');
        }
        $available = round((float) $company->{$field}, 2);
        if ($available + 0.004 < $amount) {
            $what = match ($field) {
                'current_cash_balance' => 'cash',
                'current_cheque_balance' => 'cheque balance',
                default => 'bank balance',
            };
            $this->fail('amount', "Not enough {$what} in {$company->name}. Available: LKR " . number_format($available, 2) . '.');
        }
        $company->update([$field => round($available - $amount, 2)]);

        $ledger = match ($field) {
            'current_cash_balance' => 'cash',
            'current_cheque_balance' => 'cheques',
            default => 'bank',
        };

        return ["{$company->name} {$ledger}", $company];
    }

    private function moveSupplierOutstanding(int $purchaseOrderId, float $delta): void
    {
        $delta = round($delta, 2);
        if ($delta === 0.0) {
            return;
        }
        $supplier = PurchaseOrder::with('supplier')->find($purchaseOrderId)?->supplier;
        if ($supplier) {
            $supplier->update(['outstanding_balance' => max(0, round((float) $supplier->outstanding_balance + $delta, 2))]);
        }
    }

    private function nextNumber(): string
    {
        $prefix = 'GP-' . now()->format('Ym') . '-';
        $last = GrnPayment::where('payment_number', 'like', $prefix . '%')->lockForUpdate()->orderByDesc('id')->value('payment_number');
        $next = $last ? ((int) substr($last, strlen($prefix))) + 1 : 1;

        return $prefix . str_pad((string) $next, 4, '0', STR_PAD_LEFT);
    }

    private function clean(?string $value): ?string
    {
        $value = trim((string) $value);

        return $value === '' ? null : $value;
    }

    private function fail(string $field, string $message): never
    {
        throw ValidationException::withMessages([$field => [$message]]);
    }
}
