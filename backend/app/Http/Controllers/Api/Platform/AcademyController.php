<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Platform\AcademyRegistration;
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
 * POST /api/platform/academy/register: the registration form on the website's /learn page, for learners and job
 * seekers. The team is emailed and follows up in Admin › Learners; the person gets an email with their reference.
 * Each registration is kept on its own (Admin › Learners shows when an email registered before).
 */
class AcademyController extends Controller
{
    public function register(Request $request): JsonResponse
    {
        // Hidden field that people never see: anything in it means a bot filled the form.
        if (filled($request->input('fax'))) {
            return response()->json(['success' => false, 'message' => 'Please check the form and try again.'], 422);
        }

        $jobs = in_array($request->input('type'), ['job_seeker', 'both'], true);
        $validator = Validator::make($request->all(), [
            'type' => ['required', Rule::in(AcademyRegistration::TYPES)],
            'name' => ['required', 'string', 'min:2', 'max:100'],
            'email' => ['required', 'string', 'email:rfc', 'max:150'],
            'phone' => ['required', 'string', 'max:30', 'regex:/^\+?[0-9 ()\-]{7,30}$/'],
            'country' => ['required', 'string', 'max:80'],
            'city' => ['nullable', 'string', 'max:80'],
            'current_status' => ['required', Rule::in(AcademyRegistration::CURRENT)],
            'education' => ['nullable', 'string', 'max:150'],
            'experience' => ['required', Rule::in(AcademyRegistration::EXPERIENCE)],
            'interests' => ['nullable', 'array', 'max:12'],
            'interests.*' => ['string', 'max:60'],
            'study_mode' => ['nullable', Rule::in(AcademyRegistration::MODES)],
            'job_roles' => [$jobs ? 'required' : 'nullable', 'string', 'max:200'],
            'cv_link' => ['nullable', 'string', 'max:255', 'url:http,https'],
            'share_with_employers' => ['sometimes', 'boolean'],
            'message' => ['nullable', 'string', 'max:1500'],
            'consent' => ['accepted'],
        ], [
            'phone.regex' => 'Please enter a phone number with digits only (a leading + is fine).',
            'job_roles.required' => 'Tell us the kind of job you are looking for.',
            'consent.accepted' => 'Please agree that we may contact you.',
            'cv_link.url' => 'The CV or LinkedIn link must be a full web address (https://…).',
        ]);
        if ($validator->fails()) {
            return response()->json(['success' => false, 'message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }

        // 5 registrations per connection per hour (none when developing).
        if (! app()->environment('local', 'testing')) {
            $key = 'academy-register:' . $request->ip();
            if (RateLimiter::tooManyAttempts($key, 5)) {
                return response()->json(['success' => false, 'message' => 'Too many registrations from this connection. Please call 070 293 2000 or try again later.'], 429);
            }
            RateLimiter::hit($key, 3600);
        }

        $data = $validator->validated();
        $fields = [
            'type' => $data['type'],
            'name' => trim($data['name']),
            'email' => strtolower(trim($data['email'])),
            'phone' => trim($data['phone']),
            'country' => trim($data['country']),
            'city' => filled($data['city'] ?? null) ? trim($data['city']) : null,
            'current_status' => $data['current_status'],
            'education' => filled($data['education'] ?? null) ? trim($data['education']) : null,
            'experience' => $data['experience'],
            'interests' => array_values(array_unique(array_map('trim', $data['interests'] ?? []))),
            'study_mode' => $data['study_mode'] ?? null,
            // Job details only for people looking for a job.
            'job_roles' => $jobs ? trim($data['job_roles']) : null,
            'cv_link' => $jobs && filled($data['cv_link'] ?? null) ? trim($data['cv_link']) : null,
            'share_with_employers' => $jobs && (bool) ($data['share_with_employers'] ?? false),
            'message' => filled($data['message'] ?? null) ? trim($data['message']) : null,
            'ip' => $request->ip(),
            'user_agent' => Str::limit((string) $request->userAgent(), 250, ''),
        ];

        $registration = AcademyRegistration::create($fields + ['reference' => AcademyRegistration::newReference(), 'status' => 'new']);

        $this->notifyTeam($registration);
        $this->confirm($registration);

        return response()->json([
            'success' => true,
            'message' => 'Thank you for registering.',
            'data' => ['reference' => $registration->reference, 'type' => $registration->type, 'name' => $registration->name],
        ], 201);
    }

    private function notifyTeam(AcademyRegistration $r): void
    {
        $link = config('billing.website_url') . '/admin/learners?id=' . $r->id;
        $lines = [
            "New registration for the Ceylon ERP Academy ({$r->reference}):",
            '',
            "{$r->name} <{$r->email}>, {$r->phone}",
            AcademyRegistration::TYPE_LABEL[$r->type] . ' · ' . trim("{$r->city}, {$r->country}", ', '),
        ];
        if ($r->wantsJob()) {
            $lines[] = 'Job wanted: ' . $r->job_roles . ($r->share_with_employers ? ' (may be shared with employers)' : '');
        }
        if ($r->message) {
            $lines = array_merge($lines, ['', Str::limit($r->message, 800)]);
        }
        $lines = array_merge($lines, ['', "Open in the admin panel: $link"]);

        foreach (PlatformAdmin::where('is_active', true)->pluck('email') as $email) {
            $this->send($email, null, "Academy registration: {$r->name}", implode("\n", $lines), $r);
        }
    }

    private function confirm(AcademyRegistration $r): void
    {
        $what = match ($r->type) {
            'learner' => 'We will contact you with the dates, times and fees of the next training class.',
            'job_seeker' => 'We will contact you to talk about the work you are looking for and how our training and certificate can help.',
            default => 'We will contact you about the next training class, and about the work you are looking for.',
        };
        $body = implode("\n", [
            "Hello {$r->name},",
            '',
            'Thank you for registering with the Ceylon ERP Academy.',
            '',
            "Your reference: {$r->reference}",
            '',
            $what,
            '',
            'Questions? Reply to this email or call 070 293 2000.',
            '',
            'Ceylon ERP Academy · SoftCode LK (Pvt) Ltd',
        ]);
        $this->send($r->email, $r->name, "Your Ceylon ERP Academy registration ({$r->reference})", $body, $r);
    }

    private function send(string $to, ?string $name, string $subject, string $body, AcademyRegistration $r): void
    {
        try {
            Mail::raw($body, fn ($m) => $m->to($to, $name)->subject($subject));
        } catch (\Throwable $e) {
            Log::warning('Academy registration email not sent', ['registration' => $r->id, 'error' => $e->getMessage()]);
        }
    }
}
