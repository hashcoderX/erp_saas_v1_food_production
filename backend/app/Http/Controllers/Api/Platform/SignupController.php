<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Platform\Plan;
use App\Models\Platform\Tenant;
use App\Services\Billing\BillingService;
use App\Support\Tenancy\Features;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

/**
 * Company registration from the public website (ceylonerp.com/register).
 *
 * POST /api/platform/register               saves the sign-up and returns the card page (nothing is charged).
 * POST /api/platform/register/{token}/card   a new card page, if the first one was cancelled.
 * GET  /api/platform/register/{token}        follows the registration: awaiting card → setting up → ready.
 * GET  /api/platform/plan                    price and trial length, for the website.
 * The company's database is built once the payment provider confirms the saved card (CardNotificationController).
 */
class SignupController extends Controller
{
    public const INDUSTRIES = ['Bakery', 'Sweets', 'Biscuits & snacks', 'Coconut products', 'Spices', 'Dairy', 'Beverages', 'Other food manufacturing', 'Other'];

    public function __construct(private BillingService $billing)
    {
    }

    public function register(Request $request): JsonResponse
    {
        if (!config('tenancy.enabled')) {
            return response()->json(['success' => false, 'message' => 'Online registration is not open yet. Please call 070 293 2000.'], 503);
        }

        try {
            $this->billing->gateway();
        } catch (\RuntimeException) {
            return response()->json(['success' => false, 'message' => 'Online registration opens soon. Please call 070 293 2000.'], 503);
        }

        // Hidden field that people never see: anything in it means a bot filled the form.
        if (filled($request->input('website'))) {
            return response()->json(['success' => false, 'message' => 'Please check the form and try again.'], 422);
        }

        $validator = Validator::make($request->all(), [
            'company_name' => ['required', 'string', 'min:2', 'max:120'],
            'industry' => ['nullable', 'string', Rule::in(self::INDUSTRIES)],
            'owner_name' => ['required', 'string', 'min:2', 'max:100'],
            'email' => ['required', 'string', 'email:rfc', 'max:150'],
            'phone' => ['required', 'string', 'regex:/^\+?[0-9 ]{9,16}$/'],
            'password' => ['required', 'string', 'max:100', 'confirmed', Password::min(10)->letters()->numbers()],
            'accept_terms' => ['accepted'],
        ], [
            'phone.regex' => 'Enter a phone number, for example 077 123 4567.',
            'accept_terms.accepted' => 'Please accept the terms to continue.',
        ], [
            'company_name' => 'company name',
            'owner_name' => 'name',
        ]);

        if ($validator->fails()) {
            return response()->json(['success' => false, 'message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }

        // Only registrations that pass the form count: 5 per connection per hour (none when developing).
        if (!app()->environment('local', 'testing')) {
            $key = 'platform-signup:' . $request->ip();
            if (RateLimiter::tooManyAttempts($key, 5)) {
                $minutes = (int) ceil(RateLimiter::availableIn($key) / 60);

                return response()->json(['success' => false, 'message' => "Too many registrations from this connection. Please try again in $minutes minutes, or call 070 293 2000."], 429);
            }
            RateLimiter::hit($key, 3600);
        }

        $data = $validator->validated();
        $email = Str::lower(trim($data['email']));

        // An earlier registration that never saved a card has no database: replace it with this one.
        Tenant::where('owner_email', $email)->where('status', Tenant::AWAITING_CARD)->delete();

        $existing = Tenant::where('owner_email', $email)->where('status', '!=', Tenant::FAILED)->exists();
        if ($existing) {
            return response()->json([
                'success' => false,
                'message' => 'This email already has a Ceylon ERP company. Use the address in your welcome email, or call 070 293 2000.',
                'errors' => ['email' => ['This email already has a Ceylon ERP company.']],
            ], 422);
        }

        $token = Str::random(48);
        $code = $this->newCode();

        $tenant = Tenant::create([
            'code' => $code,
            'database' => config('tenancy.database_prefix') . $code,
            'company_name' => trim($data['company_name']),
            'industry' => $data['industry'] ?? null,
            'owner_name' => trim($data['owner_name']),
            'owner_email' => $email,
            'owner_phone' => preg_replace('/\s+/', ' ', trim($data['phone'])),
            'status' => Tenant::AWAITING_CARD, // the database is built only once the card is saved
            'plan' => Plan::default()?->code ?? 'basic',
            'setup_token_hash' => hash('sha256', $token),
            'pending_admin_password' => Hash::make($data['password']),
            'signup_ip' => $request->ip(),
        ]);

        return response()->json([
            'success' => true,
            'message' => 'Next, add your card on the secure payment page.',
            'data' => [
                'token' => $token,
                'company_name' => $tenant->company_name,
                'checkout' => $this->billing->cardCheckout($tenant),
            ],
        ], 201);
    }

    /** A new card page for a registration whose card step was cancelled or failed. */
    public function cardCheckout(string $token): JsonResponse
    {
        $tenant = $this->findByToken($token);
        if (!$tenant) {
            return response()->json(['success' => false, 'message' => 'Registration not found. Please register again.'], 404);
        }
        if ($tenant->status !== Tenant::AWAITING_CARD) {
            return response()->json(['success' => false, 'message' => 'Your card is already saved.'], 409);
        }

        return response()->json(['success' => true, 'data' => ['checkout' => $this->billing->cardCheckout($tenant)]]);
    }

    public function status(string $token): JsonResponse
    {
        $tenant = $this->findByToken($token);
        if (!$tenant) {
            return response()->json(['success' => false, 'message' => 'Sign-up not found.'], 404);
        }

        $ready = in_array($tenant->status, Tenant::LIVE, true);
        $status = match (true) {
            $ready => 'ready',
            $tenant->status === Tenant::AWAITING_CARD => 'awaiting_card',
            $tenant->status === Tenant::FAILED => 'failed',
            default => 'setting_up',
        };

        return response()->json([
            'success' => true,
            'data' => [
                'status' => $status,
                'company_name' => $tenant->company_name,
                'url' => $ready ? $tenant->url() : null,
                'code' => $ready ? $tenant->code : null,
                'email' => $ready ? $tenant->owner_email : null,
                'trial_ends_at' => $ready ? $tenant->trial_ends_at?->toDateString() : null,
                'card' => $tenant->card_masked ? ['brand' => $tenant->card_brand, 'last4' => substr($tenant->card_masked, -4)] : null,
                'price' => ['amount' => $tenant->pricing()['amount'], 'currency' => $tenant->pricing()['currency'], 'every_days' => $tenant->pricing()['interval_days']],
            ],
        ]);
    }

    /** The plan new registrations get (set in the platform admin), for the website. */
    public function plan(): JsonResponse
    {
        $plan = Plan::default();

        return response()->json(['success' => true, 'data' => [
            'name' => $plan->name ?? 'Basic',
            'amount' => (float) ($plan->price ?? config('billing.amount')),
            'currency' => $plan->currency ?? config('billing.currency'),
            'every_days' => (int) ($plan->interval_days ?? config('billing.interval_days')),
            'trial_days' => (int) config('billing.trial_days'),
        ]]);
    }

    /**
     * Every plan offered (Plans & features in the platform admin), cheapest first, for the website's pricing
     * section: price, interval and the features each includes. Hidden plans are left out.
     */
    public function plans(): JsonResponse
    {
        $catalogue = Features::CATALOGUE;

        return response()->json(['success' => true, 'data' => [
            'trial_days' => (int) config('billing.trial_days'),
            'catalogue_size' => count($catalogue),
            'plans' => Plan::where('is_active', true)->orderBy('price')->orderBy('id')->get()->map(fn (Plan $p) => [
                'code' => $p->code,
                'name' => $p->name,
                'amount' => (float) $p->price,
                'currency' => $p->currency,
                'every_days' => (int) $p->interval_days,
                'is_default' => (bool) $p->is_default, // the plan new registrations get
                'features' => collect($catalogue)->only((array) $p->features)->map(fn ($f) => $f['label'])->values(),
            ])->values(),
        ]]);
    }

    private function findByToken(string $token): ?Tenant
    {
        return strlen($token) === 48 ? Tenant::where('setup_token_hash', hash('sha256', $token))->first() : null;
    }

    /** A random, unused, non-reserved code such as "abj7k2". */
    private function newCode(): string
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
            if (!Tenant::where('code', $code)->exists()) {
                return $code;
            }
        }

        throw new \RuntimeException('Could not find a free company code.');
    }
}
