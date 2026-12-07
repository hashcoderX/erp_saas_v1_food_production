<?php

namespace Tests\Feature;

use App\Models\Outlet;
use App\Models\OutletCashier;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsValuationSchema;
use Tests\TestCase;

/**
 * The outlet POS app: each outlet's POS link, signing in through it (only that outlet's staff), and the
 * dashboard figures, which only ever cover the signed-in outlet.
 */
class OutletPosAppTest extends TestCase
{
    use BuildsValuationSchema;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        // Sunday 6 December 2026, 14:30.
        Carbon::setTestNow(Carbon::parse('2026-12-06 14:30:00'));
        $this->buildValuationSchema();
        Schema::create('system_settings', function (Blueprint $t) {
            $t->id();
            $t->string('key')->unique();
            $t->text('value')->nullable();
            $t->timestamps();
        });
        DB::table('system_settings')->insert(['key' => 'system_enabled', 'value' => '1']);
        Schema::table('inventory_items', function (Blueprint $t) {
            $t->string('code')->nullable();
            $t->string('unit')->nullable();
            $t->decimal('minimum_stock', 15, 2)->default(0);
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
        Schema::table('outlet_sales', function (Blueprint $t) {
            $t->foreignId('outlet_id')->nullable();
            $t->string('sale_number')->nullable();
            $t->foreignId('sold_by')->nullable();
            $t->string('customer_name')->nullable();
            $t->foreignId('loyalty_customer_id')->nullable();
            $t->decimal('total_quantity', 15, 2)->default(0);
            $t->decimal('total_amount', 15, 2)->default(0);
            $t->decimal('paid_amount', 15, 2)->default(0);
            $t->string('payment_type', 20)->nullable();
        });
        Schema::create('outlet_sale_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_sale_id');
            $t->foreignId('inventory_item_id');
            $t->string('item_code')->nullable();
            $t->string('item_name')->nullable();
            $t->decimal('quantity', 15, 2);
            $t->decimal('line_total', 15, 2)->default(0);
            $t->timestamps();
        });
        Schema::create('stock_transfers', function (Blueprint $t) {
            $t->id();
            $t->foreignId('inventory_item_id');
            $t->foreignId('outlet_id');
            $t->decimal('quantity', 12, 2);
            $t->timestamps();
        });

        $this->admin = User::create(['name' => 'Admin', 'email' => 'admin@example.test', 'password' => Hash::make('Admin#2026'), 'role' => 'Super Admin']);
        Sanctum::actingAs($this->admin);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    /** Adds an outlet (with its own login) and one cashier through the API; returns [outlet, cashier]. */
    private function outletWithCashier(string $code, string $cashierEmail): array
    {
        $outletId = $this->postJson('/api/outlets', [
            'name' => "Outlet {$code}",
            'code' => $code,
            'status' => 'active',
            'outlet_user_name' => "Manager {$code}",
            'outlet_user_email' => strtolower($code) . '@example.test',
            'outlet_user_password' => 'Outlet#2026',
            'business_model' => 'company_owned',
        ])->assertCreated()->json('data.id');

        $cashierId = $this->postJson("/api/outlets/{$outletId}/cashiers", [
            'name' => "Cashier {$code}",
            'email' => $cashierEmail,
            'password' => 'Cashier#2026',
            'counter_name' => 'Counter 1',
            'pos_device' => 'touch',
            'printer_paper' => '80mm',
            'printer_connection' => 'usb',
        ])->assertCreated()->json('data.id');

        return [Outlet::findOrFail($outletId), OutletCashier::findOrFail($cashierId)];
    }

    private function sale(Outlet $outlet, array $values): int
    {
        return DB::table('outlet_sales')->insertGetId(array_merge([
            'outlet_id' => $outlet->id,
            'sale_date' => now()->format('Y-m-d H:i:s'),
            'payment_type' => 'cash',
            'balance_amount' => 0,
            'total_quantity' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ], $values));
    }

    public function test_each_outlet_gets_a_pos_link_and_a_new_one_retires_the_old(): void
    {
        [$outlet] = $this->outletWithCashier('KDY', 'kdy.cashier@example.test');
        $key = $outlet->pos_access_key;
        $this->assertSame(32, strlen((string) $key));

        $this->getJson("/api/outlet-pos/access/{$key}")->assertOk()->assertJsonPath('data.name', 'Outlet KDY');
        $this->getJson("/api/outlets/{$outlet->id}/cashiers")->assertOk()->assertJsonPath('data.outlet.pos_access_key', $key);

        $newKey = $this->postJson("/api/outlets/{$outlet->id}/pos-link")->assertOk()->json('data.pos_access_key');
        $this->assertNotSame($key, $newKey);
        $this->getJson("/api/outlet-pos/access/{$key}")->assertNotFound();
        $this->getJson("/api/outlet-pos/access/{$newKey}")->assertOk();
    }

    public function test_a_switched_off_outlet_has_no_working_pos_link(): void
    {
        [$outlet] = $this->outletWithCashier('KDY', 'kdy.cashier@example.test');
        $outlet->update(['status' => 'inactive']);

        $this->getJson("/api/outlet-pos/access/{$outlet->pos_access_key}")->assertNotFound();
        $this->postJson('/api/login', ['email' => 'kdy.cashier@example.test', 'password' => 'Cashier#2026', 'outlet_access_key' => $outlet->pos_access_key])
            ->assertStatus(422)->assertJsonValidationErrors(['email']);
    }

    public function test_only_the_outlets_own_staff_can_sign_in_through_its_link(): void
    {
        [$kandy] = $this->outletWithCashier('KDY', 'kdy.cashier@example.test');
        [$galle] = $this->outletWithCashier('GLE', 'gle.cashier@example.test');

        // The cashier and the outlet's own login can.
        $this->postJson('/api/login', ['email' => 'kdy.cashier@example.test', 'password' => 'Cashier#2026', 'outlet_access_key' => $kandy->pos_access_key])
            ->assertOk()->assertJsonPath('outlet.name', 'Outlet KDY');
        $this->postJson('/api/login', ['email' => 'kdy@example.test', 'password' => 'Outlet#2026', 'outlet_access_key' => $kandy->pos_access_key])
            ->assertOk();

        // Another outlet's cashier and the administrator can't.
        $this->postJson('/api/login', ['email' => 'gle.cashier@example.test', 'password' => 'Cashier#2026', 'outlet_access_key' => $kandy->pos_access_key])
            ->assertStatus(422)->assertJsonValidationErrors(['email']);
        $this->postJson('/api/login', ['email' => 'admin@example.test', 'password' => 'Admin#2026', 'outlet_access_key' => $kandy->pos_access_key])
            ->assertStatus(422);

        // A wrong password says nothing about the link.
        $this->postJson('/api/login', ['email' => 'kdy.cashier@example.test', 'password' => 'wrong', 'outlet_access_key' => 'nope'])
            ->assertStatus(422)->assertJsonPath('errors.email.0', 'The email or password is incorrect.');
        $this->assertSame(0, DB::table('personal_access_tokens')->where('name', 'Outlet POS')->where('tokenable_id', User::where('email', 'gle.cashier@example.test')->value('id'))->count());
    }

    public function test_outlet_staff_cannot_manage_outlets(): void
    {
        [$outlet, $cashier] = $this->outletWithCashier('KDY', 'kdy.cashier@example.test');
        Sanctum::actingAs(User::findOrFail($cashier->user_id));

        $this->getJson('/api/outlets')->assertForbidden();
        $this->postJson("/api/outlets/{$outlet->id}/pos-link")->assertForbidden();
        $this->postJson("/api/outlets/{$outlet->id}/cashiers", ['name' => 'Sneaky'])->assertForbidden();
        $this->getJson('/api/outlet-pos/session')->assertOk()
            ->assertJsonPath('data.outlet.name', 'Outlet KDY')
            ->assertJsonPath('data.counter.counter_name', 'Counter 1');
    }

    public function test_the_dashboard_shows_only_this_outlets_sales(): void
    {
        [$kandy, $cashier] = $this->outletWithCashier('KDY', 'kdy.cashier@example.test');
        [$galle] = $this->outletWithCashier('GLE', 'gle.cashier@example.test');
        $by = $cashier->user_id;

        $this->sale($kandy, ['sale_number' => 'BILL-1', 'sold_by' => $by, 'total_amount' => 1000, 'total_quantity' => 4, 'sale_date' => '2026-12-06 13:10:00']);
        $this->sale($kandy, ['sale_number' => 'BILL-2', 'sold_by' => $by, 'total_amount' => 500, 'payment_type' => 'card', 'sale_date' => '2026-12-06 14:00:00']);
        $credit = $this->sale($kandy, ['sale_number' => 'BILL-3', 'sold_by' => $by, 'total_amount' => 300, 'balance_amount' => 100, 'customer_name' => 'R. Perera', 'sale_date' => '2026-12-06 14:25:00']);
        $this->sale($kandy, ['sale_number' => 'BILL-X', 'sold_by' => $by, 'total_amount' => 999, 'status' => 'cancelled']);
        $this->sale($galle, ['sale_number' => 'GLE-1', 'total_amount' => 5000]);
        // Last Sunday: one bill before 14:30 counts for the comparison, one after doesn't.
        $this->sale($kandy, ['sale_number' => 'OLD-1', 'total_amount' => 600, 'sale_date' => '2026-11-29 11:00:00']);
        $this->sale($kandy, ['sale_number' => 'OLD-2', 'total_amount' => 900, 'sale_date' => '2026-11-29 18:00:00']);

        $item = DB::table('inventory_items')->insertGetId(['name' => 'Fish buns', 'type' => 'finished_good', 'unit' => 'pcs', 'minimum_stock' => 10]);
        DB::table('stock_transfers')->insert(['inventory_item_id' => $item, 'outlet_id' => $kandy->id, 'quantity' => 12]);
        DB::table('outlet_sale_items')->insert(['outlet_sale_id' => $credit, 'inventory_item_id' => $item, 'item_name' => 'Fish buns', 'quantity' => 5]);

        Sanctum::actingAs(User::findOrFail($by));
        $data = $this->getJson('/api/outlet-pos/dashboard')->assertOk()->json('data');

        $this->assertSame('Outlet KDY', $data['outlet']['name']);
        $this->assertEquals(1800, $data['kpis']['sales']['value']);
        $this->assertEquals(600, $data['kpis']['sales']['previous']);
        $this->assertSame(3, $data['kpis']['bills']['value']);
        $this->assertEquals(600, $data['kpis']['average_bill']['value']);
        $this->assertSame('vs last Sun', $data['period']['compare_label']);

        $hours = collect($data['buckets'])->keyBy('label');
        $this->assertEquals(1000, $hours['13']['value']);
        $this->assertEquals(800, $hours['14']['value']);

        $payments = collect($data['payments'])->pluck('amount', 'type');
        $this->assertEquals(1200, $payments['cash']);
        $this->assertEquals(500, $payments['card']);
        $this->assertEquals(100, $payments['credit']);

        $this->assertEquals(1800, $data['cashiers'][0]['sales']);
        $this->assertSame('selling', $data['counters'][0]['state']);
        $this->assertSame(['Fish buns'], array_column($data['low_stock']['items'], 'name'));
        $this->assertEquals(7, $data['low_stock']['items'][0]['available']);
        $this->assertSame(['BILL-3', 'BILL-2', 'BILL-1'], array_column($data['bills'], 'number'));
        $this->assertSame('R. Perera', $data['bills'][0]['customer']);

        // Bill search stays inside the outlet.
        $this->assertSame(['BILL-3'], array_column($this->getJson('/api/outlet-pos/bills?q=fish')->json('data'), 'number'));
        $this->assertSame([], $this->getJson('/api/outlet-pos/bills?q=GLE')->json('data'));
    }

    public function test_the_week_is_shown_day_by_day(): void
    {
        [$kandy, $cashier] = $this->outletWithCashier('KDY', 'kdy.cashier@example.test');
        $this->sale($kandy, ['sold_by' => $cashier->user_id, 'total_amount' => 250, 'sale_date' => '2026-12-01 10:00:00']);
        Sanctum::actingAs(User::findOrFail($cashier->user_id));

        $data = $this->getJson('/api/outlet-pos/dashboard?period=week')->assertOk()->json('data');
        $this->assertSame(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], array_column($data['buckets'], 'label'));
        $this->assertEquals(250, $data['buckets'][1]['value']);
        $this->assertEquals(250, $data['kpis']['sales']['value']);
    }

    public function test_the_dashboard_is_only_for_outlet_staff(): void
    {
        $this->getJson('/api/outlet-pos/dashboard')->assertForbidden();
        $this->getJson('/api/outlet-pos/session')->assertForbidden();
    }
}
