<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Records each user's agreement to the system terms of use.
 * Bump TERMS_VERSION whenever the wording of the terms changes, so everyone is asked again.
 */
class TermsAcceptanceController extends Controller
{
    public const TERMS_VERSION = '2026-11-29';

    public function show(Request $request): JsonResponse
    {
        $row = DB::table('terms_acceptances')
            ->where('user_id', $request->user()->id)
            ->where('terms_version', self::TERMS_VERSION)
            ->first(['accepted_at']);

        return response()->json(['data' => [
            'version' => self::TERMS_VERSION,
            'accepted' => (bool) $row,
            'accepted_at' => $row?->accepted_at,
            'user_name' => $request->user()->name,
        ]]);
    }

    public function accept(Request $request): JsonResponse
    {
        $request->validate([
            'version' => ['required', 'string', Rule::in([self::TERMS_VERSION])],
            'agreed' => 'required|accepted',
        ], [
            'version.in' => 'The terms have changed. Reload the page and review them again.',
            'agreed.required' => 'Tick the box to confirm you agree.',
            'agreed.accepted' => 'Tick the box to confirm you agree.',
        ]);

        $now = now();
        // Keep the first acceptance; agreeing twice does not change the record.
        DB::table('terms_acceptances')->insertOrIgnore([
            'user_id' => $request->user()->id,
            'terms_version' => self::TERMS_VERSION,
            'accepted_at' => $now,
            'ip_address' => $request->ip(),
            'user_agent' => mb_substr((string) $request->userAgent(), 0, 255),
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        return $this->show($request);
    }
}
