<?php

namespace Tests\Feature;

use App\Models\Platform\CustomErpRequest;
use App\Models\Platform\PlatformAdmin;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

/** Custom ERP requests: a business in another industry asks on the website; the team follows up in the admin panel. */
class CustomErpRequestTest extends TestCase
{
    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        config(['database.connections.platform' => ['driver' => 'sqlite', 'database' => ':memory:', 'prefix' => '', 'foreign_key_constraints' => true]]);
        Artisan::call('migrate', ['--database' => 'platform', '--path' => 'database/migrations/platform', '--force' => true]);

        PlatformAdmin::create(['name' => 'Nimal Perera', 'email' => 'owner@ceylonerp.test', 'password' => 'Correct-horse-42']);
        $this->token = $this->postJson('/api/platform/admin/login', ['email' => 'owner@ceylonerp.test', 'password' => 'Correct-horse-42'])
            ->assertOk()->json('data.token');
    }

    private function admin(): array
    {
        return ['Authorization' => "Bearer {$this->token}"];
    }

    private function form(array $extra = []): array
    {
        return $extra + [
            'industry' => 'Garment factory',
            'company' => 'Lanka Threads (Pvt) Ltd',
            'contact_name' => 'Sanjeewa Silva',
            'role' => 'Operations Manager',
            'email' => 'Sanjeewa@LankaThreads.test',
            'phone' => '+94 71 555 1234',
            'country' => 'Sri Lanka',
            'city' => 'Katunayake',
            'company_size' => '201-500',
            'locations' => 2,
            'modules' => ['Production', 'Stock & warehouse', 'HR & payroll'],
            'current_system' => 'Excel and Tally',
            'timeline' => '1-3_months',
            'contact_by' => 'meeting',
            'requirements' => 'We sew for export buyers. We need cut-to-pack tracking by style and size, piece-rate wages and buyer-wise costing.',
            'consent' => true,
        ];
    }

    public function test_a_business_asks_for_a_custom_erp_and_the_team_follows_up(): void
    {
        // Bots, missing details and too-short requirements are refused.
        $this->postJson('/api/platform/custom-erp', $this->form(['fax' => 'x']))->assertStatus(422);
        $this->postJson('/api/platform/custom-erp', $this->form(['company_size' => '7']))->assertStatus(422)->assertJsonValidationErrors('company_size');
        $this->postJson('/api/platform/custom-erp', $this->form(['requirements' => 'An ERP']))->assertStatus(422)->assertJsonValidationErrors('requirements');
        $this->postJson('/api/platform/custom-erp', $this->form(['consent' => false]))->assertStatus(422)->assertJsonValidationErrors('consent');

        $ref = $this->postJson('/api/platform/custom-erp', $this->form())->assertCreated()->json('data.reference');
        $this->assertMatchesRegularExpression('/^CUS-[A-Z2-9]{6}$/', $ref);
        $r = CustomErpRequest::where('reference', $ref)->first();
        $this->assertSame('sanjeewa@lankathreads.test', $r->email);
        $this->assertSame(['Production', 'Stock & warehouse', 'HR & payroll'], $r->modules);

        // The team and the business are emailed.
        $sent = collect(app('mailer')->getSymfonyTransport()->messages())->map(fn ($m) => $m->getOriginalMessage());
        $this->assertSame(['owner@ceylonerp.test', 'sanjeewa@lankathreads.test'], $sent->map(fn ($m) => $m->getTo()[0]->getAddress())->all());
        $this->assertStringContainsString($ref, $sent[1]->getTextBody());

        $this->postJson('/api/platform/custom-erp', $this->form(['industry' => 'Pharmacy chain', 'company' => 'MediPlus', 'email' => 'it@mediplus.test', 'requirements' => '=cmd|calc. We have 12 pharmacies and need batch expiry tracking.']))->assertCreated();

        // Admin only; list, filter by industry, search, overview count.
        $this->getJson('/api/platform/admin/custom-erp')->assertStatus(401);
        $this->getJson('/api/platform/admin/custom-erp', $this->admin())->assertOk()->assertJsonCount(2, 'data')
            ->assertJsonPath('meta.counts.new', 2)->assertJsonPath('meta.industries.Garment factory', 1);
        $this->getJson('/api/platform/admin/custom-erp?industry=Pharmacy%20chain', $this->admin())->assertJsonCount(1, 'data')->assertJsonPath('data.0.company', 'MediPlus');
        $this->getJson('/api/platform/admin/custom-erp?q=piece-rate', $this->admin())->assertJsonCount(1, 'data')->assertJsonPath('data.0.reference', $ref);
        $this->getJson('/api/platform/admin/overview', $this->admin())->assertJsonPath('data.custom_erp.new', 2);

        // Details and follow-up.
        $this->getJson("/api/platform/admin/custom-erp/{$r->id}", $this->admin())->assertOk()->assertJsonPath('data.current_system', 'Excel and Tally');
        $this->postJson("/api/platform/admin/custom-erp/{$r->id}", ['status' => 'maybe'], $this->admin())->assertStatus(422);
        $this->postJson("/api/platform/admin/custom-erp/{$r->id}", ['status' => 'meeting', 'admin_notes' => 'Factory visit on Tuesday'], $this->admin())
            ->assertOk()->assertJsonPath('data.status', 'meeting');
        $this->assertDatabaseHas('platform_audit_logs', ['action' => 'custom_erp.updated'], 'platform');
        $this->getJson('/api/platform/admin/overview', $this->admin())->assertJsonPath('data.custom_erp.new', 1)->assertJsonPath('data.custom_erp.open', 2);

        // CSV export, with formula-like text made safe.
        $csv = $this->get('/api/platform/admin/custom-erp/export', $this->admin())->assertOk()->streamedContent();
        $this->assertStringContainsString('Lanka Threads', $csv);
        $this->assertStringContainsString("'=cmd|calc", $csv);
    }
}
