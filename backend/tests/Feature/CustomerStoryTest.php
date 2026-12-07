<?php

namespace Tests\Feature;

use App\Models\Platform\CustomerStory;
use App\Models\Platform\PlatformAdmin;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Customer stories: added in the admin panel, shown on the website once published. */
class CustomerStoryTest extends TestCase
{
    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        config(['database.connections.platform' => ['driver' => 'sqlite', 'database' => ':memory:', 'prefix' => '', 'foreign_key_constraints' => true]]);
        Artisan::call('migrate', ['--database' => 'platform', '--path' => 'database/migrations/platform', '--force' => true]);
        Storage::fake('local');

        PlatformAdmin::create(['name' => 'Nimal Perera', 'email' => 'owner@ceylonerp.test', 'password' => 'Correct-horse-42']);
        $this->token = $this->postJson('/api/platform/admin/login', ['email' => 'owner@ceylonerp.test', 'password' => 'Correct-horse-42'])
            ->assertOk()->json('data.token');
    }

    private function admin(): array
    {
        return ['Authorization' => "Bearer {$this->token}", 'Accept' => 'application/json'];
    }

    /** A real 1×1 PNG (the fake image maker needs GD). */
    private function png(string $name): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($name, base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='));
    }

    private function story(array $extra = []): array
    {
        return $extra + [
            'company' => 'Golden Crust Bakery',
            'industry' => 'Bakery',
            'place' => 'Kandy',
            'person' => 'Kamala Silva',
            'role' => 'Owner',
            'quote' => 'We stopped guessing how much flour we have. Ceylon ERP shows it.',
        ];
    }

    public function test_admin_adds_and_publishes_a_story(): void
    {
        // Admin only.
        $this->getJson('/api/platform/admin/stories')->assertStatus(401);
        $this->postJson('/api/platform/admin/stories', $this->story(), ['Accept' => 'application/json'])->assertStatus(401);

        // Required fields.
        $this->post('/api/platform/admin/stories', ['company' => ''], $this->admin())->assertStatus(422)->assertJsonValidationErrors(['company', 'person', 'quote']);

        // Added as a draft with a logo and results (multipart sends results as JSON text).
        $id = $this->post('/api/platform/admin/stories', $this->story([
            'results' => json_encode([['value' => '40%', 'label' => 'less time on paperwork']]),
            'logo' => $this->png('logo.png'),
            'is_featured' => '1',
        ]), $this->admin())->assertCreated()
            ->assertJsonPath('data.is_published', false)->assertJsonPath('data.results.0.value', '40%')
            ->json('data.id');
        $story = CustomerStory::find($id);
        Storage::disk('local')->assertExists($story->logo_path);

        // Drafts are not on the website, and their logo is not public — only with the admin panel's signed link.
        $this->getJson('/api/platform/stories')->assertOk()->assertJsonCount(0, 'data');
        $this->get("/api/platform/stories/$id/logo")->assertNotFound();
        $signed = $this->getJson('/api/platform/admin/stories', $this->admin())->json('data.0.logo');
        $this->get($signed)->assertOk();

        // Published: on the website, with a public logo link.
        $this->post("/api/platform/admin/stories/$id", $this->story(['is_published' => '1', 'is_featured' => '1']), $this->admin())->assertOk();
        $site = $this->getJson('/api/platform/stories')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.company', 'Golden Crust Bakery')->assertJsonPath('data.0.featured', true);
        $this->get($site->json('data.0.logo'))->assertOk();

        // Every change is in the audit log.
        $this->assertDatabaseHas('platform_audit_logs', ['action' => 'story.created'], 'platform');
        $this->assertDatabaseHas('platform_audit_logs', ['action' => 'story.updated'], 'platform');
    }

    public function test_one_featured_story_order_and_delete(): void
    {
        $a = $this->post('/api/platform/admin/stories', $this->story(['company' => 'A Foods', 'is_published' => '1', 'is_featured' => '1']), $this->admin())->json('data.id');
        $b = $this->post('/api/platform/admin/stories', $this->story(['company' => 'B Foods', 'is_published' => '1']), $this->admin())->json('data.id');
        $c = $this->post('/api/platform/admin/stories', $this->story(['company' => 'C Foods', 'is_published' => '1', 'logo' => $this->png('c.png')]), $this->admin())->json('data.id');

        // Featuring C un-features A; the featured story comes first.
        $this->post("/api/platform/admin/stories/$c", $this->story(['company' => 'C Foods', 'is_published' => '1', 'is_featured' => '1']), $this->admin())->assertOk();
        $this->assertFalse(CustomerStory::find($a)->is_featured);
        $this->getJson('/api/platform/stories')->assertJsonPath('data.0.company', 'C Foods');

        // Reorder the rest.
        $this->postJson('/api/platform/admin/stories/reorder', ['ids' => [$c, $b, $a]], $this->admin())->assertOk();
        $this->assertSame(['C Foods', 'B Foods', 'A Foods'], collect($this->getJson('/api/platform/stories')->json('data'))->pluck('company')->all());

        // Logo removal and delete clean up the file.
        $path = CustomerStory::find($c)->logo_path;
        $this->post("/api/platform/admin/stories/$c", $this->story(['company' => 'C Foods', 'is_published' => '1', 'remove_logo' => '1']), $this->admin())->assertOk()->assertJsonPath('data.logo', null);
        Storage::disk('local')->assertMissing($path);

        // Only images are accepted as logos.
        $this->post("/api/platform/admin/stories/$b", $this->story(['logo' => UploadedFile::fake()->create('x.svg', 2, 'image/svg+xml')]), $this->admin())->assertStatus(422);

        $this->deleteJson("/api/platform/admin/stories/$b", [], $this->admin())->assertOk();
        $this->getJson('/api/platform/stories')->assertJsonCount(2, 'data');
    }
}
