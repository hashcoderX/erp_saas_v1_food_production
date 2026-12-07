<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\Tenancy\Features;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;

/**
 * GET /api/subscription — for the ERP itself: which features this company may use (the menu hides the rest)
 * and the state of its subscription. On the original single-company installation everything is on.
 */
class TenantSubscriptionController extends Controller
{
    public function show(): JsonResponse
    {
        $tenant = TenantContext::current();
        $features = Features::enabledFor($tenant);

        return response()->json(['success' => true, 'data' => [
            'saas' => $tenant !== null,
            'features' => $features,
            'catalogue' => collect(Features::CATALOGUE)->map(fn ($f, $key) => [
                'key' => $key, 'label' => $f['label'], 'pages' => $f['pages'], 'enabled' => in_array($key, $features, true),
            ])->values(),
            'subscription' => $tenant ? [
                'plan' => $tenant->planModel?->name ?? $tenant->plan,
                'price' => $tenant->pricing(),
                'billing_status' => $tenant->billing_status,
                'trial_ends_at' => $tenant->trial_ends_at?->toIso8601String(),
                'paid_until' => $tenant->paid_until?->toIso8601String(),
                'license' => $tenant->license_key ? ['key' => $tenant->license_key, 'expires_at' => $tenant->license_expires_at?->toIso8601String()] : null,
                'access_until' => $tenant->accessUntil()?->toIso8601String(),
                'next_charge_at' => $tenant->next_charge_at?->toIso8601String(),
                'can_work' => $tenant->canWork(),
                'card' => $tenant->card_masked ? ['brand' => $tenant->card_brand, 'last4' => substr($tenant->card_masked, -4)] : null,
            ] : null,
        ]]);
    }
}
