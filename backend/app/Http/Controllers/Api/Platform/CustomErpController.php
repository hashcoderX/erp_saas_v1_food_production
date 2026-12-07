<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Platform\CustomErpRequest;
use App\Models\Platform\PlatformAdmin;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * POST /api/platform/custom-erp: the request form on the website's /custom-erp page, for businesses in other
 * industries (garments, pharmacy, hardware…) who want Ceylon ERP fitted to their work. The team is emailed and follows
 * up in Admin › Custom ERP; the business gets an email with its reference.
 */
class CustomErpController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        // Hidden field that people never see: anything in it means a bot filled the form.
        if (filled($request->input('fax'))) {
            return response()->json(['success' => false, 'message' => 'Please check the form and try again.'], 422);
        }

        $validator = Validator::make($request->all(), [
            'industry' => ['required', 'string', 'min:2', 'max:80'],
            'company' => ['required', 'string', 'min:2', 'max:150'],
            'contact_name' => ['required', 'string', 'min:2', 'max:100'],
            'role' => ['nullable', 'string', 'max:100'],
            'email' => ['required', 'string', 'email:rfc', 'max:150'],
            'phone' => ['required', 'string', 'max:30', 'regex:/^\+?[0-9 ()\-]{7,30}$/'],
            'country' => ['required', 'string', 'max:80'],
            'city' => ['nullable', 'string', 'max:80'],
            'company_size' => ['required', Rule::in(CustomErpRequest::SIZES)],
            'locations' => ['nullable', 'integer', 'min:1', 'max:5000'],
            'modules' => ['nullable', 'array', 'max:20'],
            'modules.*' => ['string', 'max:60'],
            'current_system' => ['nullable', 'string', 'max:150'],
            'timeline' => ['required', Rule::in(CustomErpRequest::TIMELINES)],
            'contact_by' => ['nullable', Rule::in(CustomErpRequest::CONTACT_BY)],
            'requirements' => ['required', 'string', 'min:20', 'max:4000'],
            'consent' => ['accepted'],
        ], [
            'phone.regex' => 'Please enter a phone number with digits only (a leading + is fine).',
            'requirements.min' => 'Please tell us a little more about how your business works (at least 20 letters).',
            'consent.accepted' => 'Please agree that we may contact you.',
        ], [
            'company_size' => 'company size',
            'contact_name' => 'name',
        ]);
        if ($validator->fails()) {
            return response()->json(['success' => false, 'message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }

        // 5 requests per connection per hour (none when developing).
        if (! app()->environment('local', 'testing')) {
            $key = 'custom-erp:' . $request->ip();
            if (RateLimiter::tooManyAttempts($key, 5)) {
                return response()->json(['success' => false, 'message' => 'Too many requests from this connection. Please call 070 293 2000 or try again later.'], 429);
            }
            RateLimiter::hit($key, 3600);
        }

        $data = $validator->validated();
        $text = fn (?string $v) => filled($v) ? trim($v) : null;
        $r = CustomErpRequest::create([
            'reference' => CustomErpRequest::newReference(),
            'industry' => trim($data['industry']),
            'company' => trim($data['company']),
            'contact_name' => trim($data['contact_name']),
            'role' => $text($data['role'] ?? null),
            'email' => strtolower(trim($data['email'])),
            'phone' => trim($data['phone']),
            'country' => trim($data['country']),
            'city' => $text($data['city'] ?? null),
            'company_size' => $data['company_size'],
            'locations' => $data['locations'] ?? null,
            'modules' => array_values(array_unique(array_map('trim', $data['modules'] ?? []))),
            'current_system' => $text($data['current_system'] ?? null),
            'timeline' => $data['timeline'],
            'contact_by' => $data['contact_by'] ?? null,
            'requirements' => trim($data['requirements']),
            'status' => 'new',
            'ip' => $request->ip(),
            'user_agent' => Str::limit((string) $request->userAgent(), 250, ''),
        ]);

        $this->notifyTeam($r);
        $this->confirm($r);

        return response()->json([
            'success' => true,
            'message' => 'Thank you. We have your request.',
            'data' => ['reference' => $r->reference, 'company' => $r->company, 'industry' => $r->industry],
        ], 201);
    }

    private function notifyTeam(CustomErpRequest $r): void
    {
        $body = implode("\n", [
            "New custom ERP request ({$r->reference}): {$r->industry}",
            '',
            "{$r->company}, " . trim("{$r->city}, {$r->country}", ', ') . " · {$r->company_size} people" . ($r->locations ? " · {$r->locations} locations" : ''),
            "{$r->contact_name}" . ($r->role ? " ({$r->role})" : '') . " <{$r->email}>, {$r->phone}",
            'Wants: ' . ($r->modules ? implode(', ', $r->modules) : 'not chosen') . ' · ' . CustomErpRequest::TIMELINE_LABEL[$r->timeline],
            '',
            Str::limit($r->requirements, 1500),
            '',
            'Open in the admin panel: ' . config('billing.website_url') . '/admin/custom-erp?id=' . $r->id,
        ]);
        foreach (PlatformAdmin::where('is_active', true)->pluck('email') as $email) {
            $this->send($email, null, "Custom ERP request: {$r->company} ({$r->industry})", $body, $r);
        }
    }

    private function confirm(CustomErpRequest $r): void
    {
        $body = implode("\n", [
            "Hello {$r->contact_name},",
            '',
            "Thank you for telling us about {$r->company}. We have your request for a Ceylon ERP fitted to your {$r->industry} business.",
            '',
            "Your reference: {$r->reference}",
            '',
            'Our team will read your requirements and contact you to arrange a conversation. There is no cost or commitment at this stage.',
            '',
            'Questions? Reply to this email or call 070 293 2000.',
            '',
            'Ceylon ERP · SoftCode LK (Pvt) Ltd',
        ]);
        $this->send($r->email, $r->contact_name, "Your custom ERP request ({$r->reference})", $body, $r);
    }

    private function send(string $to, ?string $name, string $subject, string $body, CustomErpRequest $r): void
    {
        try {
            Mail::raw($body, fn ($m) => $m->to($to, $name)->subject($subject));
        } catch (\Throwable $e) {
            Log::warning('Custom ERP request email not sent', ['request' => $r->id, 'error' => $e->getMessage()]);
        }
    }
}
