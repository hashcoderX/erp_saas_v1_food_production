<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\PrivateFile;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsValuationSchema;
use Tests\TestCase;

/** Fixes for the Medium findings of the weakness assessment (W-10 … W-20). */
class MediumRiskFixesTest extends TestCase
{
    use BuildsValuationSchema;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildValuationSchema();
        Schema::create('system_settings', function (Blueprint $t) {
            $t->id();
            $t->string('key')->unique();
            $t->text('value')->nullable();
            $t->timestamps();
        });
        Schema::create('audit_logs', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('user_id')->nullable();
            $t->string('user_name')->nullable();
            $t->string('action', 60);
            $t->string('subject_type', 120)->nullable();
            $t->unsignedBigInteger('subject_id')->nullable();
            $t->string('summary', 500)->nullable();
            $t->json('before')->nullable();
            $t->json('after')->nullable();
            $t->text('reason')->nullable();
            $t->string('ip', 45)->nullable();
            $t->timestamp('created_at')->nullable();
        });
        \App\Support\SecurityPolicy::forget();
    }

    private function user(array $attrs = []): User
    {
        static $n = 900;
        $n++;

        return User::create(array_merge(['name' => "U{$n}", 'email' => "m{$n}@example.test", 'password' => Hash::make('Secret#123')], $attrs));
    }

    public function test_private_files_need_a_valid_signed_link(): void
    {
        Storage::fake('local');
        Storage::disk('local')->put('cvs/test.pdf', '%PDF-1.4 test');

        $url = PrivateFile::url('cvs/test.pdf');
        $this->get($url)->assertOk();
        $this->get(preg_replace('/signature=[^&]+/', 'signature=forged', $url))->assertForbidden();
        $this->get('/files/' . rtrim(strtr(base64_encode('cvs/test.pdf'), '+/', '-_'), '='))->assertForbidden();
        $this->get('/media/candidates/1/photo')->assertNotFound();
    }

    public function test_page_size_is_capped(): void
    {
        Sanctum::actingAs($this->user());
        // Valuation list endpoints aren't paginated, but the middleware rewrites the query on any route.
        $request = \Illuminate\Http\Request::create('/api/x', 'GET', ['per_page' => '1000000']);
        (new \App\Http\Middleware\LimitPageSize())->handle($request, fn ($r) => response('ok'));
        $this->assertSame('1000', $request->query('per_page'));
    }

    public function test_one_computer_cannot_lock_someone_out_from_another(): void
    {
        $victim = $this->user();
        for ($i = 0; $i < 5; $i++) {
            $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.66'])
                ->postJson('/api/login', ['email' => $victim->email, 'password' => 'wrong'])->assertStatus(422);
        }
        $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.66'])
            ->postJson('/api/login', ['email' => $victim->email, 'password' => 'Secret#123'])->assertStatus(429);

        // The real owner, on their own computer, can still sign in.
        $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.5'])
            ->postJson('/api/login', ['email' => $victim->email, 'password' => 'Secret#123'])->assertOk();
    }

    public function test_sign_out_everywhere_ends_all_sessions(): void
    {
        $user = $this->user();
        $a = $user->createToken('a')->plainTextToken;
        $user->createToken('b');

        $this->withToken($a)->postJson('/api/logout-all')->assertOk();
        $this->assertSame(0, DB::table('personal_access_tokens')->where('tokenable_id', $user->id)->count());
    }

    public function test_locked_module_blocks_reading_accounts_books(): void
    {
        $user = $this->user(['role' => 'Sales Ref', 'employee_id' => 77]);
        DB::table('dashboard_widget_permissions')->insert([
            ['user_id' => $user->id, 'widget_key' => 'accounts', 'is_visible' => false],
            ['user_id' => $user->id, 'widget_key' => '__widget_controls_lock__', 'is_visible' => true],
        ]);
        Sanctum::actingAs($user);
        $this->getJson('/api/petty-cash-transactions')->assertForbidden();
    }

    public function test_attendance_changes_need_hr_or_a_manager(): void
    {
        Sanctum::actingAs($this->user(['role' => 'Sales Ref', 'employee_id' => 78]));
        $this->postJson('/api/hr/attendance/mark', [])->assertForbidden();
        $this->postJson('/api/hr/attendance/device-events', [])->assertForbidden();
    }
}
