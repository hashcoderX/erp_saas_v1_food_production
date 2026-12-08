<?php

namespace App\Http\Controllers\Api\Platform\Admin;

use App\Http\Controllers\Controller;
use App\Jobs\ProvisionTenant;
use App\Models\Platform\Plan;
use App\Models\Platform\PlatformAdmin;
use App\Models\Platform\PlatformAuditLog;
use App\Models\Platform\Tenant;
use App\Models\Platform\TenantPayment;
use App\Services\Billing\BillingService;
use App\Support\Tenancy\Features;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * The super admin dashboard (platform team only, see AuthenticatePlatformAdmin):
 *   GET   overview                     figures and what needs attention
 *   GET   tenants                      companies, with search and filters
 *   POST  tenants                      register a company by hand: no card and no payment, on a licence
 *   GET   tenants/{code}               one company: subscription, payments, features, history
 *   POST  tenants/{code}/action        activate (by hand, with a licence), licence (free period, expiry, key),
 *                                      suspend, reactivate, extend trial, add free days, change plan,
 *                                      set features, retry charge, cancel subscription, retry setup, notes
 *   GET   plans / PUT plans/{code}     plans: price and included features
 */
class PlatformAdminController extends Controller
{
    public function __construct(private BillingService $billing)
    {
    }

    public function overview(): JsonResponse
    {
        $now = now();
        $byStatus = Tenant::selectRaw('status, COUNT(*) n')->groupBy('status')->pluck('n', 'status');
        $byBilling = Tenant::where('status', Tenant::ACTIVE)->selectRaw('billing_status, COUNT(*) n')->groupBy('billing_status')->pluck('n', 'billing_status');
        $paid = fn (\Carbon\CarbonInterface $from) => TenantPayment::where('status', 'paid')->where('created_at', '>=', $from)->selectRaw('currency, SUM(amount) total')->groupBy('currency')->pluck('total', 'currency');

        return response()->json(['success' => true, 'data' => [
            'companies' => [
                'total' => (int) $byStatus->sum(),
                'active' => (int) ($byStatus[Tenant::ACTIVE] ?? 0),
                'suspended' => (int) ($byStatus[Tenant::SUSPENDED] ?? 0),
                'awaiting_card' => (int) ($byStatus[Tenant::AWAITING_CARD] ?? 0),
                'setting_up' => (int) (($byStatus[Tenant::PENDING] ?? 0) + ($byStatus[Tenant::PROVISIONING] ?? 0)),
                'failed' => (int) ($byStatus[Tenant::FAILED] ?? 0),
            ],
            'billing' => [
                'trialing' => (int) ($byBilling[Tenant::TRIALING] ?? 0),
                'paying' => (int) ($byBilling[Tenant::PAID] ?? 0),
                'past_due' => (int) ($byBilling[Tenant::PAST_DUE] ?? 0),
                'canceled' => (int) ($byBilling[Tenant::CANCELED] ?? 0),
                'licensed' => (int) ($byBilling[Tenant::LICENSED] ?? 0),
            ],
            'revenue' => [
                'last_7_days' => $paid($now->copy()->subDays(7)),
                'last_30_days' => $paid($now->copy()->subDays(30)),
                'failed_charges_7_days' => TenantPayment::where('status', 'failed')->where('created_at', '>=', $now->copy()->subDays(7))->count(),
            ],
            'signups_7_days' => Tenant::where('created_at', '>=', $now->copy()->subDays(7))->count(),
            'suppliers' => [
                'pending' => \App\Models\Platform\DirectorySupplier::where('status', \App\Models\Platform\DirectorySupplier::PENDING)->count(),
                'approved' => \App\Models\Platform\DirectorySupplier::where('status', \App\Models\Platform\DirectorySupplier::APPROVED)->count(),
            ],
            'chats' => [
                'open' => \App\Models\Platform\ChatConversation::where('status', \App\Models\Platform\ChatConversation::OPEN)->count(),
                'unread' => (int) \App\Models\Platform\ChatConversation::sum('admin_unread'),
            ],
            'learners' => [
                'new' => \App\Models\Platform\AcademyRegistration::where('status', 'new')->count(),
                'total' => \App\Models\Platform\AcademyRegistration::count(),
            ],
            'custom_erp' => [
                'new' => \App\Models\Platform\CustomErpRequest::where('status', 'new')->count(),
                'open' => \App\Models\Platform\CustomErpRequest::whereNotIn('status', ['won', 'lost'])->count(),
            ],
            'attention' => Tenant::where(fn ($q) => $q->where('billing_status', Tenant::PAST_DUE)->orWhere('status', Tenant::FAILED))
                ->orderByDesc('updated_at')->limit(10)->get()->map(fn (Tenant $t) => $this->row($t)),
            'recent_signups' => Tenant::orderByDesc('id')->limit(8)->get()->map(fn (Tenant $t) => $this->row($t)),
            'recent_payments' => TenantPayment::with('tenant:id,code,company_name')->orderByDesc('id')->limit(10)->get()->map(fn ($p) => [
                'company' => $p->tenant?->company_name, 'code' => $p->tenant?->code, 'amount' => (float) $p->amount, 'currency' => $p->currency,
                'status' => $p->status, 'message' => $p->message, 'at' => $p->created_at?->toIso8601String(),
            ]),
        ]]);
    }

    public function tenants(Request $request): JsonResponse
    {
        $q = Tenant::query()->with('planModel')->orderByDesc('id');
        if ($search = trim((string) $request->query('q', ''))) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $search) . '%';
            $q->where(fn ($w) => $w->where('company_name', 'like', $like)->orWhere('code', 'like', $like)->orWhere('owner_email', 'like', $like)->orWhere('owner_name', 'like', $like));
        }
        if ($status = $request->query('status')) {
            $q->where('status', $status);
        }
        if ($billing = $request->query('billing')) {
            $q->where('billing_status', $billing);
        }
        if ($plan = $request->query('plan')) {
            $q->where('plan', $plan);
        }

        $page = $q->paginate(min(100, max(10, (int) $request->query('per_page', 25))));

        return response()->json(['success' => true, 'data' => collect($page->items())->map(fn (Tenant $t) => $this->row($t)), 'meta' => [
            'total' => $page->total(), 'page' => $page->currentPage(), 'last_page' => $page->lastPage(),
        ]]);
    }

    /**
     * Registers a company by hand (a customer who pays by bank transfer or cash, a demo, a partner): no card is
     * saved and nothing is charged. The company works on a licence (optional free period and an expiry date), its
     * system is set up straight away and the owner gets the welcome email. If no password is given, one is made
     * and returned once, for the team to pass on.
     */
    public function createTenant(Request $request): JsonResponse
    {
        /** @var PlatformAdmin $admin */
        $admin = $request->attributes->get('platform_admin');

        $data = $request->validate([
            'company_name' => ['required', 'string', 'min:2', 'max:120'],
            'industry' => ['nullable', 'string', 'max:100'],
            'owner_name' => ['required', 'string', 'min:2', 'max:100'],
            'email' => ['required', 'string', 'email:rfc', 'max:150'],
            'phone' => ['nullable', 'string', 'regex:/^\+?[0-9 ]{9,16}$/'],
            'password' => ['nullable', 'string', 'min:10', 'max:100', 'regex:/[A-Za-z]/', 'regex:/[0-9]/'],
            'plan' => ['nullable', 'string', Rule::exists(Plan::class, 'code')],
            'notes' => ['nullable', 'string', 'max:2000'],
        ], [
            'phone.regex' => 'Enter a phone number, for example 077 123 4567.',
            'password.regex' => 'The password needs at least one letter and one number.',
        ], [
            'company_name' => 'company name',
            'owner_name' => 'owner name',
        ]);
        $terms = $this->licenseTerms($request);

        $email = Str::lower(trim($data['email']));
        $existing = Tenant::where('owner_email', $email)->where('status', '!=', Tenant::FAILED)->first();
        if ($existing) {
            $message = $existing->status === Tenant::AWAITING_CARD
                ? "This email already registered on the website ({$existing->company_name}, {$existing->code}) without saving a card. Open that company and use Activate instead."
                : "This email already has a Ceylon ERP company ({$existing->company_name}, {$existing->code}).";

            return response()->json(['success' => false, 'message' => $message, 'errors' => ['email' => [$message]]], 422);
        }

        $password = filled($data['password'] ?? null) ? $data['password'] : self::newPassword();
        $code = Tenant::newCode();

        $tenant = Tenant::create($terms + [
            'code' => $code,
            'database' => config('tenancy.database_prefix') . $code,
            'company_name' => trim($data['company_name']),
            'industry' => filled($data['industry'] ?? null) ? trim($data['industry']) : null,
            'owner_name' => trim($data['owner_name']),
            'owner_email' => $email,
            'owner_phone' => filled($data['phone'] ?? null) ? preg_replace('/\s+/', ' ', trim($data['phone'])) : null,
            'status' => Tenant::PENDING,
            'plan' => $data['plan'] ?? Plan::default()?->code ?? 'basic',
            'setup_token_hash' => hash('sha256', Str::random(48)), // no website sign-up to follow
            'pending_admin_password' => Hash::make($password),
            'signup_ip' => null, // registered by the platform team, not from the website
            'admin_notes' => filled($data['notes'] ?? null) ? trim($data['notes']) : null,
            'charge_attempts' => 0,
        ]);

        ProvisionTenant::start($tenant->id);
        PlatformAuditLog::record($admin, $tenant, 'tenant.create', $this->licenseDetails($tenant) + ['plan' => $tenant->plan]);

        return response()->json([
            'success' => true,
            'message' => "Registered. The company system is being set up now (under a minute). Licence key: {$tenant->license_key}",
            'data' => [
                'tenant' => $this->detail($tenant->fresh()),
                // Shown once, only when the team did not choose the password, so it can be passed to the owner.
                'password' => filled($data['password'] ?? null) ? null : $password,
            ],
        ], 201);
    }

    /** A readable password with letters and numbers, such as "Kp7m-Qx3r-Tn9w". */
    private static function newPassword(): string
    {
        $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
        do {
            $groups = [];
            for ($g = 0; $g < 3; $g++) {
                $chunk = '';
                for ($i = 0; $i < 4; $i++) {
                    $chunk .= $alphabet[random_int(0, strlen($alphabet) - 1)];
                }
                $groups[] = $chunk;
            }
            $password = implode('-', $groups);
        } while (!preg_match('/[A-Za-z]/', $password) || !preg_match('/[0-9]/', $password));

        return $password;
    }

    public function tenant(string $code): JsonResponse
    {
        $tenant = Tenant::where('code', $code)->firstOrFail();

        return response()->json(['success' => true, 'data' => $this->detail($tenant)]);
    }

    public function action(Request $request, string $code): JsonResponse
    {
        $tenant = Tenant::where('code', $code)->firstOrFail();
        /** @var PlatformAdmin $admin */
        $admin = $request->attributes->get('platform_admin');
        $action = (string) $request->input('action');
        $fail = fn (string $m) => response()->json(['success' => false, 'message' => $m], 422);

        switch ($action) {
            case 'suspend':
                $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);
                if ($tenant->status !== Tenant::ACTIVE) {
                    return $fail('Only an active company can be suspended.');
                }
                $tenant->forceFill(['status' => Tenant::SUSPENDED, 'suspended_reason' => $data['reason']])->save();
                $details = $data;
                $message = 'Company suspended. Its users can no longer use the system.';
                break;

            case 'activate':
                // A company that registered but never saved a card: the team turns it on by hand, with a licence.
                if ($tenant->status !== Tenant::AWAITING_CARD) {
                    return $fail('Only a company that is waiting for its card can be activated. Use "Licence" for a company that is already set up.');
                }
                if (!$tenant->pending_admin_password) {
                    return $fail('This registration has no admin password to set up the company with. Ask the owner to register again.');
                }
                $terms = $this->licenseTerms($request);
                $tenant->forceFill($terms + ['status' => Tenant::PENDING, 'charge_attempts' => 0, 'last_charge_error' => null])->save();
                ProvisionTenant::start($tenant->id);
                $details = $this->licenseDetails($tenant);
                $message = "Activated. The company system is being set up now (under a minute). Licence key: {$tenant->license_key}";
                break;

            case 'license':
                // Set the free period and licence expiry of a company that is set up; issue or renew its licence key.
                if (!in_array($tenant->status, Tenant::LIVE, true)) {
                    return $fail('Only a company that is set up can be given a licence. Use "Activate" for one that is waiting for its card.');
                }
                $tenant->forceFill($this->licenseTerms($request, $tenant) + ['charge_attempts' => 0, 'last_charge_error' => null])->save();
                $details = $this->licenseDetails($tenant);
                $message = "Licence saved: the company can work until {$tenant->accessUntil()?->format('j M Y')}. Key: {$tenant->license_key}";
                break;

            case 'reactivate':
                if ($tenant->status !== Tenant::SUSPENDED) {
                    return $fail('Only a suspended company can be reactivated.');
                }
                $tenant->forceFill(['status' => Tenant::ACTIVE, 'suspended_reason' => null])->save();
                $details = [];
                $message = 'Company reactivated.';
                break;

            case 'extend_trial':
                $data = $request->validate(['days' => ['required', 'integer', 'min:1', 'max:90']]);
                if ($tenant->billing_status !== Tenant::TRIALING) {
                    return $fail('This company is no longer on its free trial. Use "Add free days" instead.');
                }
                $ends = max($tenant->trial_ends_at ?? now(), now())->copy()->addDays($data['days']);
                $tenant->forceFill(['trial_ends_at' => $ends, 'next_charge_at' => $ends])->save();
                $details = $data + ['trial_ends_at' => $ends->toIso8601String()];
                $message = "Trial extended to {$ends->format('j M Y')}.";
                break;

            case 'grant_days':
                $data = $request->validate(['days' => ['required', 'integer', 'min:1', 'max:365'], 'reason' => ['nullable', 'string', 'max:255']]);
                $until = max($tenant->accessUntil() ?? now(), now())->copy()->addDays($data['days']);
                $fields = ['paid_until' => $until, 'charge_attempts' => 0, 'last_charge_error' => null];
                // Cancelled and licensed companies are not charged by card, so their billing stays as it is.
                if (!in_array($tenant->billing_status, [Tenant::CANCELED, Tenant::LICENSED], true)) {
                    $fields['next_charge_at'] = $until;
                    $fields['billing_status'] = $tenant->billing_status === Tenant::TRIALING ? Tenant::TRIALING : Tenant::PAID;
                }
                $tenant->forceFill($fields)->save();
                $details = $data + ['paid_until' => $until->toIso8601String()];
                $message = "Free days added: the company can work until {$until->format('j M Y')}.";
                break;

            case 'change_plan':
                $data = $request->validate(['plan' => ['required', 'string', Rule::exists('platform.plans', 'code')]]);
                $details = ['from' => $tenant->plan, 'to' => $data['plan']];
                $tenant->forceFill(['plan' => $data['plan']])->save();
                $message = 'Plan changed. The new price applies from the next charge.';
                break;

            case 'record_payment':
                // A payment received outside the card system (cash, bank transfer, cheque…): it extends the paid time.
                if (!in_array($tenant->status, Tenant::LIVE, true)) {
                    return $fail('Payments can be recorded only for a company that is set up.');
                }
                $data = $this->paymentInput($request);
                if ($request->boolean('end_trial') && $tenant->trial_ends_at?->isFuture()) {
                    $tenant->forceFill(['trial_ends_at' => now()])->save();
                }
                $payment = $this->recordPayment($tenant, $data, $admin);
                $details = $this->paymentDetails($payment);
                $message = sprintf('Payment of %s %.2f recorded. The company can work until %s.', $payment->currency, $payment->amount, $tenant->accessUntil()?->format('j M Y'));
                break;

            case 'upgrade':
                // Move a company (usually one on its free trial) to another plan, such as Pro: after the trial, or now.
                $data = $request->validate([
                    'plan' => ['required', 'string', Rule::exists('platform.plans', 'code')->where('is_active', true)],
                    'start' => ['required', Rule::in(['after_trial', 'now_payment', 'now_card'])],
                ]);
                if (!in_array($tenant->status, Tenant::LIVE, true)) {
                    return $fail('Only a company that is set up can be upgraded.');
                }
                $planName = Plan::where('code', $data['plan'])->value('name');
                $details = ['from' => $tenant->plan, 'to' => $data['plan'], 'start' => $data['start']];

                if ($data['start'] === 'after_trial') {
                    if ($tenant->billing_status !== Tenant::TRIALING) {
                        return $fail('This company is not on a free trial. Start the new plan now instead.');
                    }
                    $tenant->forceFill(['plan' => $data['plan']])->save();
                    $message = "Moved to $planName. The free trial continues; the first charge on {$tenant->trial_ends_at?->format('j M Y')} is at the $planName price.";
                    break;
                }

                if ($data['start'] === 'now_payment') {
                    $payment = $this->paymentInput($request); // checked before anything changes
                    $fields = ['plan' => $data['plan']];
                    if ($tenant->trial_ends_at?->isFuture()) {
                        $fields['trial_ends_at'] = now(); // the paid plan starts today
                    }
                    $tenant->forceFill($fields)->save();
                    $recorded = $this->recordPayment($tenant, $payment, $admin);
                    $details += $this->paymentDetails($recorded);
                    $message = "Upgraded to $planName and payment recorded. The company can work until {$tenant->accessUntil()?->format('j M Y')}.";
                    break;
                }

                // now_card: end the trial and charge the saved card at the new plan's price straight away.
                if (!$tenant->card_token || $tenant->status !== Tenant::ACTIVE) {
                    return $fail('This company has no saved card or is not active. Record a payment instead.');
                }
                $before = $tenant->only(['plan', 'trial_ends_at', 'billing_status', 'next_charge_at', 'charge_attempts']);
                $tenant->forceFill([
                    'plan' => $data['plan'],
                    'trial_ends_at' => $tenant->trial_ends_at?->isFuture() ? now() : $tenant->trial_ends_at,
                    'billing_status' => $tenant->billing_status === Tenant::TRIALING ? Tenant::TRIALING : Tenant::PAID,
                    'next_charge_at' => now(),
                    'charge_attempts' => 0,
                ])->save();
                $outcome = $this->billing->chargeTenant($tenant->id, now());
                $tenant->refresh();
                $details['outcome'] = $outcome;
                if ($outcome !== 'paid') {
                    // The card was refused: leave the company as it was (trial, plan and next charge), keeping the error to show.
                    $tenant->forceFill($before)->save();
                    PlatformAuditLog::record($admin, $tenant, 'tenant.upgrade', $details);

                    return response()->json(['success' => false, 'message' => "Not upgraded: the card was not charged ({$tenant->last_charge_error}). Nothing else was changed."], 422);
                }
                $message = "Upgraded to $planName and the card was charged. Paid until {$tenant->paid_until?->format('j M Y')}.";
                break;

            case 'set_features':
                $data = $request->validate(['overrides' => ['present', 'array'], 'overrides.*' => ['nullable', 'boolean']]);
                $overrides = [];
                foreach ($data['overrides'] as $key => $on) {
                    if (array_key_exists($key, Features::CATALOGUE) && $on !== null) {
                        $overrides[$key] = (bool) $on;
                    }
                }
                $details = ['from' => $tenant->feature_overrides, 'to' => $overrides];
                $tenant->forceFill(['feature_overrides' => $overrides ?: null])->save();
                $message = 'Features updated. The company sees the change when its users next load the system.';
                break;

            case 'retry_charge':
                if (!$tenant->card_token || $tenant->status !== Tenant::ACTIVE) {
                    return $fail('This company has no saved card or is not active.');
                }
                $tenant->forceFill(['next_charge_at' => now(), 'charge_attempts' => min($tenant->charge_attempts, (int) config('billing.max_attempts') - 1)])->save();
                $outcome = $this->billing->chargeTenant($tenant->id, now());
                $tenant->refresh();
                $details = ['outcome' => $outcome];
                $message = $outcome === 'paid' ? "Charged. Paid until {$tenant->paid_until?->format('j M Y')}." : "Not charged: {$tenant->last_charge_error}";
                break;

            case 'cancel_subscription':
                if ($tenant->billing_status === Tenant::CANCELED) {
                    return $fail('The subscription is already cancelled.');
                }
                $tenant->forceFill(['billing_status' => Tenant::CANCELED, 'next_charge_at' => null])->save();
                $details = ['works_until' => $tenant->accessUntil()?->toIso8601String()];
                $message = 'Subscription cancelled: no more charges. The company can work until its paid time ends, then view only.';
                break;

            case 'resume_subscription':
                if ($tenant->billing_status !== Tenant::CANCELED || !$tenant->card_token) {
                    return $fail('Only a cancelled subscription with a saved card can be resumed.');
                }
                $next = max($tenant->accessUntil() ?? now(), now());
                $tenant->forceFill(['billing_status' => Tenant::PAID, 'next_charge_at' => $next, 'charge_attempts' => 0])->save();
                $details = ['next_charge_at' => $next->toIso8601String()];
                $message = "Subscription resumed. Next charge {$next->format('j M Y')}.";
                break;

            case 'retry_setup':
                if ($tenant->status !== Tenant::FAILED) {
                    return $fail('Only a failed setup can be retried.');
                }
                ProvisionTenant::start($tenant->id);
                $details = [];
                $message = 'Setup started again. Refresh in a minute.';
                break;

            case 'notes':
                $data = $request->validate(['notes' => ['nullable', 'string', 'max:5000']]);
                $tenant->forceFill(['admin_notes' => $data['notes']])->save();
                $details = [];
                $message = 'Notes saved.';
                break;

            default:
                return $fail('Unknown action.');
        }

        PlatformAuditLog::record($admin, $tenant, "tenant.$action", $details);

        return response()->json(['success' => true, 'message' => $message, 'data' => $this->detail($tenant->fresh())]);
    }

    public function plans(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => [
            'plans' => Plan::orderBy('price')->get()->map(fn (Plan $p) => $this->plan($p)),
            'catalogue' => $this->catalogue(),
        ]]);
    }

    /** A new plan, such as Pro: its own price, interval and features. Offered to companies straight away (if active). */
    public function createPlan(Request $request): JsonResponse
    {
        $data = $request->validate([
            'code' => ['required', 'string', 'regex:/^[a-z0-9][a-z0-9_-]{1,29}$/', Rule::unique('platform.plans', 'code')],
            'name' => ['required', 'string', 'max:60'],
            'price' => ['required', 'numeric', 'min:0', 'max:100000'],
            'currency' => ['required', 'string', 'size:3', 'alpha'],
            'interval_days' => ['required', 'integer', 'min:1', 'max:366'],
            'features' => ['present', 'array'],
            'features.*' => ['string', Rule::in(Features::keys())],
            'is_active' => ['boolean'],
        ], [
            'code.regex' => 'The code may use lowercase letters, numbers, - and _ (for example "pro").',
            'code.unique' => 'Another plan already uses this code. Choose a different code, or change the other plan\'s code first.',
        ]);

        $plan = Plan::create([
            'code' => $data['code'],
            'name' => $data['name'],
            'price' => $data['price'],
            'currency' => Str::upper($data['currency']),
            'interval_days' => $data['interval_days'],
            'features' => array_values(array_intersect(Features::keys(), $data['features'])),
            'is_default' => false,
            'is_active' => $data['is_active'] ?? true,
        ]);

        PlatformAuditLog::record($request->attributes->get('platform_admin'), null, 'plan.create', ['plan' => $plan->code, 'name' => $plan->name, 'price' => $plan->price]);

        return response()->json(['success' => true, 'message' => "Plan {$plan->name} created. You can now move companies to it.", 'data' => $this->plan($plan)], 201);
    }

    public function updatePlan(Request $request, string $code): JsonResponse
    {
        $plan = Plan::where('code', $code)->firstOrFail();
        $data = $request->validate([
            // The code can be changed (e.g. a plan renamed from Basic to Premium can take the code "premium").
            'code' => ['sometimes', 'string', 'regex:/^[a-z0-9][a-z0-9_-]{1,29}$/', Rule::unique('platform.plans', 'code')->ignore($plan->id)],
            'name' => ['required', 'string', 'max:60'],
            'price' => ['required', 'numeric', 'min:0', 'max:100000'],
            'interval_days' => ['required', 'integer', 'min:1', 'max:366'],
            'features' => ['present', 'array'],
            'features.*' => ['string', Rule::in(Features::keys())],
            'is_active' => ['boolean'],
        ], [
            'code.regex' => 'The code may use lowercase letters, numbers, - and _ (for example "premium").',
            'code.unique' => 'Another plan already uses this code.',
        ]);

        $fields = ['code', 'name', 'price', 'interval_days', 'features', 'is_active'];
        $before = $plan->only($fields);
        $newCode = $data['code'] ?? $plan->code;

        DB::connection($plan->getConnectionName())->transaction(function () use ($plan, $data, $newCode) {
            // Companies store their plan's code: move them along with it.
            if ($newCode !== $plan->code) {
                Tenant::where('plan', $plan->code)->update(['plan' => $newCode]);
            }
            $plan->fill([
                'code' => $newCode,
                'name' => $data['name'],
                'price' => $data['price'],
                'interval_days' => $data['interval_days'],
                'features' => array_values(array_intersect(Features::keys(), $data['features'])),
                // The plan new sign-ups get is always offered.
                'is_active' => $plan->is_default ? true : ($data['is_active'] ?? $plan->is_active),
            ])->save();
        });

        PlatformAuditLog::record($request->attributes->get('platform_admin'), null, 'plan.update', ['plan' => $code, 'from' => $before, 'to' => $plan->only($fields)]);

        return response()->json(['success' => true, 'message' => 'Plan saved. Price changes apply from each company\'s next charge; feature changes apply straight away.', 'data' => $this->plan($plan)]);
    }

    private function row(Tenant $t): array
    {
        return [
            'code' => $t->code,
            'company_name' => $t->company_name,
            'owner_name' => $t->owner_name,
            'owner_email' => $t->owner_email,
            'industry' => $t->industry,
            'status' => $t->status,
            'billing_status' => $t->billing_status,
            'plan' => $t->plan,
            'plan_name' => $t->planModel?->name ?? $t->plan,
            'trial_ends_at' => $t->trial_ends_at?->toIso8601String(),
            'has_card' => $t->card_masked !== null,
            'access_until' => $t->accessUntil()?->toIso8601String(),
            'can_work' => $t->status === Tenant::ACTIVE && $t->canWork(),
            'created_at' => $t->created_at?->toIso8601String(),
        ];
    }

    private function detail(Tenant $t): array
    {
        $enabled = Features::enabledFor($t);

        return $this->row($t) + [
            'url' => $t->url(),
            'owner_phone' => $t->owner_phone,
            'database' => $t->database,
            'pricing' => $t->pricing(),
            'trial_starts_at' => $t->trial_starts_at?->toIso8601String(),
            'trial_ends_at' => $t->trial_ends_at?->toIso8601String(),
            'license' => $t->license_key ? [
                'key' => $t->license_key,
                'issued_at' => $t->license_issued_at?->toIso8601String(),
                'expires_at' => $t->license_expires_at?->toIso8601String(),
            ] : null,
            'paid_until' => $t->paid_until?->toIso8601String(),
            'next_charge_at' => $t->next_charge_at?->toIso8601String(),
            'charge_attempts' => $t->charge_attempts,
            'last_charge_error' => $t->last_charge_error,
            'card' => $t->card_masked ? ['brand' => $t->card_brand, 'masked' => $t->card_masked, 'expiry' => $t->card_expiry, 'saved_at' => $t->card_saved_at?->toIso8601String()] : null,
            'provisioned_at' => $t->provisioned_at?->toIso8601String(),
            'failure_reason' => $t->failure_reason,
            'suspended_reason' => $t->suspended_reason,
            'admin_notes' => $t->admin_notes,
            'feature_overrides' => (object) ($t->feature_overrides ?? []),
            'features' => collect($this->catalogue())->map(fn ($f) => $f + [
                'enabled' => in_array($f['key'], $enabled, true),
                'in_plan' => in_array($f['key'], (array) ($t->planModel->features ?? Features::keys()), true),
                'override' => ($t->feature_overrides ?? [])[$f['key']] ?? null,
            ])->values(),
            'payments' => $t->payments()->with('recorder:id,name')->orderByDesc('id')->limit(30)->get()->map(fn ($p) => [
                'order_id' => $p->order_id, 'amount' => (float) $p->amount, 'currency' => $p->currency, 'status' => $p->status,
                'provider' => $p->provider, 'method' => $p->method ? (TenantPayment::METHODS[$p->method] ?? $p->method) : null,
                'reference' => $p->provider === 'manual' ? $p->provider_payment_id : null, 'recorded_by' => $p->recorder?->name,
                'message' => $p->message, 'period_start' => $p->period_start?->toIso8601String(), 'period_end' => $p->period_end?->toIso8601String(),
                'at' => $p->created_at?->toIso8601String(),
            ]),
            'history' => PlatformAuditLog::with('admin:id,name')->where('tenant_id', $t->id)->orderByDesc('id')->limit(30)->get()->map(fn ($l) => [
                'action' => $l->action, 'by' => $l->admin?->name, 'details' => $l->details, 'at' => $l->created_at?->toIso8601String(),
            ]),
            'plans' => Plan::where('is_active', true)->orderBy('price')->get(['code', 'name', 'price', 'currency', 'interval_days']),
        ];
    }

    /**
     * The free period and licence chosen in the dashboard, as tenant fields. Dates are whole days: the free
     * period starts at the start of its first day; it and the licence end at the end of their last day.
     * A new licence key is issued the first time, or when regenerate_key is set.
     */
    /** A payment entered in the dashboard: amount, how it was paid, the slip or receipt number, and how many days it covers. */
    private function paymentInput(Request $request): array
    {
        return $request->validate([
            'amount' => ['required', 'numeric', 'min:0.01', 'max:10000000'],
            'currency' => ['nullable', 'string', 'size:3', 'alpha'],
            'method' => ['required', Rule::in(array_keys(TenantPayment::METHODS))],
            'reference' => ['nullable', 'string', 'max:60'],
            'note' => ['nullable', 'string', 'max:255'],
            'days' => ['required', 'integer', 'min:1', 'max:1095'],
        ], [], ['days' => 'days covered', 'reference' => 'receipt or slip number']);
    }

    /**
     * Records a payment received by the team and extends the company's paid time. The period starts when the
     * time already given ends (trial, paid weeks or licence), so it never shortens it. A licensed company stays
     * licensed and its licence is extended; any other becomes Paying, and a saved card is next charged when the
     * period ends (unless the subscription was cancelled).
     */
    private function recordPayment(Tenant $tenant, array $data, ?PlatformAdmin $admin): TenantPayment
    {
        $start = max($tenant->accessUntil() ?? now(), now())->copy();
        $end = $start->copy()->addDays((int) $data['days']);

        $payment = TenantPayment::create([
            'tenant_id' => $tenant->id,
            'order_id' => 'MAN' . $tenant->id . '-' . now()->format('YmdHis') . '-' . Str::upper(Str::random(4)),
            'amount' => $data['amount'],
            'currency' => Str::upper($data['currency'] ?? $tenant->pricing()['currency']),
            'status' => 'paid',
            'provider' => 'manual',
            'method' => $data['method'],
            'provider_payment_id' => $data['reference'] ?? null,
            'message' => $data['note'] ?? null,
            'recorded_by' => $admin?->id,
            'period_start' => $start,
            'period_end' => $end,
        ]);

        $fields = ['paid_until' => $end, 'charge_attempts' => 0, 'last_charge_error' => null];
        if ($tenant->billing_status === Tenant::LICENSED) {
            $fields['license_expires_at'] = $end;
        } else {
            $fields['next_charge_at'] = $tenant->card_token && $tenant->billing_status !== Tenant::CANCELED ? $end : null;
            $fields['billing_status'] = Tenant::PAID;
        }
        $tenant->forceFill($fields)->save();

        return $payment;
    }

    private function paymentDetails(TenantPayment $p): array
    {
        return array_filter([
            'amount' => sprintf('%s %.2f', $p->currency, $p->amount),
            'method' => TenantPayment::METHODS[$p->method] ?? $p->method,
            'reference' => $p->provider_payment_id,
            'paid_until' => $p->period_end?->toIso8601String(),
        ]);
    }

    private function licenseTerms(Request $request, ?Tenant $tenant = null): array
    {
        $today = now()->toDateString();
        $data = $request->validate([
            'free_from' => ['nullable', 'date_format:Y-m-d', 'required_with:free_until'],
            'free_until' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:free_from', "after_or_equal:$today"],
            'license_expires_at' => array_merge(['required', 'date_format:Y-m-d', "after:$today"], $request->filled('free_until') ? ['after_or_equal:free_until'] : []),
            'regenerate_key' => ['sometimes', 'boolean'],
        ], [
            'free_until.after_or_equal' => 'The free period must end on or after its first day, and not in the past.',
            'license_expires_at.after' => 'The licence must expire after today.',
            'license_expires_at.after_or_equal' => 'The licence must not expire before the free period ends.',
        ], [
            'free_from' => 'free period start',
            'free_until' => 'free period end',
            'license_expires_at' => 'licence expiry date',
        ]);

        $fields = [
            'billing_status' => Tenant::LICENSED,
            'next_charge_at' => null, // a licensed company is never charged by card
            'license_expires_at' => Carbon::createFromFormat('Y-m-d', $data['license_expires_at'])->endOfDay(),
        ];
        if (!empty($data['free_until'])) {
            $fields['trial_starts_at'] = Carbon::createFromFormat('Y-m-d', $data['free_from'])->startOfDay();
            $fields['trial_ends_at'] = Carbon::createFromFormat('Y-m-d', $data['free_until'])->endOfDay();
        }
        if (!$tenant?->license_key || $request->boolean('regenerate_key')) {
            $fields['license_key'] = Tenant::newLicenseKey();
            $fields['license_issued_at'] = now();
        }

        return $fields;
    }

    private function licenseDetails(Tenant $t): array
    {
        return array_filter([
            'license_key' => $t->license_key,
            'free_from' => $t->trial_starts_at?->toIso8601String(),
            'free_until' => $t->trial_ends_at?->toIso8601String(),
            'license_expires_at' => $t->license_expires_at?->toIso8601String(),
        ]);
    }

    private function plan(Plan $p): array
    {
        return [
            'code' => $p->code, 'name' => $p->name, 'price' => (float) $p->price, 'currency' => $p->currency,
            'interval_days' => $p->interval_days, 'features' => $p->features, 'is_default' => $p->is_default, 'is_active' => $p->is_active,
            'companies' => Tenant::where('plan', $p->code)->whereIn('status', Tenant::LIVE)->count(),
        ];
    }

    private function catalogue(): array
    {
        return collect(Features::CATALOGUE)->map(fn ($f, $key) => ['key' => $key, 'label' => $f['label'], 'description' => $f['description']])->values()->all();
    }
}
