<?php

namespace Tests\Feature;

use App\Models\InventoryItem;
use App\Models\Outlet;
use App\Models\OutletCashier;
use App\Models\StockTransfer;
use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsValuationSchema;
use Tests\TestCase;

/**
 * What is recorded for an outlet: its business model (company-owned, or a franchise that buys stock at a
 * discount) and how that prices stock transfers; and its cashiers, each with a login and a counter's POS hardware.
 */
class OutletSetupTest extends TestCase
{
    use BuildsValuationSchema;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildValuationSchema();
        // Read by the password policy when the outlet login is created.
        Schema::create('system_settings', function (Blueprint $t) {
            $t->id();
            $t->string('key')->unique();
            $t->text('value')->nullable();
            $t->timestamps();
        });
        Schema::table('inventory_items', function (Blueprint $t) {
            $t->string('code')->nullable();
            $t->string('unit')->nullable();
            $t->decimal('sell_price', 15, 2)->nullable();
        });
        Schema::create('outlets', function (Blueprint $t) {
            $t->id();
            $t->string('name');
            $t->string('code')->unique();
            $t->string('manager_name')->nullable();
            $t->string('email')->nullable();
            $t->string('phone')->nullable();
            $t->text('address')->nullable();
            $t->string('status')->default('active');
            $t->string('business_model', 20)->default('company_owned');
            $t->decimal('franchise_discount', 5, 2)->nullable();
            $t->string('payment_terms', 20)->nullable();
            $t->unsignedSmallInteger('credit_days')->nullable();
            $t->foreignId('user_id')->nullable();
            $t->string('pos_access_key', 64)->nullable()->unique();
            $t->timestamps();
        });
        Schema::create('outlet_cashiers', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id');
            $t->foreignId('user_id')->unique();
            $t->string('name');
            $t->string('phone', 20)->nullable();
            $t->string('counter_name', 50);
            $t->string('status', 20)->default('active');
            $t->string('pos_device', 20);
            $t->string('pos_screen_size', 20)->nullable();
            $t->string('printer_paper', 10);
            $t->string('printer_connection', 20)->nullable();
            $t->boolean('has_barcode_scanner')->default(false);
            $t->boolean('has_cash_drawer')->default(false);
            $t->boolean('has_weighing_scale')->default(false);
            $t->text('pos_notes')->nullable();
            $t->timestamps();
        });
        Schema::table('outlet_sales', fn (Blueprint $t) => $t->foreignId('sold_by')->nullable());
        Schema::create('stock_transfers', function (Blueprint $t) {
            $t->id();
            $t->string('transfer_reference')->nullable();
            $t->foreignId('inventory_item_id');
            $t->foreignId('outlet_id');
            $t->decimal('quantity', 12, 2);
            $t->string('business_model', 20)->nullable();
            $t->decimal('sell_price', 15, 2)->nullable();
            $t->decimal('discount_percent', 5, 2)->default(0);
            $t->decimal('unit_price', 15, 2)->nullable();
            $t->decimal('line_total', 15, 2)->nullable();
            $t->text('notes')->nullable();
            $t->foreignId('transferred_by')->nullable();
            $t->timestamp('transferred_at');
            $t->timestamps();
        });

        Sanctum::actingAs(User::create(['name' => 'Admin', 'email' => 'admin@example.test', 'password' => Hash::make('x'), 'role' => 'Super Admin']));
    }

    private function form(array $overrides = []): array
    {
        return array_merge([
            'name' => 'Kandy town',
            'code' => 'OUT001',
            'status' => 'active',
            'outlet_user_name' => 'Kamal',
            'outlet_user_email' => 'kandy@example.test',
            'outlet_user_password' => 'Outlet#2026',
            'business_model' => 'company_owned',
        ], $overrides);
    }

    private function cashier(array $overrides = []): array
    {
        return array_merge([
            'name' => 'Nadeesha',
            'phone' => '0771234567',
            'email' => 'nadeesha@example.test',
            'password' => 'Cashier#2026',
            'counter_name' => ' Counter 1 ',
            'pos_device' => 'dual_screen',
            'pos_screen_size' => ' 15.6 inch ',
            'printer_paper' => '80mm',
            'printer_connection' => 'usb',
            'has_barcode_scanner' => true,
            'has_cash_drawer' => true,
            'has_weighing_scale' => false,
            'pos_notes' => 'Customer screen faces the queue.',
        ], $overrides);
    }

    private function outletId(): int
    {
        return $this->postJson('/api/outlets', $this->form())->assertCreated()->json('data.id');
    }

    private function franchise(array $overrides = []): array
    {
        return $this->form(array_merge([
            'business_model' => 'franchise',
            'franchise_discount' => 30,
            'payment_terms' => 'credit',
            'credit_days' => 14,
        ], $overrides));
    }

    // Business model

    public function test_a_franchise_outlet_needs_a_discount_and_payment_terms(): void
    {
        $this->postJson('/api/outlets', $this->franchise(['franchise_discount' => null, 'payment_terms' => null]))
            ->assertStatus(422)
            ->assertJsonValidationErrors(['franchise_discount', 'payment_terms']);

        $this->postJson('/api/outlets', $this->franchise(['franchise_discount' => 100, 'credit_days' => null]))
            ->assertStatus(422)
            ->assertJsonValidationErrors(['franchise_discount', 'credit_days']);

        $this->postJson('/api/outlets', $this->form(['business_model' => 'partnership']))
            ->assertStatus(422)
            ->assertJsonValidationErrors(['business_model']);

        $this->assertSame(0, Outlet::count());
    }

    public function test_franchise_terms_are_saved_and_cleared_when_the_outlet_becomes_company_owned(): void
    {
        $id = $this->postJson('/api/outlets', $this->franchise())->assertCreated()
            ->assertJsonPath('data.business_model', 'franchise')
            ->json('data.id');

        $outlet = Outlet::findOrFail($id);
        $this->assertSame(30.0, $outlet->franchise_discount);
        $this->assertSame('credit', $outlet->payment_terms);
        $this->assertSame(14, $outlet->credit_days);

        // Pay on delivery: no credit days are kept.
        $this->putJson("/api/outlets/{$id}", $this->franchise(['payment_terms' => 'on_delivery', 'credit_days' => 30]))->assertOk();
        $this->assertNull(Outlet::findOrFail($id)->credit_days);

        $this->putJson("/api/outlets/{$id}", $this->form(['franchise_discount' => 30, 'payment_terms' => 'credit', 'credit_days' => 14]))->assertOk();
        $outlet = Outlet::findOrFail($id);
        $this->assertSame('company_owned', $outlet->business_model);
        $this->assertNull($outlet->franchise_discount);
        $this->assertNull($outlet->payment_terms);
        $this->assertNull($outlet->credit_days);
    }

    public function test_stock_sent_to_a_franchise_outlet_is_charged_at_the_discounted_price(): void
    {
        $outletId = $this->postJson('/api/outlets', $this->franchise())->assertCreated()->json('data.id');
        $bread = InventoryItem::forceCreate(['name' => 'Bread', 'type' => 'finished_good', 'current_stock' => 50, 'sell_price' => 100, 'unit_price' => 60]);
        $bun = InventoryItem::forceCreate(['name' => 'Bun', 'type' => 'finished_good', 'current_stock' => 50, 'sell_price' => 0, 'unit_price' => 45]);

        $reference = $this->postJson('/api/stock/transfers', [
            'outlet_id' => $outletId,
            'items' => [
                ['inventory_item_id' => $bread->id, 'quantity' => 10],
                ['inventory_item_id' => $bun->id, 'quantity' => 4],
            ],
        ])->assertCreated()->json('transfer_reference');

        $line = StockTransfer::where('inventory_item_id', $bread->id)->firstOrFail();
        $this->assertSame('franchise', $line->business_model);
        $this->assertEquals(100, $line->sell_price);
        $this->assertEquals(30, $line->discount_percent);
        $this->assertEquals(70, $line->unit_price);
        $this->assertEquals(700, $line->line_total);
        // No selling price set: the item's unit price is used instead (45 less 30% = 31.50).
        $this->assertEquals(126, StockTransfer::where('inventory_item_id', $bun->id)->value('line_total'));

        $this->getJson("/api/stock/transfers/reference/{$reference}")->assertOk()
            ->assertJsonPath('data.business_model', 'franchise')
            ->assertJsonPath('data.total_amount', 826)
            ->assertJsonPath('data.total_at_sell_price', 1180)
            ->assertJsonPath('data.payment_terms', 'credit')
            ->assertJsonPath('data.due_date', now()->addDays(14)->toDateString());

        $this->getJson("/api/outlets/{$outletId}/stock-report")->assertOk()
            ->assertJsonPath('data.supplied_value', 826);

        // A later change to the discount doesn't rewrite what was already supplied.
        $this->putJson("/api/outlets/{$outletId}", $this->franchise(['franchise_discount' => 20]))->assertOk();
        $this->assertEquals(700, StockTransfer::where('inventory_item_id', $bread->id)->value('line_total'));
    }

    public function test_stock_sent_to_a_company_owned_outlet_is_valued_at_the_selling_price(): void
    {
        $outletId = $this->postJson('/api/outlets', $this->form())->assertCreated()->json('data.id');
        $bread = InventoryItem::forceCreate(['name' => 'Bread', 'type' => 'finished_good', 'current_stock' => 50, 'sell_price' => 100, 'unit_price' => 60]);

        $reference = $this->postJson('/api/stock/transfers', [
            'outlet_id' => $outletId,
            'items' => [['inventory_item_id' => $bread->id, 'quantity' => 10]],
        ])->assertCreated()->json('transfer_reference');

        $line = StockTransfer::firstOrFail();
        $this->assertSame('company_owned', $line->business_model);
        $this->assertEquals(0, $line->discount_percent);
        $this->assertEquals(100, $line->unit_price);

        $this->getJson("/api/stock/transfers/reference/{$reference}")->assertOk()
            ->assertJsonPath('data.business_model', 'company_owned')
            ->assertJsonPath('data.payment_terms', null)
            ->assertJsonPath('data.due_date', null);
        $this->assertEquals(40, DB::table('inventory_items')->where('id', $bread->id)->value('current_stock'));
    }

    // Cashiers

    public function test_registering_a_cashier_creates_their_login_and_counter(): void
    {
        $outletId = $this->outletId();

        $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier())->assertCreated()
            ->assertJsonPath('data.counter_name', 'Counter 1')
            ->assertJsonPath('data.email', 'nadeesha@example.test')
            ->assertJsonPath('data.is_outlet_login', false);

        $cashier = OutletCashier::firstOrFail();
        $this->assertSame('dual_screen', $cashier->pos_device);
        $this->assertSame('15.6 inch', $cashier->pos_screen_size);
        $this->assertSame('usb', $cashier->printer_connection);
        $this->assertTrue($cashier->has_cash_drawer);
        $this->assertFalse($cashier->has_weighing_scale);

        // The login is an outlet login: it is not treated as an administrator.
        $user = User::where('email', 'nadeesha@example.test')->firstOrFail();
        $this->assertTrue(\App\Support\UserAccess::isOutletUser($user));
        $this->assertFalse(\App\Support\UserAccess::isAdmin($user));
        $this->assertTrue(Hash::check('Cashier#2026', $user->password));

        // A second cashier at the same outlet, at another counter.
        $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier([
            'name' => 'Ruwan', 'email' => 'ruwan@example.test', 'counter_name' => 'Counter 2', 'pos_device' => 'touch',
        ]))->assertCreated();
        $this->getJson("/api/outlets/{$outletId}/cashiers")->assertOk()->assertJsonCount(2, 'data.cashiers');
        $this->getJson('/api/outlets')->assertOk()->assertJsonPath('data.data.0.cashiers_count', 2);
    }

    public function test_cashier_details_are_checked(): void
    {
        $outletId = $this->outletId();

        $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier(['pos_device' => 'smart_fridge', 'printer_paper' => null, 'password' => 'weak']))
            ->assertStatus(422)
            ->assertJsonValidationErrors(['pos_device', 'printer_paper', 'password']);

        $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier(['printer_connection' => null]))
            ->assertStatus(422)
            ->assertJsonValidationErrors(['printer_connection']);

        $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier())->assertCreated();

        // Same login email, or the same counter at this outlet, is refused.
        $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier(['counter_name' => 'Counter 2']))
            ->assertStatus(422)->assertJsonValidationErrors(['email']);
        $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier(['email' => 'other@example.test']))
            ->assertStatus(422)->assertJsonValidationErrors(['counter_name']);

        // No printer: a stray connection value is not kept.
        $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier([
            'email' => 'tab@example.test', 'counter_name' => 'Counter 3', 'printer_paper' => 'none', 'printer_connection' => 'bluetooth',
        ]))->assertCreated();
        $this->assertNull(OutletCashier::where('counter_name', 'Counter 3')->value('printer_connection'));
    }

    public function test_editing_a_cashier_keeps_the_password_unless_a_new_one_is_given(): void
    {
        $outletId = $this->outletId();
        $id = $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier())->assertCreated()->json('data.id');
        $edit = $this->cashier(['password' => '', 'status' => 'active', 'pos_device' => 'mobile', 'printer_paper' => '58mm', 'printer_connection' => 'bluetooth']);

        $this->putJson("/api/outlets/{$outletId}/cashiers/{$id}", $edit)->assertOk()->assertJsonPath('data.pos_device', 'mobile');
        $user = User::where('email', 'nadeesha@example.test')->firstOrFail();
        $this->assertTrue(Hash::check('Cashier#2026', $user->password));

        $this->putJson("/api/outlets/{$outletId}/cashiers/{$id}", ['password' => 'New#Pass2026'] + $edit)->assertOk();
        $this->assertTrue(Hash::check('New#Pass2026', $user->fresh()->password));
    }

    public function test_a_switched_off_cashier_cannot_sign_in(): void
    {
        DB::table('system_settings')->insert(['key' => 'system_enabled', 'value' => '1']);
        $outletId = $this->outletId();
        $id = $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier())->assertCreated()->json('data.id');
        $login = ['email' => 'nadeesha@example.test', 'password' => 'Cashier#2026'];

        $this->postJson('/api/login', $login)->assertOk();

        $this->putJson("/api/outlets/{$outletId}/cashiers/{$id}", $this->cashier(['password' => '', 'status' => 'inactive']))->assertOk();
        $this->assertSame(0, DB::table('personal_access_tokens')->where('tokenable_id', User::where('email', $login['email'])->value('id'))->count());
        $this->postJson('/api/login', $login)->assertStatus(422)->assertJsonValidationErrors(['email']);
    }

    public function test_a_cashier_who_has_made_sales_is_switched_off_rather_than_removed(): void
    {
        $outletId = $this->outletId();
        $first = $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier())->assertCreated()->json('data.id');
        $second = $this->postJson("/api/outlets/{$outletId}/cashiers", $this->cashier(['email' => 'ruwan@example.test', 'counter_name' => 'Counter 2']))
            ->assertCreated()->json('data.id');
        DB::table('outlet_sales')->insert(['sale_date' => now()->toDateString(), 'sold_by' => OutletCashier::findOrFail($first)->user_id]);

        $this->deleteJson("/api/outlets/{$outletId}/cashiers/{$first}")->assertStatus(422);
        $this->assertTrue(OutletCashier::whereKey($first)->exists());

        $this->deleteJson("/api/outlets/{$outletId}/cashiers/{$second}")->assertOk();
        $this->assertFalse(OutletCashier::whereKey($second)->exists());
        $this->assertFalse(User::where('email', 'ruwan@example.test')->exists());
    }

    public function test_a_cashier_from_another_outlet_cannot_be_changed_through_this_one(): void
    {
        $outletId = $this->outletId();
        $otherId = $this->postJson('/api/outlets', $this->form(['code' => 'OUT002', 'outlet_user_email' => 'galle@example.test']))->assertCreated()->json('data.id');
        $id = $this->postJson("/api/outlets/{$otherId}/cashiers", $this->cashier())->assertCreated()->json('data.id');

        $this->deleteJson("/api/outlets/{$outletId}/cashiers/{$id}")->assertNotFound();
        $this->assertTrue(OutletCashier::whereKey($id)->exists());
    }
}
