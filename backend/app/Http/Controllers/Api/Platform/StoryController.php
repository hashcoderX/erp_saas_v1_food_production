<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Platform\CustomerStory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\Response;

/**
 * Customer stories for the public website:
 *   GET /api/platform/stories            published stories, featured first
 *   GET /api/platform/stories/{id}/logo  a published story's logo
 */
class StoryController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => CustomerStory::where('is_published', true)->inOrder()->get()->map->card()->values(),
        ]);
    }

    /** Published stories' logos for everyone; any story's logo with a signed link (the admin panel's preview). */
    public function logo(Request $request, int $id): Response
    {
        $story = CustomerStory::when(! $request->hasValidSignature(), fn ($q) => $q->where('is_published', true))->findOrFail($id);
        abort_unless($story->logo_path && Storage::disk('local')->exists($story->logo_path), 404);

        return Storage::disk('local')->response($story->logo_path, null, [
            'Cache-Control' => 'public, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
