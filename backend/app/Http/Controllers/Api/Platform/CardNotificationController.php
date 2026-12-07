<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Platform\Tenant;
use App\Services\Billing\BillingService;
use App\Services\Billing\FakeGateway;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * The payment provider's side of saving a card.
 *
 * POST /api/platform/payhere/notify   PayHere's server-to-server notification (verified by its md5sig).
 * GET|POST /api/platform/test-card/…  the local stand-in for PayHere's card page (BILLING_DRIVER=fake only).
 */
class CardNotificationController extends Controller
{
    public function __construct(private BillingService $billing)
    {
    }

    public function notify(Request $request): Response
    {
        $ok = $this->billing->handleCardNotification($request->all());

        return response($ok ? 'OK' : 'Rejected', $ok ? 200 : 400);
    }

    /** Test card page: two buttons, no card details. */
    public function testCardPage(string $orderId): Response
    {
        $this->assertTestMode();
        $tenant = Tenant::where('card_order_id', $orderId)->firstOrFail();
        $e = fn ($v) => htmlspecialchars((string) $v, ENT_QUOTES);
        $action = $e(url("/api/platform/test-card/$orderId"));
        $amount = sprintf('%s %.2f', config('billing.currency'), config('billing.amount'));

        $html = <<<HTML
<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test card page</title>
<style>body{font-family:system-ui,sans-serif;background:#f7f8f5;color:#202322;display:grid;place-items:center;min-height:100vh;margin:0}
main{background:#fff;border:1px solid #e5e8e4;border-radius:24px;padding:32px;max-width:420px}
.tag{display:inline-block;background:#fff7df;color:#89701f;border-radius:99px;padding:4px 10px;font-size:12px;font-weight:700}
button{border-radius:99px;border:1px solid #f5b525;background:#f5b525;font-weight:700;padding:12px 20px;font-size:15px;cursor:pointer;margin-right:8px}
button.c{background:#fff;border-color:#e5e8e4}</style></head>
<body><main>
<span class="tag">TEST MODE · NOT PAYHERE</span>
<h1 style="font-size:22px">Save a card for {$e($tenant->company_name)}</h1>
<p>On the live site this is PayHere's secure card page. Here no card details are asked and nothing is charged.</p>
<p>Free for {$e(config('billing.trial_days'))} days, then {$e($amount)} every {$e(config('billing.interval_days'))} days.</p>
<form method="post" action="{$action}">
<button name="result" value="saved">Save test card (VISA ••••4242)</button>
<button class="c" name="result" value="cancelled">Cancel</button>
</form></main></body></html>
HTML;

        return response($html)->header('Content-Type', 'text/html; charset=utf-8');
    }

    /** The test page's answer: acts like PayHere's notification, then sends the browser back like PayHere would. */
    public function testCardSubmit(Request $request, string $orderId): RedirectResponse
    {
        $this->assertTestMode();
        $saved = $request->input('result') === 'saved';
        $this->billing->handleCardNotification([
            'order_id' => $orderId,
            'result' => $saved ? 'saved' : 'cancelled',
            'fake_signature' => FakeGateway::signature($orderId),
        ]);

        $site = config('billing.website_url');

        return redirect()->away($saved ? "$site/register/complete" : "$site/register?card=cancelled");
    }

    private function assertTestMode(): void
    {
        abort_unless(config('billing.driver') === 'fake' && !app()->environment('production'), 404);
    }
}
