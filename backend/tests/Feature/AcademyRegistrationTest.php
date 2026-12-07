<?php

namespace Tests\Feature;

use App\Models\Platform\AcademyRegistration;
use App\Models\Platform\PlatformAdmin;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

/** Academy registration: learners and job seekers register on the website; the team follows up in the admin panel. */
class AcademyRegistrationTest extends TestCase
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
            'type' => 'learner',
            'name' => 'Dilani Fernando',
            'email' => 'Dilani@Example.test',
            'phone' => '+94 77 123 4567',
            'country' => 'Sri Lanka',
            'city' => 'Galle',
            'current_status' => 'student',
            'experience' => 'none',
            'interests' => ['Stock', 'Accounts'],
            'study_mode' => 'online',
            'consent' => true,
        ];
    }

    public function test_learner_and_job_seeker_register_and_the_team_follows_up(): void
    {

        // Bots and incomplete forms are refused; job seekers must say what work they want; consent is required.
        $this->postJson('/api/platform/academy/register', $this->form(['fax' => 'x']))->assertStatus(422);
        $this->postJson('/api/platform/academy/register', $this->form(['consent' => false]))->assertStatus(422)->assertJsonValidationErrors('consent');
        $this->postJson('/api/platform/academy/register', $this->form(['type' => 'job_seeker']))->assertStatus(422)->assertJsonValidationErrors('job_roles');
        $this->postJson('/api/platform/academy/register', $this->form(['phone' => 'call me']))->assertStatus(422)->assertJsonValidationErrors('phone');

        // A learner: job details are ignored.
        $ref = $this->postJson('/api/platform/academy/register', $this->form(['job_roles' => 'ignored', 'share_with_employers' => true]))
            ->assertCreated()->json('data.reference');
        $this->assertMatchesRegularExpression('/^ACD-[A-Z2-9]{6}$/', $ref);
        $learner = AcademyRegistration::where('reference', $ref)->first();
        $this->assertSame('dilani@example.test', $learner->email);
        $this->assertNull($learner->job_roles);
        $this->assertFalse($learner->share_with_employers);
        // The team and the learner are emailed; the learner gets the reference.
        $sent = collect(app('mailer')->getSymfonyTransport()->messages())->map(fn ($m) => $m->getOriginalMessage());
        $this->assertSame(['owner@ceylonerp.test', 'dilani@example.test'], $sent->map(fn ($m) => $m->getTo()[0]->getAddress())->all());
        $this->assertStringContainsString($ref, $sent[1]->getTextBody());

        // A job seeker who may be shared with employers.
        $this->postJson('/api/platform/academy/register', $this->form([
            'type' => 'both', 'name' => 'Kasun Perera', 'email' => 'kasun@example.test', 'current_status' => 'not_working', 'experience' => 'some',
            'job_roles' => 'Accounts assistant', 'cv_link' => 'https://www.linkedin.com/in/kasun', 'share_with_employers' => true,
            'message' => '=HYPERLINK("http://evil")',
        ]))->assertCreated();

        // The team sees both, can filter and search, and the overview counts new ones.
        $this->getJson('/api/platform/admin/learners')->assertStatus(401);
        $this->getJson('/api/platform/admin/learners', $this->admin())->assertOk()->assertJsonCount(2, 'data')->assertJsonPath('meta.counts.new', 2);
        $this->getJson('/api/platform/admin/learners?type=jobs&share=1', $this->admin())->assertJsonCount(1, 'data')->assertJsonPath('data.0.name', 'Kasun Perera');
        $this->getJson('/api/platform/admin/learners?q=dilani', $this->admin())->assertJsonCount(1, 'data')->assertJsonPath('data.0.reference', $ref);
        $this->getJson('/api/platform/admin/overview', $this->admin())->assertJsonPath('data.learners.new', 2);

        // Follow up: status and notes, recorded in the audit log.
        $this->postJson("/api/platform/admin/learners/{$learner->id}", ['status' => 'wrong'], $this->admin())->assertStatus(422);
        $this->postJson("/api/platform/admin/learners/{$learner->id}", ['status' => 'enrolled', 'admin_notes' => 'January online class'], $this->admin())
            ->assertOk()->assertJsonPath('data.status', 'enrolled')->assertJsonPath('data.admin_notes', 'January online class');
        $this->assertDatabaseHas('platform_audit_logs', ['action' => 'academy.updated'], 'platform');

        // Registering again keeps both; the details show the earlier one.
        $again = $this->postJson('/api/platform/academy/register', $this->form())->assertCreated()->json('data.reference');
        $id = AcademyRegistration::where('reference', $again)->value('id');
        $this->getJson("/api/platform/admin/learners/$id", $this->admin())->assertOk()->assertJsonPath('data.others.0.reference', $ref);

        // CSV export, with form text that looks like a formula made safe.
        $csv = $this->get('/api/platform/admin/learners/export?type=jobs', $this->admin())->assertOk()->streamedContent();
        $this->assertStringContainsString('Kasun Perera', $csv);
        $this->assertStringContainsString("'=HYPERLINK", $csv);
        $this->assertStringNotContainsString('Dilani', $csv);
    }
}
