<?php

namespace App\Http\Controllers\Api\Platform\Admin;

use App\Http\Controllers\Controller;
use App\Models\Platform\CustomerStory;
use App\Models\Platform\PlatformAdmin;
use App\Models\Platform\PlatformAuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;

/**
 * Customer stories in the super admin dashboard (Admin › Customers). Published stories show on the website.
 *   GET    stories          all stories, in website order
 *   POST   stories          add (multipart; optional logo: png, jpg or webp up to 1 MB)
 *   POST   stories/{id}     change (multipart; remove_logo=1 drops the logo)
 *   DELETE stories/{id}     delete
 *   POST   stories/reorder  {ids: [...]} new order
 * Only one story is featured at a time: featuring one un-features the rest.
 */
class StoryAdminController extends Controller
{
    private const LOGO_DIR = 'customer-stories';

    public function index(): JsonResponse
    {
        $stories = CustomerStory::query()->inOrder()->get();

        return response()->json([
            'success' => true,
            'data' => $stories->map(fn (CustomerStory $s) => $this->row($s))->values(),
            'meta' => ['total' => $stories->count(), 'published' => $stories->where('is_published', true)->count()],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);
        $story = DB::connection('platform')->transaction(function () use ($request, $data) {
            $story = new CustomerStory($data);
            $story->sort_order = (int) CustomerStory::max('sort_order') + 1;
            if ($request->hasFile('logo')) {
                $story->logo_path = $request->file('logo')->store(self::LOGO_DIR, 'local');
            }
            $story->save();
            $this->keepOneFeatured($story);

            return $story;
        });

        PlatformAuditLog::record($this->admin($request), null, 'story.created', ['story_id' => $story->id, 'company' => $story->company]);

        return response()->json(['success' => true, 'message' => 'Story added.', 'data' => $this->row($story->refresh())], 201);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $story = CustomerStory::findOrFail($id);
        $data = $this->validated($request);
        $old = $story->logo_path;

        $story->fill($data);
        if ($request->hasFile('logo')) {
            $story->logo_path = $request->file('logo')->store(self::LOGO_DIR, 'local');
        } elseif ($request->boolean('remove_logo')) {
            $story->logo_path = null;
        }
        $changed = array_keys($story->getDirty());
        DB::connection('platform')->transaction(function () use ($story) {
            $story->save();
            $this->keepOneFeatured($story);
        });
        if ($old && $old !== $story->logo_path) {
            Storage::disk('local')->delete($old);
        }

        PlatformAuditLog::record($this->admin($request), null, 'story.updated', ['story_id' => $story->id, 'company' => $story->company, 'changed' => $changed]);

        return response()->json(['success' => true, 'message' => 'Story saved.', 'data' => $this->row($story->refresh())]);
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $story = CustomerStory::findOrFail($id);
        $story->delete();
        if ($story->logo_path) {
            Storage::disk('local')->delete($story->logo_path);
        }

        PlatformAuditLog::record($this->admin($request), null, 'story.deleted', ['story_id' => $id, 'company' => $story->company]);

        return response()->json(['success' => true, 'message' => 'Story deleted.']);
    }

    public function reorder(Request $request): JsonResponse
    {
        $ids = $request->validate([
            'ids' => ['required', 'array', 'max:500'],
            'ids.*' => ['integer', 'distinct'],
        ])['ids'];

        DB::connection('platform')->transaction(function () use ($ids) {
            foreach (array_values($ids) as $i => $id) {
                CustomerStory::whereKey($id)->update(['sort_order' => $i + 1]);
            }
        });

        PlatformAuditLog::record($this->admin($request), null, 'story.reordered', ['ids' => array_values($ids)]);

        return $this->index();
    }

    /** Form fields. Results are the short facts shown with the featured story ("40%" — "less time on paperwork"). */
    private function validated(Request $request): array
    {
        // Multipart forms send results as JSON text.
        if (is_string($request->input('results'))) {
            $request->merge(['results' => json_decode($request->input('results'), true) ?? []]);
        }

        $data = $request->validate([
            'company' => ['required', 'string', 'max:120'],
            'industry' => ['required', 'string', 'max:60'],
            'place' => ['nullable', 'string', 'max:80'],
            'person' => ['required', 'string', 'max:100'],
            'role' => ['nullable', 'string', 'max:100'],
            'quote' => ['required', 'string', 'min:10', 'max:1200'],
            'results' => ['nullable', 'array', 'max:4'],
            'results.*.value' => ['required', 'string', 'max:20'],
            'results.*.label' => ['required', 'string', 'max:60'],
            'is_featured' => ['sometimes', 'boolean'],
            'is_published' => ['sometimes', 'boolean'],
            'logo' => ['nullable', 'file', 'mimes:png,jpg,jpeg,webp', 'mimetypes:image/png,image/jpeg,image/webp', 'max:1024'],
            'remove_logo' => ['sometimes', 'boolean'],
        ]);

        $data['results'] = array_values(array_map(
            fn ($r) => ['value' => trim($r['value']), 'label' => trim($r['label'])],
            $data['results'] ?? []
        ));
        unset($data['logo'], $data['remove_logo']);

        return array_map(fn ($v) => is_string($v) ? trim($v) : $v, $data);
    }

    private function keepOneFeatured(CustomerStory $story): void
    {
        if ($story->is_featured) {
            CustomerStory::where('id', '!=', $story->id)->where('is_featured', true)->update(['is_featured' => false]);
        }
    }

    private function admin(Request $request): ?PlatformAdmin
    {
        return $request->attributes->get('platform_admin');
    }

    private function row(CustomerStory $s): array
    {
        return [
            'id' => $s->id,
            'company' => $s->company,
            'industry' => $s->industry,
            'place' => $s->place,
            'person' => $s->person,
            'role' => $s->role,
            'quote' => $s->quote,
            'results' => array_values($s->results ?? []),
            // Signed so the admin panel can show logos of stories that are not published yet.
            'logo' => $s->logo_path
                ? URL::temporarySignedRoute('platform.story.logo', now()->addHours(12), ['id' => $s->id, 'v' => $s->updated_at?->timestamp])
                : null,
            'is_featured' => $s->is_featured,
            'is_published' => $s->is_published,
            'sort_order' => $s->sort_order,
            'updated_at' => $s->updated_at?->toIso8601String(),
        ];
    }
}
