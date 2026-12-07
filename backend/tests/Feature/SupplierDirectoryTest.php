<?php

namespace Tests\Feature;

use App\Models\Platform\DirectorySupplier;
use App\Models\Platform\PlatformAdmin;
use App\Models\Platform\SupplierLink;
use App\Models\Supplier;
use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsValuationSchema;
use Tests\TestCase;

/** Supplier directory: registration on the website, approval in the platform admin, and adding suppliers in the ERP. */
class SupplierDirectoryTest extends TestCase
{
    use BuildsValuationSchema;

    private string $adminToken;

    protected function setUp(): void
    {
        parent::setUp();
        config(['database.connections.platform' => ['driver' => 'sqlite', 'database' => ':memory:', 'prefix' => '', 'foreign_key_constraints' => true]]);
        Artisan::call('migrate', ['--database' => 'platform', '--path' => 'database/migrations/platform', '--force' => true]);
        config(['tenancy.enabled' => true, 'tenancy.supplier_directory' => true, 'tenancy.default_database_without_code' => true]);

        // The ERP side: the original installation's own database, with a full suppliers table.
        $this->buildValuationSchema();
        Schema::drop('suppliers');
        Schema::create('suppliers', function (Blueprint $t) {
            $t->id();
            $t->string('name');
            $t->string('contact_person');
            $t->string('email')->nullable();
            $t->string('phone')->nullable();
            $t->text('address')->nullable();
            $t->string('company')->nullable();
            $t->boolean('vat_registered')->default(false);
            $t->string('vat_number')->nullable();
            $t->string('status')->default('active');
            $t->unsignedBigInteger('directory_supplier_id')->nullable();
            $t->decimal('outstanding_balance', 15, 2)->default(0);
            $t->timestamps();
        });
        Schema::table('companies', fn (Blueprint $t) => $t->string('email')->nullable());
        DB::table('companies')->insert(['name' => 'Lanka Sweets', 'email' => 'office@lankasweets.test']);

        PlatformAdmin::create(['name' => 'Owner', 'email' => 'owner@ceylonerp.test', 'password' => 'Correct-horse-42']);
        $this->adminToken = $this->postJson('/api/platform/admin/login', ['email' => 'owner@ceylonerp.test', 'password' => 'Correct-horse-42'])->assertOk()->json('data.token');
    }

    private function form(array $overrides = []): array
    {
        return array_merge([
            'company_name' => 'Ruhunu Packaging', 'contact_person' => 'Kamal Perera', 'email' => 'Sales@Ruhunu.test', 'phone' => '077 123 4567',
            'address' => '12 Main Street', 'district' => 'Galle', 'serves' => ['Galle', 'Matara'], 'categories' => ['packaging', 'other'],
            'description' => 'Printed boxes and labels for bakeries.', 'accept_terms' => true,
        ], $overrides);
    }

    private function admin(string $method, string $uri, array $body = [])
    {
        return $this->json($method, "/api/platform/admin/$uri", $body, ['Authorization' => "Bearer {$this->adminToken}"]);
    }

    private function erpUser(): User
    {
        $user = User::create(['name' => 'Nimal', 'email' => 'nimal@lankasweets.test', 'password' => Hash::make('Secret#123')]);
        Sanctum::actingAs($user);

        return $user;
    }

    public function test_suppliers_register_and_wait_for_approval(): void
    {
        Mail::fake();
        $this->getJson('/api/platform/suppliers/options')->assertOk()->assertJsonCount(25, 'data.districts')->assertJsonPath('data.island_wide', 'Island-wide');

        $this->postJson('/api/platform/suppliers/register', $this->form(['categories' => []]))->assertStatus(422)->assertJsonValidationErrors('categories');
        $this->postJson('/api/platform/suppliers/register', $this->form(['district' => 'Atlantis']))->assertStatus(422);
        $this->postJson('/api/platform/suppliers/register', $this->form(['fax' => 'bot']))->assertStatus(422);
        $this->postJson('/api/platform/suppliers/register', $this->form(['serves' => ['Galle', 'Island-wide']]))->assertCreated();

        $s = DirectorySupplier::sole();
        $this->assertSame(['pending', 'sales@ruhunu.test', ['Island-wide']], [$s->status, $s->email, $s->serves]);

        // One listing per email.
        $this->postJson('/api/platform/suppliers/register', $this->form())->assertStatus(422)->assertJsonValidationErrors('email');
        $this->admin('GET', 'overview')->assertJsonPath('data.suppliers.pending', 1);
    }

    public function test_only_approved_suppliers_are_shown_in_the_erp_and_can_be_added_once(): void
    {
        Mail::fake();
        $this->postJson('/api/platform/suppliers/register', $this->form())->assertCreated();
        $this->postJson('/api/platform/suppliers/register', $this->form(['company_name' => 'Kandy Spices', 'email' => 'k@spice.test', 'district' => 'Kandy', 'serves' => ['Island-wide'], 'categories' => ['spices']]))->assertCreated();
        [$pack, $spice] = DirectorySupplier::orderBy('id')->get()->all();

        $this->erpUser();
        $this->getJson('/api/stock/supplier-directory')->assertOk()->assertJsonCount(0, 'data');

        // Approve one, reject the other (reason required).
        $this->admin('POST', "suppliers/{$pack->id}/action", ['action' => 'approve'])->assertOk()->assertJsonPath('data.status', 'approved');
        $this->admin('POST', "suppliers/{$spice->id}/action", ['action' => 'reject'])->assertStatus(422);
        $this->admin('POST', "suppliers/{$spice->id}/action", ['action' => 'reject', 'reason' => 'Could not verify the business'])->assertOk()->assertJsonPath('data.status', 'rejected');

        $this->getJson('/api/stock/supplier-directory')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.company_name', 'Ruhunu Packaging')->assertJsonPath('data.0.added', false);
        // Filters: by category and by area served.
        $this->getJson('/api/stock/supplier-directory?category=spices')->assertJsonCount(0, 'data');
        $this->getJson('/api/stock/supplier-directory?district=Matara')->assertJsonCount(1, 'data');
        $this->getJson('/api/stock/supplier-directory?district=Jaffna')->assertJsonCount(0, 'data');

        // Add: creates the supplier in this company's list, once; the platform knows who added it.
        $this->postJson("/api/stock/supplier-directory/{$spice->id}/add")->assertNotFound();
        $this->postJson("/api/stock/supplier-directory/{$pack->id}/add")->assertCreated()->assertJsonPath('data.created', true);
        $this->postJson("/api/stock/supplier-directory/{$pack->id}/add")->assertOk()->assertJsonPath('data.created', false);

        $local = Supplier::sole();
        $this->assertSame(['Ruhunu Packaging', 'Kamal Perera', 'sales@ruhunu.test', '12 Main Street, Galle', $pack->id], [$local->name, $local->contact_person, $local->email, $local->address, $local->directory_supplier_id]);
        $this->getJson('/api/stock/supplier-directory')->assertJsonPath('data.0.added', true)->assertJsonPath('data.0.local_supplier_id', $local->id);

        $link = SupplierLink::sole();
        $this->assertSame(['Lanka Sweets', 'Nimal', $local->id], [$link->company_name, $link->added_by, $link->local_supplier_id]);
        $this->admin('GET', "suppliers/{$pack->id}")->assertJsonPath('data.links.0.company_name', 'Lanka Sweets');

        // Hidden: gone from the directory; the company keeps its own supplier.
        $this->admin('POST', "suppliers/{$pack->id}/action", ['action' => 'hide', 'reason' => 'Complaints'])->assertOk();
        $this->getJson('/api/stock/supplier-directory')->assertJsonCount(0, 'data');
        $this->assertSame(1, Supplier::count());

        // A rejected supplier may register again.
        $this->postJson('/api/platform/suppliers/register', $this->form(['company_name' => 'Kandy Spices', 'email' => 'k@spice.test', 'district' => 'Kandy', 'serves' => ['Kandy'], 'categories' => ['spices']]))->assertCreated();
    }

    public function test_the_directory_needs_ceylon_erp_online(): void
    {
        config(['tenancy.enabled' => false]);
        $this->erpUser();
        $this->getJson('/api/stock/supplier-directory')->assertStatus(503);
    }

    public function test_the_directory_is_hidden_while_switched_off(): void
    {
        config(['tenancy.supplier_directory' => false]);
        $this->getJson('/api/platform/suppliers/options')->assertNotFound();
        $this->postJson('/api/platform/suppliers/register', [])->assertNotFound();
        $this->erpUser();
        $this->getJson('/api/stock/supplier-directory')->assertNotFound();
        $this->postJson('/api/stock/supplier-directory/1/add')->assertNotFound();
    }
}
