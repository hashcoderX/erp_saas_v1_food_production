<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Platform\DirectorySupplier;
use App\Services\Suppliers\SupplierDirectory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Supplier registration on the public website (ceylonerp.com/suppliers):
 *   GET  /api/platform/suppliers/options    categories and districts for the form
 *   POST /api/platform/suppliers/register   saves the supplier as "pending" until the platform team approves it
 * Approved suppliers appear in the supplier directory inside every company's ERP (Stock › Supplier directory).
 */
class SupplierSignupController extends Controller
{
    public function options(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => [
            'categories' => collect(DirectorySupplier::CATEGORIES)->map(fn ($label, $key) => ['key' => $key, 'label' => $label])->values(),
            'districts' => DirectorySupplier::DISTRICTS,
            'island_wide' => DirectorySupplier::ISLAND_WIDE,
        ]]);
    }

    public function register(Request $request): JsonResponse
    {
        // Hidden field that people never see: anything in it means a bot filled the form.
        if (filled($request->input('fax'))) {
            return response()->json(['success' => false, 'message' => 'Please check the form and try again.'], 422);
        }

        $areas = [...DirectorySupplier::DISTRICTS, DirectorySupplier::ISLAND_WIDE];
        $validator = Validator::make($request->all(), [
            'company_name' => ['required', 'string', 'min:2', 'max:120'],
            'contact_person' => ['required', 'string', 'min:2', 'max:100'],
            'email' => ['required', 'string', 'email:rfc', 'max:150'],
            'phone' => ['required', 'string', 'regex:/^\+?[0-9 ]{9,16}$/'],
            'address' => ['nullable', 'string', 'max:255'],
            'district' => ['required', Rule::in(DirectorySupplier::DISTRICTS)],
            'serves' => ['required', 'array', 'min:1'],
            'serves.*' => ['string', Rule::in($areas)],
            'categories' => ['required', 'array', 'min:1'],
            'categories.*' => ['string', Rule::in(array_keys(DirectorySupplier::CATEGORIES))],
            'description' => ['nullable', 'string', 'max:1000'],
            'website' => ['nullable', 'string', 'max:200', 'url:http,https'],
            'business_reg_no' => ['nullable', 'string', 'max:40'],
            'accept_terms' => ['accepted'],
        ], [
            'phone.regex' => 'Enter a phone number, for example 077 123 4567.',
            'serves.required' => 'Choose at least one area you deliver to.',
            'categories.required' => 'Choose at least one thing you supply.',
            'website.url' => 'Enter the full website address, for example https://example.lk',
            'accept_terms.accepted' => 'Please accept the terms to continue.',
        ], [
            'company_name' => 'company name',
            'contact_person' => 'contact person',
            'business_reg_no' => 'business registration number',
        ]);

        if ($validator->fails()) {
            return response()->json(['success' => false, 'message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }

        // Only registrations that pass the form count: 5 per connection per hour (none when developing).
        if (!app()->environment('local', 'testing')) {
            $key = 'supplier-signup:' . $request->ip();
            if (RateLimiter::tooManyAttempts($key, 5)) {
                $minutes = (int) ceil(RateLimiter::availableIn($key) / 60);

                return response()->json(['success' => false, 'message' => "Too many registrations from this connection. Please try again in $minutes minutes."], 429);
            }
            RateLimiter::hit($key, 3600);
        }

        $data = $validator->validated();
        $email = Str::lower(trim($data['email']));

        // One listing per email; a rejected supplier may register again with corrected details.
        if (DirectorySupplier::where('email', $email)->where('status', '!=', DirectorySupplier::REJECTED)->exists()) {
            return response()->json([
                'success' => false,
                'message' => 'This email is already registered in the supplier directory. Call 070 293 2000 to change your listing.',
                'errors' => ['email' => ['This email is already registered in the supplier directory.']],
            ], 422);
        }

        // Island-wide covers everything: keep just that.
        $serves = array_values(array_unique($data['serves']));
        if (in_array(DirectorySupplier::ISLAND_WIDE, $serves, true)) {
            $serves = [DirectorySupplier::ISLAND_WIDE];
        }

        $supplier = DirectorySupplier::create([
            'company_name' => trim($data['company_name']),
            'contact_person' => trim($data['contact_person']),
            'email' => $email,
            'phone' => preg_replace('/\s+/', ' ', trim($data['phone'])),
            'address' => isset($data['address']) ? trim($data['address']) : null,
            'district' => $data['district'],
            'serves' => $serves,
            'categories' => array_values(array_intersect(array_keys(DirectorySupplier::CATEGORIES), $data['categories'])),
            'description' => isset($data['description']) ? trim($data['description']) : null,
            'website' => $data['website'] ?? null,
            'business_reg_no' => isset($data['business_reg_no']) ? trim($data['business_reg_no']) : null,
            'status' => DirectorySupplier::PENDING,
            'signup_ip' => $request->ip(),
        ]);

        SupplierDirectory::email($supplier, 'registration received', [
            "Thank you for registering {$supplier->company_name} in the Ceylon ERP supplier directory.",
            'Our team checks every new supplier, usually within one working day. We will email you when your listing is live.',
            'Once it is, food manufacturers using Ceylon ERP can find you and add you to their supplier list.',
        ]);

        return response()->json([
            'success' => true,
            'message' => 'Thank you. Your registration is waiting for approval; we will email you when your listing is live.',
            'data' => ['company_name' => $supplier->company_name, 'email' => $supplier->email],
        ], 201);
    }
}
