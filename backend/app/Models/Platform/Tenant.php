<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/** A company using Ceylon ERP as a service. Stored in the platform database, not in any company's database. */
class Tenant extends Model
{
    // Lifecycle of the company's system (status).
    public const AWAITING_CARD = 'awaiting_card'; // registered; card not saved yet, no database yet
    public const PENDING = 'pending';             // card saved; waiting for setup
    public const PROVISIONING = 'provisioning';   // database being built
    public const ACTIVE = 'active';               // ready to use (what it may do depends on billing)
    public const SUSPENDED = 'suspended';         // switched off by the platform team
    public const FAILED = 'failed';               // setup failed; the team retries it

    // Subscription (billing_status).
    public const TRIALING = 'trialing';
    public const PAID = 'active';
    public const PAST_DUE = 'past_due';
    public const CANCELED = 'canceled';
    public const LICENSED = 'licensed'; // activated by the platform team: free period and licence dates, no card charges

    /** Statuses whose database exists and is kept up to date (migrations, scheduled jobs). */
    public const LIVE = [self::ACTIVE, self::SUSPENDED];

    protected $connection = 'platform';

    protected $fillable = [
        'code', 'database', 'company_name', 'industry', 'owner_name', 'owner_email', 'owner_phone',
        'status', 'plan', 'trial_ends_at', 'provisioned_at', 'failure_reason',
        'setup_token_hash', 'pending_admin_password', 'signup_ip',
        'billing_status', 'paid_until', 'next_charge_at', 'charge_attempts', 'last_charge_error',
        'card_order_id', 'card_token', 'card_brand', 'card_masked', 'card_expiry', 'card_saved_at',
        'feature_overrides', 'admin_notes', 'suspended_reason',
        'trial_starts_at', 'license_key', 'license_issued_at', 'license_expires_at',
    ];

    protected $hidden = ['setup_token_hash', 'pending_admin_password', 'failure_reason', 'card_token'];

    protected function casts(): array
    {
        return [
            'trial_starts_at' => 'datetime',
            'trial_ends_at' => 'datetime',
            'license_issued_at' => 'datetime',
            'license_expires_at' => 'datetime',
            'paid_until' => 'datetime',
            'next_charge_at' => 'datetime',
            'provisioned_at' => 'datetime',
            'card_saved_at' => 'datetime',
            'charge_attempts' => 'integer',
            'card_token' => 'encrypted',
            'feature_overrides' => 'array',
        ];
    }

    public function payments(): HasMany
    {
        return $this->hasMany(TenantPayment::class);
    }

    /** The company's plan (tenants.plan holds the plan code). */
    public function planModel(): BelongsTo
    {
        return $this->belongsTo(Plan::class, 'plan', 'code');
    }

    /**
     * What this company pays: its plan's price, currency and interval (config/billing.php if the plan is missing).
     *
     * @return array{amount: float, currency: string, interval_days: int}
     */
    public function pricing(): array
    {
        $plan = $this->planModel;

        return [
            'amount' => (float) ($plan->price ?? config('billing.amount')),
            'currency' => (string) ($plan->currency ?? config('billing.currency')),
            'interval_days' => (int) ($plan->interval_days ?? config('billing.interval_days', 7)),
        ];
    }

    /** The company's own address, e.g. https://abj7k2.ceylonerp.com */
    public function url(): string
    {
        $port = config('tenancy.url_port');

        return config('tenancy.scheme', 'https') . '://' . $this->code . '.' . config('tenancy.base_domain') . ($port ? ':' . $port : '');
    }

    /** Until when the company may work normally: the end of the free trial, the last paid week or the licence, whichever is latest. */
    public function accessUntil(): ?Carbon
    {
        $dates = array_filter([$this->trial_ends_at, $this->paid_until, $this->license_expires_at]);

        return $dates ? max($dates) : null;
    }

    /** A new, unused licence key such as CERP-7KQ2-M9XA-P4TD-W3HN (no 0/O, 1/I/L, so it can be read out on the phone). */
    public static function newLicenseKey(): string
    {
        $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
        do {
            $groups = [];
            for ($g = 0; $g < 4; $g++) {
                $chunk = '';
                for ($i = 0; $i < 4; $i++) {
                    $chunk .= $alphabet[random_int(0, strlen($alphabet) - 1)];
                }
                $groups[] = $chunk;
            }
            $key = 'CERP-' . implode('-', $groups);
        } while (self::where('license_key', $key)->exists());

        return $key;
    }

    /** A random, unused, non-reserved company code such as "abj7k2" (its web address and database name). */
    public static function newCode(): string
    {
        $alphabet = (string) config('tenancy.code_alphabet');
        $length = (int) config('tenancy.code_length', 6);
        $reserved = config('tenancy.reserved_codes', []);

        for ($attempt = 0; $attempt < 20; $attempt++) {
            $code = '';
            for ($i = 0; $i < $length; $i++) {
                $code .= $alphabet[random_int(0, strlen($alphabet) - 1)];
            }
            // Codes start with a letter, so they never look like a number or an IP fragment.
            if (!ctype_alpha($code[0]) || in_array($code, $reserved, true)) {
                continue;
            }
            if (!self::where('code', $code)->exists()) {
                return $code;
            }
        }

        throw new \RuntimeException('Could not find a free company code.');
    }

    /** False once the trial or paid time has run out without a successful charge: records can be viewed, not changed. */
    public function canWork(): bool
    {
        $until = $this->accessUntil();

        return $until !== null && $until->isFuture();
    }
}
