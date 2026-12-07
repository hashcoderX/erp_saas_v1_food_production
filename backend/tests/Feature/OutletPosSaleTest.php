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
 * Selling at the outlet counter: the item list, opening the drawer, and saving bills paid in cash, by card
 * or both, with the system's prices and discount limits.
 */
class OutletPosSaleTest extends TestCase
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
            $t->string('transfer_reference')->nullable();
            $t->string('business_model', 20)->nullable();
            $t->decimal('sell_price', 15, 2)->nullable();
            $t->decimal('discount_percent', 5, 2)->nullable();
            $t->decimal('unit_price', 15, 2)->nullable();
            $t->decimal('line_total', 15, 2)->nullable();
            $t->text('notes')->nullable();
            $t->foreignId('transferred_by')->nullable();
            $t->timestamp('transferred_at')->nullable();
            $t->timestamps();
        });

        Schema::table('inventory_items', function (Blueprint $t) {
            $t->string('category')->nullable();
            $t->decimal('sell_price', 15, 2)->nullable();
            $t->string('status')->default('active');
        });
        Schema::table('outlet_sales', function (Blueprint $t) {
            $t->decimal('discount_amount', 15, 2)->default(0);
            $t->decimal('loyalty_points_awarded', 15, 2)->default(0);
            $t->text('notes')->nullable();
        });
        Schema::table('outlet_sale_items', function (Blueprint $t) {
            $t->string('unit')->nullable();
            $t->string('issue_type')->nullable();
            $t->decimal('discount_amount', 15, 2)->default(0);
            $t->decimal('unit_price', 15, 2)->default(0);
        });
        Schema::create('outlet_cash_drawers', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id');
            $t->decimal('balance', 15, 2)->default(0);
            $t->foreignId('last_set_by')->nullable();
            $t->timestamp('last_set_at')->nullable();
            $t->string('note')->nullable();
            $t->timestamps();
        });
        Schema::create('outlet_cash_drawer_sessions', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id');
            $t->date('session_date');
            $t->decimal('opening_balance', 15, 2)->default(0);
            $t->timestamp('opened_at')->nullable();
            $t->foreignId('opened_by')->nullable();
            $t->string('opening_note')->nullable();
            $t->decimal('closing_balance', 15, 2)->nullable();
            $t->string('closing_note')->nullable();
            $t->timestamp('closed_at')->nullable();
            $t->foreignId('closed_by')->nullable();
            $t->string('status')->default('open');
            $t->timestamps();
        });
        Schema::create('outlet_loyalty_customers', function (Blueprint $t) {
            $t->id();
            $t->foreignId('outlet_id');
            $t->string('customer_code')->nullable();
            $t->string('name');
            $t->string('phone')->nullable();
            $t->string('status')->default('active');
            $t->decimal('points_balance', 15, 2)->default(0);
            $t->unsignedInteger('total_visits')->default(0);
            $t->decimal('total_spent', 15, 2)->default(0);
            $t->timestamps();
        });
        // The migration under test adds the counter payment columns.
        (require database_path('migrations/2026_12_07_090000_add_counter_payment_fields_to_outlet_sales.php'))->up();
        (require database_path('migrations/2026_12_07_150000_add_receiving_to_stock_transfers.php'))->up();
        (require database_path('migrations/2026_12_07_180000_create_outlet_table_orders.php'))->up();
        (require database_path('migrations/2026_12_07_200000_create_outlet_stock_returns.php'))->up();
        (require database_path('migrations/2026_12_07_210000_add_waste_to_outlet_stock_return_lines.php'))->up();
        (require database_path('migrations/2026_12_07_220000_create_outlet_expenses.php'))->up();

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

    /** An outlet with a cashier, and two items sent to it: rice (10 at Rs 1,450) and coffee (3 at Rs 650). */
    private function stockedOutlet(): array
    {
        [$outlet, $cashier] = $this->outletWithCashier('KDY', 'kdy.cashier@example.test');
        $rice = DB::table('inventory_items')->insertGetId(['name' => 'Chicken Fried Rice', 'code' => 'CH-1001', 'type' => 'finished_good', 'category' => 'Rice', 'sell_price' => 1450, 'unit_price' => 900]);
        $coffee = DB::table('inventory_items')->insertGetId(['name' => 'Iced Coffee', 'code' => 'IC-0005', 'type' => 'finished_good', 'category' => 'Beverages', 'sell_price' => 650]);
        $hidden = DB::table('inventory_items')->insertGetId(['name' => 'Old Item', 'type' => 'finished_good', 'sell_price' => 100, 'status' => 'inactive']);
        foreach ([[$rice, 10], [$coffee, 3], [$hidden, 5]] as [$item, $qty]) {
            DB::table('stock_transfers')->insert(['inventory_item_id' => $item, 'outlet_id' => $outlet->id, 'quantity' => $qty, 'created_at' => now(), 'updated_at' => now()]);
        }
        Sanctum::actingAs(User::findOrFail($cashier->user_id));

        return [$outlet, $cashier, $rice, $coffee];
    }

    private function openDrawer(float $float = 5000): void
    {
        $this->postJson('/api/outlet-pos/cash-drawer-open', ['opening_balance' => $float])->assertOk();
    }

    public function test_the_catalog_lists_what_the_outlet_can_sell(): void
    {
        [, , $rice] = $this->stockedOutlet();

        $res = $this->getJson('/api/outlet-pos/catalog')->assertOk();
        $this->assertCount(2, $res->json('data.items'));
        $this->assertSame(['Beverages', 'Rice'], $res->json('data.categories'));
        $first = collect($res->json('data.items'))->firstWhere('id', $rice);
        $this->assertEquals(1450, $first['price']);
        $this->assertEquals(10, $first['available']);
        $this->assertFalse($res->json('data.drawer.open'));
        $this->assertEquals(10, $res->json('data.rules.max_discount_percent'));
        $this->assertFalse($res->json('data.rules.can_approve_discounts'));
    }

    public function test_a_bill_split_between_cash_and_card(): void
    {
        [$outlet, , $rice, $coffee] = $this->stockedOutlet();
        $bill = ['items' => [['inventory_item_id' => $rice, 'quantity' => 2], ['inventory_item_id' => $coffee, 'quantity' => 1, 'discount_percent' => 10]], 'cash' => 3000, 'card' => 500, 'order_type' => 'dine_in'];

        $this->postJson('/api/outlet-pos/sell', $bill)->assertStatus(422)->assertJsonPath('message', 'Open the cash drawer before selling: count the float and enter it.');
        $this->openDrawer(5000);

        // 2 x 1450 + 1 x (650 - 65) = 3485. Card 500, cash part 2985 of the 3000 handed over: change 15.
        $res = $this->postJson('/api/outlet-pos/sell', $bill)->assertCreated();
        $res->assertJsonPath('data.total', 3485)->assertJsonPath('data.card', 500)->assertJsonPath('data.cash', 2985)
            ->assertJsonPath('data.change', 15)->assertJsonPath('data.credit', 0)->assertJsonPath('data.order_type', 'dine_in')
            ->assertJsonPath('data.counter', 'Counter 1')->assertJsonPath('data.items.1.discount', 65);

        $this->assertEquals(5000 + 2985, (float) DB::table('outlet_cash_drawers')->where('outlet_id', $outlet->id)->value('balance'));
        $sale = DB::table('outlet_sales')->first();
        $this->assertSame('cash', $sale->payment_type);
        $this->assertSame('exact_invoice', $sale->status);
        $this->assertEquals(3485, (float) $sale->paid_amount);

        // The dashboard shows the two parts separately.
        $payments = collect($this->getJson('/api/outlet-pos/dashboard')->assertOk()->json('data.payments'))->pluck('amount', 'type');
        $this->assertEquals(2985, $payments['cash']);
        $this->assertEquals(500, $payments['card']);
    }

    public function test_prices_discount_limits_stock_and_credit_are_checked(): void
    {
        [$outlet, , $rice, $coffee] = $this->stockedOutlet();
        $this->openDrawer();

        // A price sent from the screen is ignored.
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1, 'unit_price' => 1]], 'cash' => 1450])
            ->assertCreated()->assertJsonPath('data.total', 1450);

        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1, 'discount_percent' => 25]], 'cash' => 2000])
            ->assertStatus(422)->assertJsonPath('message', 'The discount on Chicken Fried Rice is more than 10%. Ask a manager to give a bigger discount.');
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'bill_discount' => 500, 'cash' => 2000])
            ->assertStatus(422);
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $coffee, 'quantity' => 2], ['inventory_item_id' => $coffee, 'quantity' => 2]], 'cash' => 5000])
            ->assertStatus(422)->assertJsonPath('message', 'Only 3 of Iced Coffee left at this outlet.');
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'card' => 2000])
            ->assertStatus(422)->assertJsonPath('message', 'The card amount is more than the bill.');
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1000])
            ->assertStatus(422);

        // Unpaid balance goes on a loyalty customer's credit.
        $customer = DB::table('outlet_loyalty_customers')->insertGetId(['outlet_id' => $outlet->id, 'name' => 'Kamal', 'status' => 'active']);
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1000, 'loyalty_customer_id' => $customer])
            ->assertCreated()->assertJsonPath('data.credit', 450)->assertJsonPath('data.customer', 'Kamal');
        $this->assertEquals(1450, (float) DB::table('outlet_loyalty_customers')->where('id', $customer)->value('total_spent'));
        $this->assertSame(2, DB::table('outlet_sales')->count());
    }

    public function test_the_same_bill_sent_twice_is_saved_once(): void
    {
        [, , $rice] = $this->stockedOutlet();
        $this->openDrawer();
        $bill = ['client_ref' => 'c1-abc123', 'items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1450];

        $first = $this->postJson('/api/outlet-pos/sell', $bill)->assertCreated()->json('data.number');
        $this->postJson('/api/outlet-pos/sell', $bill)->assertOk()->assertJsonPath('data.number', $first);
        $this->assertSame(1, DB::table('outlet_sales')->count());
    }

    /** Sends stock from the factory to the outlet as the admin; returns the transfer reference. */
    private function sendStock(Outlet $outlet, array $items): string
    {
        Sanctum::actingAs($this->admin);
        $ref = $this->postJson('/api/stock/transfers', ['outlet_id' => $outlet->id, 'notes' => 'Morning load', 'items' => $items])
            ->assertCreated()->json('transfer_reference');

        return (string) $ref;
    }

    private function asCashier(OutletCashier $cashier): void
    {
        Sanctum::actingAs(User::findOrFail($cashier->user_id));
    }

    private function availableAtOutlet(int $item): float
    {
        return (float) collect($this->getJson('/api/outlet-pos/catalog')->json('data.items'))->firstWhere('id', $item)['available'];
    }

    public function test_stock_sent_to_the_outlet_counts_only_once_it_is_received(): void
    {
        [$outlet, $cashier, $rice, $coffee] = $this->stockedOutlet();
        DB::table('inventory_items')->whereIn('id', [$rice, $coffee])->update(['current_stock' => 50]);

        $ref = $this->sendStock($outlet, [['inventory_item_id' => $rice, 'quantity' => 5], ['inventory_item_id' => $coffee, 'quantity' => 2]]);
        $this->assertEquals(45, (float) DB::table('inventory_items')->where('id', $rice)->value('current_stock'));

        $this->asCashier($cashier);
        $this->assertEquals(10, $this->availableAtOutlet($rice)); // still on the way
        $this->getJson('/api/outlet-pos/dashboard')->assertOk()->assertJsonPath('data.incoming_transfers', 1);
        $pending = $this->getJson('/api/outlet-pos/transfers')->assertOk()->json('data.pending');
        $this->assertCount(1, $pending);
        $this->assertSame($ref, $pending[0]['reference']);
        $this->assertSame('Morning load', $pending[0]['notes']);
        $riceLine = collect($pending[0]['lines'])->firstWhere('item', 'Chicken Fried Rice');

        // One rice missing: a note is needed.
        $short = ['lines' => [['id' => $riceLine['id'], 'received_quantity' => 4]]];
        $this->postJson("/api/outlet-pos/transfers/{$ref}/accept", $short)->assertStatus(422);
        $this->postJson("/api/outlet-pos/transfers/{$ref}/accept", ['lines' => [['id' => $riceLine['id'], 'received_quantity' => 6]]])->assertStatus(422);
        $this->postJson("/api/outlet-pos/transfers/{$ref}/accept", $short + ['note' => 'One box crushed'])->assertOk();

        $this->assertEquals(14, $this->availableAtOutlet($rice));
        $this->assertEquals(5, $this->availableAtOutlet($coffee));
        $this->postJson("/api/outlet-pos/transfers/{$ref}/accept")->assertStatus(409);
        $recent = $this->getJson('/api/outlet-pos/transfers')->json('data');
        $this->assertCount(0, $recent['pending']);
        $this->assertSame('One box crushed', $recent['recent'][0]['receive_note']);
        $this->assertEquals(6, $recent['recent'][0]['total_received']);
    }

    public function test_stock_sent_back_returns_to_the_factory(): void
    {
        [$outlet, $cashier, $rice] = $this->stockedOutlet();
        DB::table('inventory_items')->where('id', $rice)->update(['current_stock' => 50]);
        $ref = $this->sendStock($outlet, [['inventory_item_id' => $rice, 'quantity' => 8]]);

        $this->asCashier($cashier);
        $this->postJson("/api/outlet-pos/transfers/{$ref}/send-back")->assertStatus(422);
        $this->postJson("/api/outlet-pos/transfers/{$ref}/send-back", ['note' => 'Wrong outlet'])->assertOk();

        $this->assertEquals(50, (float) DB::table('inventory_items')->where('id', $rice)->value('current_stock'));
        $this->assertEquals(10, $this->availableAtOutlet($rice));
        $this->postJson("/api/outlet-pos/transfers/{$ref}/accept")->assertStatus(409);
    }

    public function test_another_outlet_cannot_receive_the_transfer(): void
    {
        [$outlet, , $rice] = $this->stockedOutlet();
        DB::table('inventory_items')->where('id', $rice)->update(['current_stock' => 50]);
        $ref = $this->sendStock($outlet, [['inventory_item_id' => $rice, 'quantity' => 3]]);

        Sanctum::actingAs($this->admin);
        [, $other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        $this->asCashier($other);
        $this->assertCount(0, $this->getJson('/api/outlet-pos/transfers')->json('data.pending'));
        $this->postJson("/api/outlet-pos/transfers/{$ref}/accept")->assertStatus(409);
    }

    public function test_a_table_orders_in_rounds_and_pays_at_the_end(): void
    {
        [$outlet, , $rice, $coffee] = $this->stockedOutlet();
        $this->openDrawer(5000);

        $tab = $this->postJson('/api/outlet-pos/tables', ['table' => '5', 'guests' => 3])->assertCreated()->json('data.id');
        $this->postJson('/api/outlet-pos/tables', ['table' => '5'])->assertStatus(422)
            ->assertJsonPath('message', 'Table 5 already has an open bill. Add to that bill instead.');

        // First round, and the same round sent twice (double tap) is added once.
        $round1 = ['round_ref' => 'r1-abc', 'items' => [['inventory_item_id' => $rice, 'quantity' => 2], ['inventory_item_id' => $coffee, 'quantity' => 1]]];
        $this->postJson("/api/outlet-pos/tables/{$tab}/items", $round1)->assertOk()->assertJsonPath('round', 1);
        $this->postJson("/api/outlet-pos/tables/{$tab}/items", $round1)->assertOk()->assertJsonPath('round', 1)->assertJsonPath('data.total', 3550);

        // Served items are out of stock for everyone straight away.
        $this->assertEquals(8, $this->availableAtOutlet($rice));
        $this->assertEquals(2, $this->availableAtOutlet($coffee));
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $coffee, 'quantity' => 3]], 'cash' => 5000])
            ->assertStatus(422)->assertJsonPath('message', 'Only 2 of Iced Coffee left at this outlet.');

        // An hour later: another coffee; one rice is sent back by the guest (removed, with a reason).
        Carbon::setTestNow(Carbon::parse('2026-12-06 15:30:00'));
        $res = $this->postJson("/api/outlet-pos/tables/{$tab}/items", ['round_ref' => 'r2-abc', 'items' => [['inventory_item_id' => $coffee, 'quantity' => 1]]])
            ->assertOk()->assertJsonPath('round', 2);
        $riceLine = collect($res->json('data.lines'))->firstWhere('item_id', $rice)['id'];
        $this->postJson("/api/outlet-pos/tables/{$tab}/lines/{$riceLine}/void", [])->assertStatus(422)
            ->assertJsonPath('message', 'Say why the item is being removed.');
        $this->postJson("/api/outlet-pos/tables/{$tab}/lines/{$riceLine}/void", ['reason' => 'Ordered by mistake'])->assertOk()
            ->assertJsonPath('data.total', 1300)->assertJsonPath('data.lines.0.voided', true);

        $list = $this->getJson('/api/outlet-pos/tables')->assertOk()->json('data');
        $this->assertCount(1, $list);
        $this->assertSame('5', $list[0]['table']);
        $this->assertSame(2, $list[0]['rounds']);
        $this->assertSame('Cashier KDY', $list[0]['lines'][1]['added_by']);
        $this->assertTrue($this->postJson("/api/outlet-pos/tables/{$tab}/cancel")->assertStatus(422)->json('message') !== null);

        // End of the meal: the two coffees on one bill, paid by card.
        $this->postJson("/api/outlet-pos/tables/{$tab}/settle", ['card' => 1300, 'client_ref' => 'tab-1'])->assertCreated()
            ->assertJsonPath('data.total', 1300)->assertJsonPath('data.order_type', 'dine_in')->assertJsonPath('data.table', '5')
            ->assertJsonPath('data.items.0.name', 'Iced Coffee')->assertJsonPath('data.items.0.quantity', 2);
        // A retry gives back the same bill.
        $this->postJson("/api/outlet-pos/tables/{$tab}/settle", ['card' => 1300])->assertOk()->assertJsonPath('message', 'This table was already paid.');

        $this->assertSame(1, DB::table('outlet_sales')->count());
        $this->assertSame('Table 5', DB::table('outlet_sales')->value('notes'));
        $this->assertSame('billed', DB::table('outlet_table_orders')->value('status'));
        $this->assertCount(0, $this->getJson('/api/outlet-pos/tables')->json('data'));
        // Stock now comes off as sold; the removed rice is back on sale.
        $this->assertEquals(10, $this->availableAtOutlet($rice));
        $this->assertEquals(1, $this->availableAtOutlet($coffee));
        $this->assertEquals(5000, (float) DB::table('outlet_cash_drawers')->where('outlet_id', $outlet->id)->value('balance'));
        $this->postJson("/api/outlet-pos/tables/{$tab}/items", ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]]])->assertStatus(422);

        // Table 5 is free again.
        $this->postJson('/api/outlet-pos/tables', ['table' => '5'])->assertCreated();
    }

    public function test_table_bills_belong_to_their_outlet_and_empty_tables_can_be_closed(): void
    {
        [, , $rice] = $this->stockedOutlet();
        $tab = $this->postJson('/api/outlet-pos/tables', ['table' => 'Garden 2'])->assertCreated()->json('data.id');
        $this->postJson("/api/outlet-pos/tables/{$tab}/items", ['items' => [['inventory_item_id' => $rice, 'quantity' => 11]]])
            ->assertStatus(422)->assertJsonPath('message', 'Only 10 of Chicken Fried Rice left at this outlet.');

        // Another outlet's cashier can't see or touch it.
        Sanctum::actingAs($this->admin);
        [, $other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        $this->asCashier($other);
        $this->assertCount(0, $this->getJson('/api/outlet-pos/tables')->json('data'));
        $this->postJson("/api/outlet-pos/tables/{$tab}/items", ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]]])->assertStatus(422);
        $this->postJson("/api/outlet-pos/tables/{$tab}/cancel")->assertStatus(409);
        $this->postJson("/api/outlet-pos/tables/{$tab}/settle", ['cash' => 100])->assertStatus(409);

        // Back at Kandy: move it, then close it (nothing was ordered).
        $this->asCashier(\App\Models\OutletCashier::query()->where('name', 'Cashier KDY')->firstOrFail());
        $this->patchJson("/api/outlet-pos/tables/{$tab}", ['table' => 'Garden 3', 'guests' => 4])->assertOk()
            ->assertJsonPath('data.table', 'Garden 3')->assertJsonPath('data.guests', 4);
        $this->postJson("/api/outlet-pos/tables/{$tab}/cancel")->assertOk();
        $this->assertSame('cancelled', DB::table('outlet_table_orders')->value('status'));
    }

    public function test_the_stock_page_shows_price_and_what_is_available(): void
    {
        [$outlet, $cashier, $rice, $coffee] = $this->stockedOutlet();
        DB::table('inventory_items')->where('id', $coffee)->update(['minimum_stock' => 2]);
        DB::table('inventory_items')->where('id', $rice)->update(['current_stock' => 50]);
        $this->openDrawer();
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 2]], 'cash' => 2900])->assertCreated();
        $tab = $this->postJson('/api/outlet-pos/tables', ['table' => '1'])->json('data.id');
        $this->postJson("/api/outlet-pos/tables/{$tab}/items", ['items' => [['inventory_item_id' => $coffee, 'quantity' => 1]]])->assertOk();
        $this->sendStock($outlet, [['inventory_item_id' => $rice, 'quantity' => 5]]);
        $this->asCashier($cashier);

        $res = $this->getJson('/api/outlet-pos/stock')->assertOk();
        $items = collect($res->json('data.items'))->keyBy('id');
        $this->assertCount(2, $items);

        $r = $items[$rice];
        $this->assertEquals([1450, 8, 10, 2, 0, 5, 11600, 'ok'], [$r['price'], $r['available'], $r['received'], $r['sold'], $r['on_tables'], $r['incoming'], $r['value'], $r['state']]);
        $c = $items[$coffee];
        $this->assertEquals([650, 2, 1, 2, 'low'], [$c['price'], $c['available'], $c['on_tables'], $c['minimum'], $c['state']]);

        $res->assertJsonPath('data.summary.items', 2)->assertJsonPath('data.summary.low', 1)->assertJsonPath('data.summary.out', 0)
            ->assertJsonPath('data.summary.value', 12900)->assertJsonPath('data.summary.incoming', 1);
    }

    public function test_the_cash_drawer_shows_the_balance_and_the_days_history(): void
    {
        [, , $rice, $coffee] = $this->stockedOutlet();
        $this->getJson('/api/outlet-pos/drawer')->assertOk()->assertJsonPath('data.day.status', 'not_opened')->assertJsonCount(0, 'data.movements');

        $this->openDrawer(5000);
        Carbon::setTestNow(Carbon::parse('2026-12-06 15:00:00'));
        // Cash 2000 handed over for a 1450 bill: 1450 goes in the drawer.
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 2000])->assertCreated();
        Carbon::setTestNow(Carbon::parse('2026-12-06 15:10:00'));
        // Split: 1450 + 650 = 2100, card 1000, cash 1100.
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1], ['inventory_item_id' => $coffee, 'quantity' => 1]], 'cash' => 1100, 'card' => 1000])->assertCreated();
        Carbon::setTestNow(Carbon::parse('2026-12-06 15:20:00'));
        // Card only: nothing goes in the drawer.
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $coffee, 'quantity' => 1]], 'card' => 650])->assertCreated();

        $res = $this->getJson('/api/outlet-pos/drawer')->assertOk();
        $res->assertJsonPath('data.drawer.balance', 7550)->assertJsonPath('data.drawer.today.open', true)
            ->assertJsonPath('data.day.opening', 5000)->assertJsonPath('data.day.cash_sales', 2550)->assertJsonPath('data.day.cash_bills', 2)
            ->assertJsonPath('data.day.card_sales', 1650)->assertJsonPath('data.day.bills', 3)->assertJsonPath('data.day.expected', 7550)
            ->assertJsonPath('data.day.counted', null);
        $moves = $res->json('data.movements');
        $this->assertSame(['opening', 'sale', 'sale'], array_column($moves, 'type'));
        $this->assertEquals([5000, 6450, 7550], array_column($moves, 'balance'));
        $this->assertSame('Received Rs 2,000.00, change Rs 550.00', $moves[1]['note']);
        $this->assertSame('Cash part of a split bill', $moves[2]['note']);
        $this->assertSame('Cashier KDY', $moves[1]['by']);

        // Closing count is 50 short.
        Carbon::setTestNow(Carbon::parse('2026-12-06 21:00:00'));
        $this->postJson('/api/outlet-pos/cash-drawer-close', ['closing_balance' => 7500, 'closing_note' => 'Counted twice'])->assertOk();
        $res = $this->getJson('/api/outlet-pos/drawer?date=2026-12-06')->assertOk();
        $res->assertJsonPath('data.day.status', 'closed')->assertJsonPath('data.day.counted', 7500)->assertJsonPath('data.day.difference', -50)
            ->assertJsonPath('data.movements.3.type', 'count')->assertJsonPath('data.movements.3.out', 50)
            ->assertJsonPath('data.movements.3.label', 'Counted at closing · short')
            ->assertJsonPath('data.days.0.date', '2026-12-06')->assertJsonPath('data.days.0.difference', -50);

        $this->getJson('/api/outlet-pos/drawer?date=2026-12-30')->assertStatus(422);
        $this->getJson('/api/outlet-pos/drawer?date=2026-12-01')->assertOk()->assertJsonPath('data.day.status', 'not_opened');
    }

    public function test_receiving_shows_the_franchise_invoice_after_its_discount(): void
    {
        [$kandy, $kandyCashier, $rice, $coffee] = $this->stockedOutlet();
        DB::table('inventory_items')->whereIn('id', [$rice, $coffee])->update(['current_stock' => 50]);

        // A franchise outlet: 10% off the selling price, 30 days' credit.
        Sanctum::actingAs($this->admin);
        $galleId = $this->postJson('/api/outlets', [
            'name' => 'Galle Franchise', 'code' => 'GLF', 'status' => 'active',
            'outlet_user_name' => 'Manager GLF', 'outlet_user_email' => 'glf@example.test', 'outlet_user_password' => 'Outlet#2026',
            'business_model' => 'franchise', 'franchise_discount' => 10, 'payment_terms' => 'credit', 'credit_days' => 30,
        ])->assertCreated()->json('data.id');
        $galleCashier = \App\Models\OutletCashier::findOrFail($this->postJson("/api/outlets/{$galleId}/cashiers", [
            'name' => 'Cashier GLF', 'email' => 'glf.cashier@example.test', 'password' => 'Cashier#2026',
            'counter_name' => 'Counter 1', 'pos_device' => 'touch', 'printer_paper' => '80mm', 'printer_connection' => 'usb',
        ])->assertCreated()->json('data.id'));
        $galle = Outlet::findOrFail($galleId);

        // 4 rice at 1450 and 2 coffee at 650 = 7100 at selling price; less 10% = 6390.
        $ref = $this->sendStock($galle, [['inventory_item_id' => $rice, 'quantity' => 4], ['inventory_item_id' => $coffee, 'quantity' => 2]]);
        $this->asCashier($galleCashier);
        $t = $this->getJson('/api/outlet-pos/transfers')->assertOk()->json('data.pending.0');
        $this->assertSame('franchise', $t['business_model']);
        $this->assertEquals([10, 7100, 710, 6390, 6390], [$t['discount_percent'], $t['value_at_sell_price'], $t['discount_amount'], $t['invoice_total'], $t['invoice_for_received']]);
        $this->assertSame('credit', $t['payment_terms']);
        $this->assertSame('2027-01-05', $t['due_date']);
        $riceLine = collect($t['lines'])->firstWhere('item', 'Chicken Fried Rice');
        $this->assertEquals([1450, 1305], [$riceLine['sell_price'], $riceLine['unit_price']]);

        // One rice short: the outlet pays for what arrived.
        $this->postJson("/api/outlet-pos/transfers/{$ref}/accept", ['lines' => [['id' => $riceLine['id'], 'received_quantity' => 3]], 'note' => 'One box crushed'])
            ->assertOk()->assertJsonPath('data.invoice_total', 6390)->assertJsonPath('data.invoice_for_received', 5085);

        // A company-owned outlet gets no invoice, only the value at selling price.
        $this->sendStock($kandy, [['inventory_item_id' => $coffee, 'quantity' => 1]]);
        $this->asCashier($kandyCashier);
        $k = $this->getJson('/api/outlet-pos/transfers')->assertOk()->json('data.pending.0');
        $this->assertSame('company_owned', $k['business_model']);
        $this->assertEquals([0, 650, null, null], [$k['discount_percent'], $k['value_at_sell_price'], $k['invoice_total'], $k['payment_terms']]);
    }

    public function test_the_bills_page_filters_and_totals_the_bills(): void
    {
        [$outlet, $cashier, $rice, $coffee] = $this->stockedOutlet();
        $this->openDrawer();
        $customer = DB::table('outlet_loyalty_customers')->insertGetId(['outlet_id' => $outlet->id, 'name' => 'Kamal Perera', 'status' => 'active']);
        $sell = fn (array $bill) => $this->postJson('/api/outlet-pos/sell', $bill)->assertCreated()->json('data.id');

        $cash = $sell(['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 2000, 'order_type' => 'takeaway']);           // 1450 cash
        $card = $sell(['items' => [['inventory_item_id' => $coffee, 'quantity' => 1]], 'card' => 650, 'order_type' => 'dine_in']);          // 650 card
        $split = $sell(['items' => [['inventory_item_id' => $rice, 'quantity' => 2]], 'cash' => 900, 'card' => 2000, 'order_type' => 'delivery']); // 2900 split
        $credit = $sell(['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1000, 'loyalty_customer_id' => $customer]); // 1450, 450 on credit
        // Yesterday's bill is not in today's list.
        DB::table('outlet_sales')->where('id', $cash)->update(['sale_date' => '2026-12-05 10:00:00']);

        $all = $this->getJson('/api/outlet-pos/bills/list')->assertOk();
        $all->assertJsonPath('summary.bills', 3)->assertJsonPath('summary.total', 5000)->assertJsonPath('summary.card', 2650)
            ->assertJsonPath('summary.cash', 1900)->assertJsonPath('summary.credit', 450)->assertJsonPath('meta.total', 3);
        $this->assertEqualsCanonicalizing(['card', 'split', 'credit'], array_column($all->json('data'), 'payment'));
        $this->assertSame('Cashier KDY', $all->json('data.0.cashier'));
        $this->assertContains('Cashier KDY', array_column($all->json('cashiers'), 'name'));

        $ids = fn (string $query) => array_column($this->getJson('/api/outlet-pos/bills/list?' . $query)->assertOk()->json('data'), 'id');
        $this->assertSame([$cash], $ids('from=2026-12-05&to=2026-12-05'));
        $this->assertSame([$cash], $ids('from=2026-12-05&to=2026-12-06&payment=cash'));
        $this->assertSame([$card], $ids('payment=card'));
        $this->assertSame([$split], $ids('payment=split'));
        $this->assertSame([$credit], $ids('payment=credit'));
        $this->assertSame([$split], $ids('order_type=delivery'));
        $this->assertSame([$credit], $ids('q=Kamal'));
        $this->assertSame([$card], $ids('q=Iced'));
        $this->assertSame([$split], $ids('min=2000'));
        $this->assertSame([$card, $credit], $ids('max=1500&sort=lowest'));
        $this->assertSame([], $ids('cashier=999999'));
        $this->getJson('/api/outlet-pos/bills/list?from=2026-12-06&to=2026-12-01')->assertStatus(422);

        // One bill in full, for the details and a reprint.
        $this->getJson("/api/outlet-pos/bills/{$split}")->assertOk()->assertJsonPath('data.total', 2900)
            ->assertJsonPath('data.payment', 'split')->assertJsonPath('data.cash', 900)->assertJsonPath('data.card', 2000)
            ->assertJsonPath('data.items.0.quantity', 2);

        // Another outlet can't see these bills.
        Sanctum::actingAs($this->admin);
        [, $other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        $this->asCashier($other);
        $this->getJson("/api/outlet-pos/bills/{$split}")->assertNotFound();
        $this->getJson('/api/outlet-pos/bills/list')->assertOk()->assertJsonPath('summary.bills', 0);
    }

    public function test_the_customers_page_lists_filters_and_registers_customers(): void
    {
        Schema::table('outlet_loyalty_customers', function (Blueprint $t) {
            $t->string('email')->nullable();
            $t->date('birthday')->nullable();
            $t->string('notes')->nullable();
            $t->foreignId('created_by')->nullable();
        });
        [$outlet, , $rice, $coffee] = $this->stockedOutlet();
        $this->openDrawer();

        // Register two; the phone must be new at this outlet.
        $kamal = $this->postJson('/api/outlet-pos/customers', ['name' => 'Kamal Perera', 'phone' => '0771234567', 'birthday' => '1990-12-20'])
            ->assertCreated()->assertJsonPath('data.code', 'LC-KDY-0001')->assertJsonPath('data.birthday_this_month', true)->json('data.id');
        $nimali = $this->postJson('/api/outlet-pos/customers', ['name' => 'Nimali Silva', 'phone' => '0719876543', 'email' => 'nimali@example.test'])
            ->assertCreated()->assertJsonPath('data.code', 'LC-KDY-0002')->json('data.id');
        $this->postJson('/api/outlet-pos/customers', ['name' => 'Someone', 'phone' => '0771234567'])->assertStatus(422)
            ->assertJsonPath('message', 'A customer with this phone number is already registered here.');
        $this->postJson('/api/outlet-pos/customers', ['name' => 'Someone', 'phone' => '12'])->assertStatus(422)
            ->assertJsonPath('message', 'Enter a phone number with at least 7 digits.');

        // Kamal buys twice, once leaving 450 on credit; Nimali never buys.
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1000, 'loyalty_customer_id' => $kamal])->assertCreated();
        Carbon::setTestNow(Carbon::parse('2026-12-06 18:00:00'));
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $coffee, 'quantity' => 1]], 'card' => 650, 'loyalty_customer_id' => $kamal])->assertCreated();

        $res = $this->getJson('/api/outlet-pos/customers')->assertOk();
        $res->assertJsonPath('meta.total', 2)->assertJsonPath('data.0.id', $kamal)
            ->assertJsonPath('data.0.visits', 2)->assertJsonPath('data.0.spent', 2100)->assertJsonPath('data.0.owes', 450)
            ->assertJsonPath('data.0.average', 1050)->assertJsonPath('data.1.last_visit', null)
            ->assertJsonPath('summary.customers', 2)->assertJsonPath('summary.owes', 450)->assertJsonPath('summary.owing_customers', 1)
            ->assertJsonPath('summary.birthdays', 1)->assertJsonPath('summary.never', 1)->assertJsonPath('summary.new', 2);
        $this->assertGreaterThan(0, $res->json('data.0.points'));

        $ids = fn (string $query) => array_column($this->getJson('/api/outlet-pos/customers?' . $query)->assertOk()->json('data'), 'id');
        $this->assertSame([$kamal], $ids('show=owes'));
        $this->assertSame([$kamal], $ids('show=birthday'));
        $this->assertSame([$nimali], $ids('show=never'));
        $this->assertSame([$nimali], $ids('q=nimali@'));
        $this->assertSame([$kamal], $ids('q=0771'));
        $this->assertSame([$kamal, $nimali], $ids('sort=name'));

        // Lapsed: no visit for over 30 days.
        Carbon::setTestNow(Carbon::parse('2027-01-20 10:00:00'));
        $this->assertSame([$kamal], $ids('show=lapsed'));

        // Details with bills; edit and switch off.
        $this->getJson("/api/outlet-pos/customers/{$kamal}")->assertOk()->assertJsonCount(2, 'data.bills')->assertJsonPath('data.bills.0.amount', 650);
        $this->patchJson("/api/outlet-pos/customers/{$nimali}", ['phone' => '0771234567'])->assertStatus(422);
        $this->patchJson("/api/outlet-pos/customers/{$nimali}", ['name' => 'Nimali Fernando', 'status' => 'inactive'])->assertOk()
            ->assertJsonPath('data.name', 'Nimali Fernando')->assertJsonPath('data.status', 'inactive');
        $this->assertSame([$nimali], $ids('status=inactive'));

        // Another outlet can't see them.
        Sanctum::actingAs($this->admin);
        [, $other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        $this->asCashier($other);
        $this->getJson('/api/outlet-pos/customers')->assertOk()->assertJsonPath('meta.total', 0);
        $this->getJson("/api/outlet-pos/customers/{$kamal}")->assertNotFound();
        $this->patchJson("/api/outlet-pos/customers/{$kamal}", ['name' => 'X'])->assertNotFound();
    }

    public function test_leftovers_go_back_to_the_factory_and_are_counted_in(): void
    {
        [$outlet, $cashier, $rice, $coffee] = $this->stockedOutlet();
        DB::table('inventory_items')->whereIn('id', [$rice, $coffee])->update(['current_stock' => 20, 'unit_price' => 300]);
        $this->openDrawer();
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 4]], 'cash' => 5800])->assertCreated();

        $page = $this->getJson('/api/outlet-pos/returns')->assertOk();
        $this->assertEquals(6, collect($page->json('data.items'))->firstWhere('id', $rice)['available']);

        // Can't send back more than is left, or with no reason.
        $this->postJson('/api/outlet-pos/returns', ['reason' => 'leftover', 'items' => [['inventory_item_id' => $rice, 'quantity' => 7]]])->assertStatus(422);
        $this->postJson('/api/outlet-pos/returns', ['reason' => 'other', 'items' => [['inventory_item_id' => $rice, 'quantity' => 1]]])->assertStatus(422);
        $this->postJson('/api/outlet-pos/returns', ['reason' => 'leftover', 'items' => []])->assertStatus(422);

        $sent = $this->postJson('/api/outlet-pos/returns', ['reason' => 'leftover', 'note' => 'Closing', 'items' => [
            ['inventory_item_id' => $rice, 'quantity' => 6], ['inventory_item_id' => $coffee, 'quantity' => 3],
        ]])->assertCreated()->json('data');
        $this->assertSame('pending', $sent['status']);
        $this->assertEquals(9, $sent['total_quantity']);
        $this->assertEquals(6 * 1450 + 3 * 650, $sent['value_at_sell_price']);

        // Gone from the outlet straight away: can't be sold or sent twice.
        $this->assertCount(0, $this->getJson('/api/outlet-pos/returns')->json('data.items'));
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1450])->assertStatus(422);
        $this->postJson('/api/outlet-pos/returns', ['reason' => 'leftover', 'items' => [['inventory_item_id' => $coffee, 'quantity' => 1]]])->assertStatus(422);

        // Cancel puts it back; send again.
        $this->postJson("/api/outlet-pos/returns/{$sent['id']}/cancel")->assertOk();
        $this->assertEquals(6, $this->availableAtOutlet($rice));
        $this->postJson("/api/outlet-pos/returns/{$sent['id']}/cancel")->assertStatus(422);
        $again = $this->postJson('/api/outlet-pos/returns', ['reason' => 'leftover', 'items' => [
            ['inventory_item_id' => $rice, 'quantity' => 6], ['inventory_item_id' => $coffee, 'quantity' => 3],
        ]])->assertCreated()->json('data');
        $lines = collect($again['lines'])->keyBy('inventory_item_id');

        // The factory counts it in: one rice short (needs a note), one coffee spoiled (not restocked).
        Sanctum::actingAs($this->admin);
        $list = $this->getJson('/api/stock/outlet-returns')->assertOk();
        $list->assertJsonPath('counts.pending', 1)->assertJsonPath('counts.cancelled', 1);
        $count = ['lines' => [
            ['id' => $lines[$rice]['id'], 'restock_quantity' => 5, 'waste_quantity' => 0],
            ['id' => $lines[$coffee]['id'], 'restock_quantity' => 1, 'waste_quantity' => 2, 'waste_reason' => 'expired'],
        ]];
        $this->postJson("/api/stock/outlet-returns/{$again['id']}/receive", $count)->assertStatus(422);
        $bad = $count;
        $bad['lines'][1]['restock_quantity'] = 2; // 2 + 2 waste > 3 sent
        $this->postJson("/api/stock/outlet-returns/{$again['id']}/receive", $bad + ['note' => 'x'])->assertStatus(422);
        $noReason = $count;
        unset($noReason['lines'][1]['waste_reason']);
        $this->postJson("/api/stock/outlet-returns/{$again['id']}/receive", $noReason + ['note' => 'x'])->assertStatus(422);
        $this->assertEquals(20, (float) DB::table('inventory_items')->where('id', $rice)->value('current_stock')); // nothing saved yet
        $done = $this->postJson("/api/stock/outlet-returns/{$again['id']}/receive", $count + ['note' => 'One rice missing'])->assertOk()->json('data');
        $this->assertSame('received', $done['status']);
        $this->assertEquals([5 + 3, 6, 2, 600], [$done['received_total'], $done['restocked_total'], $done['wasted_total'], $done['waste_cost']]);
        $this->assertSame('expired', collect($done['lines'])->firstWhere('inventory_item_id', $coffee)['waste_reason']);
        $this->assertEquals(25, (float) DB::table('inventory_items')->where('id', $rice)->value('current_stock'));
        $this->assertEquals(21, (float) DB::table('inventory_items')->where('id', $coffee)->value('current_stock'));
        $this->postJson("/api/stock/outlet-returns/{$again['id']}/receive", $count + ['note' => 'x'])->assertStatus(422);
        $this->getJson('/api/stock/outlet-returns?status=all')->assertJsonPath('waste.quantity', 2)->assertJsonPath('waste.cost', 600)->assertJsonPath('waste.returns', 1);

        // The outlet can't take back a received return, and its stock stays down.
        $this->asCashier($cashier);
        $this->postJson("/api/outlet-pos/returns/{$again['id']}/cancel")->assertStatus(422);
        $this->assertCount(0, $this->getJson('/api/outlet-pos/returns')->json('data.items'));
        $this->assertSame('received', $this->getJson('/api/outlet-pos/returns')->json('data.returns.0.status'));
    }

    public function test_a_franchise_return_shows_its_credit_and_other_outlets_cannot_touch_it(): void
    {
        [$outlet, $cashier, $rice] = $this->stockedOutlet();
        $outlet->forceFill(['business_model' => 'franchise', 'franchise_discount' => 10])->save();
        $sent = $this->postJson('/api/outlet-pos/returns', ['reason' => 'expired', 'items' => [['inventory_item_id' => $rice, 'quantity' => 2]]])
            ->assertCreated()->json('data');
        $this->assertEquals(1305, $sent['lines'][0]['unit_price']);
        $this->assertEquals(2610, $sent['credit_value']);

        Sanctum::actingAs($this->admin);
        [, $other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        $this->asCashier($other);
        $this->postJson("/api/outlet-pos/returns/{$sent['id']}/cancel")->assertNotFound();
        $this->assertCount(0, $this->getJson('/api/outlet-pos/returns')->json('data.returns'));
    }

    public function test_outlet_expenses_such_as_rent_are_recorded_and_cash_ones_leave_the_drawer(): void
    {
        [, $cashier, $rice] = $this->stockedOutlet();
        $this->openDrawer(5000);
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1450])->assertCreated();
        $today = '2026-12-06';

        $this->getJson('/api/outlet-pos/expenses')->assertOk()->assertJsonPath('rent.recorded', false)->assertJsonPath('today.cash_in_drawer', 6450);

        // Rent needs its month; "other" needs a description; the drawer can't pay more than it holds, or for another day.
        $rent = ['category' => 'rent', 'amount' => 45000, 'expense_date' => $today, 'paid_from' => 'bank', 'payee' => 'Mr Perera', 'payment_reference' => 'CHQ 100231'];
        $this->postJson('/api/outlet-pos/expenses', $rent)->assertStatus(422);
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'other', 'amount' => 100, 'expense_date' => $today, 'paid_from' => 'bank'])->assertStatus(422);
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'repairs', 'amount' => 7000, 'expense_date' => $today, 'paid_from' => 'drawer'])->assertStatus(422);
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'repairs', 'amount' => 70, 'expense_date' => '2026-12-05', 'paid_from' => 'drawer'])->assertStatus(422);
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'repairs', 'amount' => 70, 'expense_date' => '2026-12-07', 'paid_from' => 'bank'])->assertStatus(422);

        $saved = $this->postJson('/api/outlet-pos/expenses', $rent + ['period' => '2026-12'])->assertCreated()->json('data');
        $this->assertSame(['rent', 45000, '2026-12', 'bank'], [$saved['category'], (int) $saved['amount'], $saved['period'], $saved['paid_from']]);
        // The same month's rent again is stopped unless confirmed.
        $this->postJson('/api/outlet-pos/expenses', $rent + ['period' => '2026-12'])->assertStatus(409)->assertJsonPath('duplicate', true);

        $light = ['category' => 'electricity', 'amount' => 1200, 'expense_date' => $today, 'period' => '2026-11', 'paid_from' => 'drawer', 'client_ref' => 'abc-1'];
        $lightId = $this->postJson('/api/outlet-pos/expenses', $light)->assertCreated()->json('data.id');
        $this->postJson('/api/outlet-pos/expenses', $light)->assertOk()->assertJsonPath('data.id', $lightId); // sent twice, saved once

        // The drawer expects less cash, and shows the payment.
        $drawer = $this->getJson('/api/outlet-pos/drawer')->assertOk();
        $drawer->assertJsonPath('data.day.expected', 5250)->assertJsonPath('data.day.cash_expenses', 1200);
        $this->assertSame(['opening', 'sale', 'expense'], array_column($drawer->json('data.movements'), 'type'));
        $this->assertEquals(5250, $drawer->json('data.movements.2.balance'));

        $list = $this->getJson('/api/outlet-pos/expenses')->assertOk();
        $list->assertJsonPath('summary.total', 46200)->assertJsonPath('summary.count', 2)->assertJsonPath('rent.recorded', true)
            ->assertJsonPath('rent.amount', 45000)->assertJsonPath('today.paid_from_drawer', 1200)->assertJsonPath('today.cash_in_drawer', 5250)
            ->assertJsonPath('summary.by_category.0.category', 'rent');
        $this->getJson('/api/outlet-pos/expenses?category=electricity')->assertJsonPath('meta.total', 1);
        $this->getJson('/api/outlet-pos/expenses?q=100231')->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.reference', $saved['reference']);

        // Void needs a reason; the cash comes back to the drawer.
        $this->postJson("/api/outlet-pos/expenses/{$lightId}/void")->assertStatus(422);
        $this->postJson("/api/outlet-pos/expenses/{$lightId}/void", ['reason' => 'Paid twice'])->assertOk();
        $this->postJson("/api/outlet-pos/expenses/{$lightId}/void", ['reason' => 'Again'])->assertStatus(422);
        $this->getJson('/api/outlet-pos/drawer')->assertJsonPath('data.day.expected', 6450);
        $this->getJson('/api/outlet-pos/expenses')->assertJsonPath('summary.total', 45000)->assertJsonPath('summary.voided', 1);
        $this->getJson('/api/outlet-pos/expenses?status=void')->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.void_reason', 'Paid twice');

        // After the drawer is closed, its cash payments can't be voided here.
        $cashId = $this->postJson('/api/outlet-pos/expenses', ['category' => 'cleaning', 'amount' => 300, 'expense_date' => $today, 'paid_from' => 'drawer'])->assertCreated()->json('data.id');
        $this->postJson('/api/outlet-pos/cash-drawer-close', ['closing_balance' => 6150])->assertOk();
        $this->postJson("/api/outlet-pos/expenses/{$cashId}/void", ['reason' => 'x'])->assertStatus(422);
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'cleaning', 'amount' => 10, 'expense_date' => $today, 'paid_from' => 'drawer'])->assertStatus(422);

        // Another outlet can't see or void them.
        Sanctum::actingAs($this->admin);
        [, $other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        $this->asCashier($other);
        $this->getJson('/api/outlet-pos/expenses')->assertJsonPath('meta.total', 0);
        $this->postJson("/api/outlet-pos/expenses/{$saved['id']}/void", ['reason' => 'x'])->assertNotFound();
        $this->assertNotNull($cashier);
    }

    public function test_counters_and_cashiers_show_who_is_selling_and_only_the_manager_changes_them(): void
    {
        [$outlet, $cashier, $rice, $coffee] = $this->stockedOutlet();
        $this->openDrawer();
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1450])->assertCreated();
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $coffee, 'quantity' => 1]], 'card' => 650])->assertCreated();

        // A cashier can look but not change anything.
        $res = $this->getJson('/api/outlet-pos/counters')->assertOk();
        $res->assertJsonPath('data.can_manage', false)->assertJsonPath('data.counts.counters', 1)->assertJsonPath('data.totals.sales', 2100);
        $me = $res->json('data.cashiers.0');
        $this->assertSame([true, 'selling', 'Counter 1', 'touch', '80mm'], [$me['is_me'], $me['state'], $me['counter_name'], $me['pos_device'], $me['printer_paper']]);
        $this->assertEquals([2, 2100, 1450, 650, 1050], [$me['period']['bills'], $me['period']['sales'], $me['period']['cash'], $me['period']['card'], $me['period']['average']]);
        $this->getJson('/api/outlet-pos/counters?from=2026-12-05&to=2026-12-05')->assertJsonPath('data.cashiers.0.period.bills', 0);
        $new = ['name' => 'Nimali', 'email' => 'nimali@example.test', 'password' => 'Cashier#2026', 'counter_name' => 'Counter 2',
            'pos_device' => 'tablet', 'printer_paper' => '58mm', 'printer_connection' => 'bluetooth', 'has_cash_drawer' => true];
        $this->postJson('/api/outlet-pos/counters', $new)->assertForbidden();
        $this->postJson("/api/outlet-pos/counters/{$cashier->id}/sign-out")->assertForbidden();

        // The outlet's own login manages them.
        Sanctum::actingAs(User::findOrFail($outlet->user_id));
        $this->getJson('/api/outlet-pos/counters')->assertJsonPath('data.can_manage', true);
        $id = $this->postJson('/api/outlet-pos/counters', $new)->assertCreated()->json('data.id');
        $this->postJson('/api/outlet-pos/counters', ['email' => 'other@example.test'] + $new)->assertStatus(422); // counter name taken
        $this->postJson('/api/outlet-pos/counters', ['counter_name' => 'Counter 3', 'printer_connection' => null] + $new)->assertStatus(422); // email taken, printer needs a connection

        $edit = ['name' => 'Nimali P', 'email' => 'nimali@example.test', 'status' => 'inactive', 'counter_name' => 'Counter 2',
            'pos_device' => 'tablet', 'printer_paper' => 'none'];
        $this->putJson("/api/outlet-pos/counters/{$id}", $edit)->assertOk()->assertJsonPath('data.status', 'inactive')->assertJsonPath('data.printer_connection', null);
        $list = collect($this->getJson('/api/outlet-pos/counters')->json('data.cashiers'))->keyBy('id');
        $this->assertSame('off', $list[$id]['state']);
        $this->assertSame(1, $this->getJson('/api/outlet-pos/counters')->json('data.counts.active'));

        // Sign a cashier out on every device (e.g. a lost tablet).
        $cashierUser = User::findOrFail($cashier->user_id);
        $cashierUser->createToken('pos');
        $this->postJson("/api/outlet-pos/counters/{$cashier->id}/sign-out")->assertOk()->assertJsonPath('message', 'Cashier KDY has been signed out on 1 device.');
        $this->assertSame(0, $cashierUser->tokens()->count());

        // A cashier with sales is kept; one without can be removed.
        $this->deleteJson("/api/outlet-pos/counters/{$cashier->id}")->assertStatus(422);
        $this->deleteJson("/api/outlet-pos/counters/{$id}")->assertOk();
        $this->assertNull(User::where('email', 'nimali@example.test')->first());

        // Another outlet's manager can't touch them.
        Sanctum::actingAs($this->admin);
        [$other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        Sanctum::actingAs(User::findOrFail($other->user_id));
        $this->putJson("/api/outlet-pos/counters/{$cashier->id}", $edit)->assertNotFound();
        $this->postJson("/api/outlet-pos/counters/{$cashier->id}/sign-out")->assertNotFound();
        $this->getJson('/api/outlet-pos/counters')->assertJsonPath('data.counts.counters', 1);
    }

    public function test_sales_reports_cover_days_items_categories_hours_cashiers_and_payments(): void
    {
        [, , $rice, $coffee] = $this->stockedOutlet();
        // Saturday: one iced coffee, cash.
        Carbon::setTestNow(Carbon::parse('2026-12-05 10:15:00'));
        $this->openDrawer();
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $coffee, 'quantity' => 1]], 'cash' => 650])->assertCreated();
        // Sunday: two rice in cash at 14:30, one coffee by card at 15:10.
        Carbon::setTestNow(Carbon::parse('2026-12-06 14:30:00'));
        $this->openDrawer();
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 2]], 'cash' => 2900, 'order_type' => 'takeaway'])->assertCreated();
        Carbon::setTestNow(Carbon::parse('2026-12-06 15:10:00'));
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $coffee, 'quantity' => 1]], 'card' => 650, 'order_type' => 'dine_in'])->assertCreated();
        $url = fn (array $p) => '/api/outlet-pos/reports/sales?' . http_build_query($p);
        $sun = ['from' => '2026-12-06', 'to' => '2026-12-06'];
        $both = ['from' => '2026-12-05', 'to' => '2026-12-06'];

        $o = $this->getJson($url($sun))->assertOk()->json('data');
        $this->assertSame('overview', $o['report']);
        $this->assertEquals([2, 3550, 2900, 650, 3, 1775], [$o['totals']['bills'], $o['totals']['sales'], $o['totals']['cash'], $o['totals']['card'], $o['totals']['items'], $o['totals']['average']]);
        $this->assertEquals(['2026-12-05', 1, 650], [$o['previous']['from'], $o['previous']['bills'], $o['previous']['sales']]);
        $this->assertEquals(['Chicken Fried Rice', 2, 2900], [$o['top_items'][0]['name'], $o['top_items'][0]['quantity'], $o['top_items'][0]['net']]);
        $this->assertSame(14, $o['busiest']['hour']);
        $this->assertEquals(2900, collect($o['mix']['order_types'])->firstWhere('key', 'takeaway')['sales']);

        $daily = $this->getJson($url($both + ['report' => 'daily']))->json('data.rows');
        $this->assertEquals([['2026-12-05', 'Sat', 650], ['2026-12-06', 'Sun', 3550]], array_map(fn ($r) => [$r['date'], $r['weekday'], $r['sales']], $daily));

        $items = $this->getJson($url($both + ['report' => 'items', 'category' => 'Beverages']))->json('data.rows');
        $this->assertCount(1, $items);
        $this->assertEquals(['Iced Coffee', 2, 1300, 2, 650, 100], [$items[0]['name'], $items[0]['quantity'], $items[0]['net'], $items[0]['bills'], $items[0]['average_price'], $items[0]['share']]);
        $this->assertCount(1, $this->getJson($url($both + ['report' => 'items', 'q' => 'rice']))->json('data.rows'));

        $cats = $this->getJson($url($both + ['report' => 'categories']))->json('data.rows');
        $this->assertEquals([['Rice', 2900, 69], ['Beverages', 1300, 31]], array_map(fn ($r) => [$r['category'], $r['net'], round($r['share'])], $cats));

        $hours = $this->getJson($url($both + ['report' => 'hours']))->json('data');
        $this->assertEquals([1, 2900], [$hours['hours'][14]['bills'], $hours['hours'][14]['sales']]);
        $this->assertEquals(['Sunday', 2, 3550], [$hours['weekdays'][6]['label'], $hours['weekdays'][6]['bills'], $hours['weekdays'][6]['per_day']]);

        $cashiers = $this->getJson($url($both + ['report' => 'cashiers']))->json('data.rows');
        $this->assertEquals([['Cashier KDY', 'Counter 1', 3, 4200, 100]], array_map(fn ($r) => [$r['name'], $r['counter'], $r['bills'], $r['sales'], $r['share']], $cashiers));

        $pay = $this->getJson($url($both + ['report' => 'payments']))->json('data');
        $this->assertEquals([2, 1], [collect($pay['payment_types'])->firstWhere('key', 'cash')['bills'], collect($pay['payment_types'])->firstWhere('key', 'card')['bills']]);
        $this->getJson($url($both + ['payment' => 'card']))->assertJsonPath('data.totals.bills', 1)->assertJsonPath('data.totals.sales', 650);
        $this->getJson($url($both + ['order_type' => 'takeaway']))->assertJsonPath('data.totals.sales', 3550); // Saturday's coffee was takeaway too

        $this->getJson($url(['from' => '2026-12-06', 'to' => '2026-12-05']))->assertStatus(422);
        $this->getJson($url(['from' => '2025-01-01', 'to' => '2026-12-06']))->assertStatus(422);
        $this->getJson($url($both + ['report' => 'nope']))->assertStatus(422);

        Sanctum::actingAs($this->admin);
        [, $other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        $this->asCashier($other);
        $this->getJson($url($both))->assertJsonPath('data.totals.bills', 0);
    }

    public function test_stock_reports_show_on_hand_movement_received_returns_reorder_and_slow_items(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-01 09:00:00'));
        [, , $rice, $coffee] = $this->stockedOutlet();
        DB::table('inventory_items')->where('id', $coffee)->update(['minimum_stock' => 2]);
        Carbon::setTestNow(Carbon::parse('2026-12-03 10:00:00'));
        $this->openDrawer();
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 2], ['inventory_item_id' => $coffee, 'quantity' => 1]], 'cash' => 3550])->assertCreated();
        Carbon::setTestNow(Carbon::parse('2026-12-05 11:00:00'));
        $this->openDrawer();
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1450])->assertCreated();
        $this->postJson('/api/outlet-pos/returns', ['reason' => 'leftover', 'items' => [['inventory_item_id' => $coffee, 'quantity' => 1]]])->assertCreated();
        Carbon::setTestNow(Carbon::parse('2026-12-06 14:30:00'));
        $url = fn (array $p) => '/api/outlet-pos/reports/stock?' . http_build_query($p);

        $on = $this->getJson($url([]))->assertOk()->json('data');
        $this->assertSame('on_hand', $on['report']);
        $rows = collect($on['rows'])->keyBy('name');
        $this->assertEquals([10, 3, 0, 7, 'ok'], [$rows['Chicken Fried Rice']['received'], $rows['Chicken Fried Rice']['sold'], $rows['Chicken Fried Rice']['returned'], $rows['Chicken Fried Rice']['available'], $rows['Chicken Fried Rice']['level']]);
        $this->assertEquals([3, 1, 1, 1, 'low'], [$rows['Iced Coffee']['received'], $rows['Iced Coffee']['sold'], $rows['Iced Coffee']['returned'], $rows['Iced Coffee']['available'], $rows['Iced Coffee']['level']]);
        $this->assertEquals([7 * 1450 + 650, 1, 1], [$on['summary']['value'], $on['summary']['low'], $on['summary']['ok']]);
        $this->assertCount(1, $this->getJson($url(['level' => 'low']))->json('data.rows'));
        $this->assertCount(1, $this->getJson($url(['category' => 'Beverages']))->json('data.rows'));

        $mv = collect($this->getJson($url(['report' => 'movement', 'from' => '2026-12-04', 'to' => '2026-12-06']))->json('data.rows'))->keyBy('name');
        $this->assertEquals([8, 0, 1, 0, 7], [$mv['Chicken Fried Rice']['opening'], $mv['Chicken Fried Rice']['received'], $mv['Chicken Fried Rice']['sold'], $mv['Chicken Fried Rice']['returned'], $mv['Chicken Fried Rice']['closing']]);
        $this->assertEquals([2, 0, 1, 1], [$mv['Iced Coffee']['opening'], $mv['Iced Coffee']['sold'], $mv['Iced Coffee']['returned'], $mv['Iced Coffee']['closing']]);
        $all = collect($this->getJson($url(['report' => 'movement', 'from' => '2026-12-01', 'to' => '2026-12-06']))->json('data.rows'))->keyBy('name');
        $this->assertEquals([0, 10, 3, 7], [$all['Chicken Fried Rice']['opening'], $all['Chicken Fried Rice']['received'], $all['Chicken Fried Rice']['sold'], $all['Chicken Fried Rice']['closing']]);

        $rcv = $this->getJson($url(['report' => 'received', 'from' => '2026-12-01', 'to' => '2026-12-06']))->json('data.summary');
        $this->assertEquals([1, 18], [$rcv['transfers'], $rcv['units']]);
        $this->assertSame(0, (int) $this->getJson($url(['report' => 'received', 'from' => '2026-12-02', 'to' => '2026-12-06']))->json('data.summary.transfers'));

        $ret = $this->getJson($url(['report' => 'returns', 'from' => '2026-12-01', 'to' => '2026-12-06']))->json('data');
        $this->assertEquals([1, 1, 1, 1], [$ret['summary']['returns'], $ret['summary']['units'], $ret['summary']['leftover'], $ret['summary']['pending']]);
        $this->assertEquals(['Iced Coffee', 650], [$ret['rows'][0]['name'], $ret['rows'][0]['value']]);

        $re = $this->getJson($url(['report' => 'reorder']))->json('data');
        $this->assertEquals(['Iced Coffee', 'At or below minimum', 3], [$re['rows'][0]['name'], $re['rows'][0]['reason'], $re['rows'][0]['suggested']]);
        $this->assertCount(1, $re['rows']);

        $slow = $this->getJson($url(['report' => 'slow', 'from' => '2026-12-04', 'to' => '2026-12-06']))->json('data');
        $this->assertEquals(['Iced Coffee', 0, 3], [$slow['rows'][0]['name'], $slow['rows'][0]['sold_in_period'], $slow['rows'][0]['days_since_sale']]);
        $this->assertEquals([1, 650], [$slow['summary']['not_sold'], $slow['summary']['value_not_sold']]);

        $this->getJson($url(['report' => 'nope']))->assertStatus(422);
        $this->getJson($url(['from' => '2026-12-06', 'to' => '2026-12-05']))->assertStatus(422);

        Sanctum::actingAs($this->admin);
        [, $other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        $this->asCashier($other);
        $this->assertCount(0, $this->getJson($url([]))->json('data.rows'));
    }

    public function test_cash_reports_show_takings_expenses_cash_ups_monthly_bills_and_handovers(): void
    {
        (require database_path('migrations/2026_11_20_122600_create_outlet_cash_drawer_transfers_table.php'))->up();
        Carbon::setTestNow(Carbon::parse('2026-12-05 10:00:00'));
        [, , $rice, $coffee] = $this->stockedOutlet();
        // Saturday: a cash rice, a card coffee, Rs 200 of cleaning from the drawer; counted Rs 50 short and sent to head office.
        $this->openDrawer(5000);
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1450])->assertCreated();
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $coffee, 'quantity' => 1]], 'card' => 650])->assertCreated();
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'cleaning', 'amount' => 200, 'expense_date' => '2026-12-05', 'paid_from' => 'drawer'])->assertCreated();
        $this->postJson('/api/outlet-pos/cash-drawer-close', ['closing_balance' => 6200, 'transfer_to_main_account' => true])->assertSuccessful();
        // Sunday: a cash rice; December rent and November's electricity paid by bank.
        Carbon::setTestNow(Carbon::parse('2026-12-06 14:30:00'));
        $this->openDrawer(5000);
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1450])->assertCreated();
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'rent', 'period' => '2026-12', 'amount' => 45000, 'expense_date' => '2026-12-06', 'paid_from' => 'bank'])->assertCreated();
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'electricity', 'period' => '2026-11', 'amount' => 1200, 'expense_date' => '2026-12-06', 'paid_from' => 'bank'])->assertCreated();
        $url = fn (array $p) => '/api/outlet-pos/reports/cash?' . http_build_query($p);
        $both = ['from' => '2026-12-05', 'to' => '2026-12-06'];

        $o = $this->getJson($url($both))->assertOk()->json('data');
        $this->assertSame('overview', $o['report']);
        $s = $o['summary'];
        $this->assertEquals([3550, 2900, 650, 46400, 200, 46200, 2700, 50, 1], [$s['sales'], $s['cash'], $s['card'], $s['expenses'], $s['drawer_expenses'], $s['other_expenses'], $s['net_cash'], $s['short'], $s['open_days']]);
        $this->assertGreaterThan(0, $s['handed_over']);
        $this->assertSame('rent', $o['by_category'][0]['key']);
        $this->assertEquals(200, collect($o['by_paid_from'])->firstWhere('key', 'drawer')['amount']);

        $daily = $this->getJson($url($both + ['report' => 'daily']))->json('data.rows');
        $this->assertEquals([['2026-12-05', 6250, 6200, -50, 'closed'], ['2026-12-06', 6450, null, null, 'open']], array_map(fn ($r) => [$r['date'], $r['expected'], $r['counted'], $r['difference'], $r['drawer']], $daily));

        $cu = $this->getJson($url($both + ['report' => 'cashups']))->json('data');
        $this->assertEquals([2, 1, 1, 50], [$cu['summary']['days'], $cu['summary']['open'], $cu['summary']['days_short'], $cu['summary']['short']]);
        $this->assertSame('2026-12-06', $cu['rows'][0]['date']);
        $this->assertSame('Cashier KDY', $cu['rows'][1]['opened_by']);

        $ex = $this->getJson($url($both + ['report' => 'expenses']))->json('data');
        $this->assertEquals([3, 46400], [$ex['summary']['count'], $ex['summary']['amount']]);
        $this->assertCount(1, $this->getJson($url($both + ['report' => 'expenses', 'category' => 'rent']))->json('data.rows'));
        $this->assertCount(1, $this->getJson($url($both + ['report' => 'expenses', 'paid_from' => 'drawer']))->json('data.rows'));

        $m = $this->getJson($url(['from' => '2026-11-01', 'to' => '2026-12-06', 'report' => 'monthly']))->json('data');
        $this->assertSame(['2026-11', '2026-12'], array_column($m['rows'], 'month'));
        $this->assertEquals(['missing', 'paid', 1200, 'paid', 'due'], [$m['rows'][0]['cells']['rent']['state'], $m['rows'][0]['cells']['electricity']['state'], $m['rows'][0]['cells']['electricity']['amount'], $m['rows'][1]['cells']['rent']['state'], $m['rows'][1]['cells']['electricity']['state']]);
        $this->assertEquals([1, 46200], [$m['summary']['rent_missing'], $m['summary']['total']]);

        $h = $this->getJson($url($both + ['report' => 'handovers']))->json('data');
        $this->assertEquals([1, 'pending', '2026-12-05'], [$h['summary']['count'], $h['rows'][0]['status'], $h['rows'][0]['date']]);

        $this->getJson($url(['report' => 'nope']))->assertStatus(422);
        $this->getJson($url(['from' => '2026-12-06', 'to' => '2026-12-05']))->assertStatus(422);
        Sanctum::actingAs($this->admin);
        [, $other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        $this->asCashier($other);
        $this->getJson($url($both))->assertJsonPath('data.summary.sales', 0)->assertJsonPath('data.summary.expenses', 0);
    }

    public function test_returns_and_waste_reports_show_returns_waste_rates_short_deliveries_and_voids(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-05 10:00:00'));
        [$outlet, $cashier, $rice, $coffee] = $this->stockedOutlet();
        DB::table('inventory_items')->whereIn('id', [$rice, $coffee])->update(['current_stock' => 50]);
        DB::table('inventory_items')->where('id', $coffee)->update(['unit_price' => 300]);
        // A delivery arrives one rice short.
        $ref = $this->sendStock($outlet, [['inventory_item_id' => $rice, 'quantity' => 5], ['inventory_item_id' => $coffee, 'quantity' => 2]]);
        $this->asCashier($cashier);
        $riceLine = collect($this->getJson('/api/outlet-pos/transfers')->json('data.pending.0.lines'))->firstWhere('item', 'Chicken Fried Rice');
        $this->postJson("/api/outlet-pos/transfers/{$ref}/accept", ['lines' => [['id' => $riceLine['id'], 'received_quantity' => 4]], 'note' => 'One box crushed'])->assertOk();
        // Four rice sold; one rice ordered at a table by mistake and taken off.
        $this->openDrawer();
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 4]], 'cash' => 5800])->assertCreated();
        $tab = $this->postJson('/api/outlet-pos/tables', ['table' => '5'])->assertCreated()->json('data.id');
        $line = $this->postJson("/api/outlet-pos/tables/{$tab}/items", ['round_ref' => 'r1', 'items' => [['inventory_item_id' => $rice, 'quantity' => 1]]])->assertOk()->json('data.lines.0.id');
        $this->postJson("/api/outlet-pos/tables/{$tab}/lines/{$line}/void", ['reason' => 'Ordered by mistake'])->assertOk();
        // Closing: leftovers back to the factory.
        $sent = $this->postJson('/api/outlet-pos/returns', ['reason' => 'leftover', 'items' => [
            ['inventory_item_id' => $rice, 'quantity' => 6], ['inventory_item_id' => $coffee, 'quantity' => 3],
        ]])->assertCreated()->json('data');
        $lines = collect($sent['lines'])->keyBy('inventory_item_id');
        // Next morning the factory counts it in: one rice missing, two coffee expired.
        Carbon::setTestNow(Carbon::parse('2026-12-06 09:00:00'));
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/stock/outlet-returns/{$sent['id']}/receive", ['note' => 'One rice missing', 'lines' => [
            ['id' => $lines[$rice]['id'], 'restock_quantity' => 5, 'waste_quantity' => 0],
            ['id' => $lines[$coffee]['id'], 'restock_quantity' => 1, 'waste_quantity' => 2, 'waste_reason' => 'expired'],
        ]])->assertOk();
        Carbon::setTestNow(Carbon::parse('2026-12-06 14:30:00'));
        $this->asCashier($cashier);
        $url = fn (array $p) => '/api/outlet-pos/reports/returns?' . http_build_query($p);
        $both = ['from' => '2026-12-05', 'to' => '2026-12-06'];

        $o = $this->getJson($url($both))->assertOk()->json('data');
        $s = $o['summary'];
        $this->assertEquals([1, 9, 6 * 1450 + 3 * 650, 6, 1, 2, 600, 1300, 24, 37.5], [$s['returns'], $s['units'], $s['value'], $s['restocked'], $s['missing'], $s['wasted'], $s['waste_cost'], $s['waste_value'], $s['received'], $s['return_rate']]);
        $this->assertEquals(9, collect($o['by_reason'])->firstWhere('key', 'leftover')['quantity']);
        $this->assertEquals(100, collect($o['by_waste_reason'])->firstWhere('key', 'expired')['share']);
        $this->assertEquals(['2026-12-05', 9], [$o['series'][0]['date'], $o['series'][0]['quantity']]);
        // Waste counts on the day the factory counted it in.
        $this->assertEquals(0, $this->getJson($url(['from' => '2026-12-05', 'to' => '2026-12-05']))->json('data.summary.wasted'));

        $ret = $this->getJson($url($both + ['report' => 'returns']))->json('data');
        $this->assertEquals([1, 'received', 2], [count($ret['rows']), $ret['rows'][0]['status'], $ret['summary']['wasted']]);
        $this->assertCount(0, $this->getJson($url($both + ['report' => 'returns', 'reason' => 'expired']))->json('data.rows'));

        $w = $this->getJson($url($both + ['report' => 'waste']))->json('data');
        $this->assertEquals([1, 2, 2, 600, 1300], [$w['summary']['lines'], $w['summary']['units'], $w['summary']['expired'], $w['summary']['cost'], $w['summary']['value']]);
        $this->assertSame('Iced Coffee', $w['by_item'][0]['name']);

        $items = collect($this->getJson($url($both + ['report' => 'items']))->json('data.rows'))->keyBy('name');
        $this->assertSame('Iced Coffee', $this->getJson($url($both + ['report' => 'items']))->json('data.rows.0.name')); // highest return rate first
        $this->assertEquals([14, 4, 6, 42.9], [$items['Chicken Fried Rice']['received'], $items['Chicken Fried Rice']['sold'], $items['Chicken Fried Rice']['returned'], $items['Chicken Fried Rice']['return_rate']]);
        $this->assertEquals([5, 3, 2, 60, 40], [$items['Iced Coffee']['received'], $items['Iced Coffee']['returned'], $items['Iced Coffee']['wasted'], $items['Iced Coffee']['return_rate'], $items['Iced Coffee']['waste_rate']]);

        $dl = $this->getJson($url($both + ['report' => 'deliveries']))->json('data');
        $this->assertEquals([1, 1, 1450, 'short', 'One box crushed'], [$dl['summary']['short'], $dl['summary']['short_units'], $dl['summary']['value'], $dl['rows'][0]['status'], $dl['rows'][0]['note']]);

        $v = $this->getJson($url($both + ['report' => 'voids']))->json('data');
        $this->assertEquals([1, 1, 1450, 'Ordered by mistake', '5'], [$v['summary']['voids'], $v['summary']['void_units'], $v['summary']['void_value'], $v['rows'][0]['reason'], $v['rows'][0]['table']]);

        $this->getJson($url(['report' => 'nope']))->assertStatus(422);
        Sanctum::actingAs($this->admin);
        [, $other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        $this->asCashier($other);
        $this->getJson($url($both))->assertJsonPath('data.summary.units', 0);
    }

    public function test_the_erp_outlet_overview_shows_business_stock_expenses_and_returns_for_any_outlet(): void
    {
        [$outlet, $cashier, $rice, $coffee] = $this->stockedOutlet();
        DB::table('inventory_items')->where('id', $coffee)->update(['minimum_stock' => 5]);
        $this->openDrawer(5000);
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 2]], 'cash' => 2900])->assertCreated();
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'rent', 'period' => '2026-12', 'amount' => 45000, 'expense_date' => '2026-12-06', 'paid_from' => 'bank'])->assertCreated();
        $this->postJson('/api/outlet-pos/returns', ['reason' => 'leftover', 'items' => [['inventory_item_id' => $rice, 'quantity' => 1]]])->assertCreated();

        // An outlet login can't look at outlets from the ERP side.
        $this->getJson("/api/outlets/{$outlet->id}/overview")->assertForbidden();

        Sanctum::actingAs($this->admin);
        $o = $this->getJson("/api/outlets/{$outlet->id}/overview?from=2026-12-01&to=2026-12-06")->assertOk()->json('data');
        $this->assertSame(['KDY', 'Cashier KDY'], [$o['outlet']['code'], $o['outlet']['cashiers'][0]['name']]);
        $this->assertEquals([1, 2900, 2900], [$o['sales']['totals']['bills'], $o['sales']['totals']['sales'], $o['today']['cash']]);
        $this->assertSame('open', $o['today']['drawer']);
        $this->assertEquals(7 * 1450 + 3 * 650, $o['stock']['summary']['value']);
        $this->assertSame('Iced Coffee', $o['stock']['low'][0]['name']);
        $this->assertEquals(1, $o['reorder']['items']);
        $this->assertEquals([45000, 'rent'], [$o['cash']['summary']['expenses'], $o['cash']['by_category'][0]['key']]);
        $this->assertEquals([1, 1], [$o['returns']['summary']['units'], $o['pending']['returns']]);

        // Each tab runs the outlet's own report.
        $this->getJson("/api/outlets/{$outlet->id}/overview?section=sales&report=items&from=2026-12-06&to=2026-12-06")->assertOk()->assertJsonPath('data.rows.0.name', 'Chicken Fried Rice');
        $this->getJson("/api/outlets/{$outlet->id}/overview?section=stock&report=movement&from=2026-12-01&to=2026-12-06")->assertOk()->assertJsonPath('data.report', 'movement');
        $this->getJson("/api/outlets/{$outlet->id}/overview?section=cash&report=expenses&from=2026-12-01&to=2026-12-06")->assertOk()->assertJsonPath('data.summary.amount', 45000);
        $this->getJson("/api/outlets/{$outlet->id}/overview?section=returns&report=returns&from=2026-12-01&to=2026-12-06")->assertOk()->assertJsonPath('data.summary.units', 1);
        $this->getJson("/api/outlets/{$outlet->id}/overview?section=cash&report=nope")->assertStatus(422);
        $this->getJson("/api/outlets/{$outlet->id}/overview?section=secrets")->assertStatus(422);
        $this->getJson('/api/outlets/99999/overview')->assertNotFound();

        // Another outlet's overview shows only its own figures.
        [$other] = $this->outletWithCashier('GAL', 'gal.cashier@example.test');
        $this->getJson("/api/outlets/{$other->id}/overview")->assertOk()->assertJsonPath('data.sales.totals.bills', 0)->assertJsonPath('data.stock.summary.items', 0);
    }

    public function test_the_outlet_balance_sheet_shows_cash_stock_credit_and_what_a_franchise_owes(): void
    {
        (require database_path('migrations/2026_11_20_122600_create_outlet_cash_drawer_transfers_table.php'))->up();
        Carbon::setTestNow(Carbon::parse('2026-12-05 10:00:00'));
        [$outlet, $cashier, $rice, $coffee] = $this->stockedOutlet(); // rice 10 (cost 900), coffee 3
        DB::table('inventory_items')->where('id', $coffee)->update(['unit_price' => 300]);
        DB::table('inventory_items')->whereIn('id', [$rice, $coffee])->update(['current_stock' => 50]);
        $this->openDrawer(5000);
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 2]], 'cash' => 2900])->assertCreated();
        $kamal = DB::table('outlet_loyalty_customers')->insertGetId(['outlet_id' => $outlet->id, 'name' => 'Kamal', 'status' => 'active']);
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 1]], 'cash' => 1000, 'loyalty_customer_id' => $kamal])->assertCreated();
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'cleaning', 'amount' => 200, 'expense_date' => '2026-12-05', 'paid_from' => 'drawer'])->assertCreated();
        // Counted 8,700 (5000 + 2900 + 1000 − 200) and all of it sent to head office; one coffee goes back to the factory.
        $this->postJson('/api/outlet-pos/cash-drawer-close', ['closing_balance' => 8700, 'transfer_to_main_account' => true])->assertSuccessful();
        $this->postJson('/api/outlet-pos/returns', ['reason' => 'leftover', 'items' => [['inventory_item_id' => $coffee, 'quantity' => 1]]])->assertCreated();
        // Next day the drawer opens with a 3,000 float.
        Carbon::setTestNow(Carbon::parse('2026-12-06 14:30:00'));
        $this->openDrawer(3000);

        $b = $this->getJson('/api/outlet-pos/reports/balance?as_at=2026-12-06&compare=2026-12-05')->assertOk()->json('data');
        $a = collect($b['assets']['lines'])->keyBy('key');
        $this->assertEquals([3000, 0], [$a['drawer_cash']['amount'], $a['drawer_cash']['compare']]);
        $this->assertEquals([8700, 8700], [$a['cash_in_transit']['amount'], $a['cash_in_transit']['compare']]);
        $this->assertEquals(7 * 900 + 2 * 300, $a['stock']['amount']);
        $this->assertEquals(450, $a['customer_credit']['amount']);
        $this->assertSame([], $b['liabilities']['lines']);
        $this->assertEquals([3000 + 8700 + 6900 + 450, 8700 + 6900 + 450], [$b['net']['amount'], $b['net']['compare']]);
        $this->assertSame('Head office investment in the outlet', $b['net']['label']);
        $this->assertEquals(300, collect($b['memo'])->firstWhere('label', 'Returns waiting for the factory (at cost)')['amount']);
        $this->assertEquals(['Kamal', 450], [$b['customers'][0]['name'], $b['customers'][0]['amount']]);
        // Before anything arrived there was nothing.
        $this->assertEquals(0, $this->getJson('/api/outlet-pos/reports/balance?as_at=2026-12-04')->json('data.net.amount'));
        $this->getJson('/api/outlet-pos/reports/balance?as_at=2026-12-30')->assertStatus(422);

        // A franchise on 30 days' credit at 10% off: 3 rice (1,305) + 2 coffee (585) = 5,085 invoiced; one coffee back = 585 credit.
        Sanctum::actingAs($this->admin);
        $fid = $this->postJson('/api/outlets', [
            'name' => 'Galle Franchise', 'code' => 'GLF', 'status' => 'active',
            'outlet_user_name' => 'Manager GLF', 'outlet_user_email' => 'glf@example.test', 'outlet_user_password' => 'Outlet#2026',
            'business_model' => 'franchise', 'franchise_discount' => 10, 'payment_terms' => 'credit', 'credit_days' => 30,
        ])->assertCreated()->json('data.id');
        $fCashier = OutletCashier::findOrFail($this->postJson("/api/outlets/{$fid}/cashiers", [
            'name' => 'Cashier GLF', 'email' => 'glf.cashier@example.test', 'password' => 'Cashier#2026',
            'counter_name' => 'Counter 1', 'pos_device' => 'touch', 'printer_paper' => '80mm', 'printer_connection' => 'usb',
        ])->assertCreated()->json('data.id'));
        $ref = $this->sendStock(Outlet::findOrFail($fid), [['inventory_item_id' => $rice, 'quantity' => 4], ['inventory_item_id' => $coffee, 'quantity' => 2]]);
        $this->asCashier($fCashier);
        $line = collect($this->getJson('/api/outlet-pos/transfers')->json('data.pending.0.lines'))->firstWhere('item', 'Chicken Fried Rice');
        $this->postJson("/api/outlet-pos/transfers/{$ref}/accept", ['lines' => [['id' => $line['id'], 'received_quantity' => 3]], 'note' => 'One box crushed'])->assertOk();
        $ret = $this->postJson('/api/outlet-pos/returns', ['reason' => 'leftover', 'items' => [['inventory_item_id' => $coffee, 'quantity' => 1]]])->assertCreated()->json('data');
        $f = $this->getJson('/api/outlet-pos/reports/balance')->assertOk()->json('data');
        $this->assertEquals(585, collect($f['assets']['lines'])->firstWhere('key', 'return_credit_pending')['amount']);
        $this->assertEquals(5085, $f['liabilities']['lines'][0]['amount']); // credit not given until the factory counts it in
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/stock/outlet-returns/{$ret['id']}/receive", ['lines' => [['id' => $ret['lines'][0]['id'], 'restock_quantity' => 1, 'waste_quantity' => 0]]])->assertOk();
        $this->asCashier($fCashier);
        $f = $this->getJson('/api/outlet-pos/reports/balance')->json('data');
        $fa = collect($f['assets']['lines'])->keyBy('key');
        $this->assertEquals([3 * 1305 + 585, 0], [$fa['stock']['amount'], $fa['return_credit_pending']['amount']]);
        $this->assertEquals([4500, 4500, 0], [$f['liabilities']['total'], $f['assets']['total'], $f['net']['amount']]);
        $this->assertEquals(['invoiced' => 5085, 'credited' => 585, 'owed' => 4500], array_intersect_key($f['factory'], array_flip(['invoiced', 'credited', 'owed'])));

        // The ERP sees the same balance sheet.
        Sanctum::actingAs($this->admin);
        $this->getJson("/api/outlets/{$fid}/overview?section=balance")->assertOk()->assertJsonPath('data.net.amount', 0)->assertJsonPath('data.liabilities.total', 4500);
    }

    public function test_the_outlet_profit_and_loss_takes_cost_of_sales_losses_cash_and_expenses_off_sales(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-01 09:00:00'));
        [$outlet, $cashier, $rice, $coffee] = $this->stockedOutlet(); // rice sells 1450 (cost 900), coffee 650
        DB::table('inventory_items')->where('id', $coffee)->update(['unit_price' => 300]);
        DB::table('inventory_items')->whereIn('id', [$rice, $coffee])->update(['current_stock' => 50]);
        // December's rent, paid by bank on the 1st.
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'rent', 'period' => '2026-12', 'amount' => 45000, 'expense_date' => '2026-12-01', 'paid_from' => 'bank'])->assertCreated();
        // The 5th: two rice in cash, a coffee by card, Rs 200 cleaning from the drawer; counted Rs 50 short.
        Carbon::setTestNow(Carbon::parse('2026-12-05 10:00:00'));
        $this->openDrawer(5000);
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $rice, 'quantity' => 2]], 'cash' => 2900])->assertCreated();
        $this->postJson('/api/outlet-pos/sell', ['items' => [['inventory_item_id' => $coffee, 'quantity' => 1]], 'card' => 650])->assertCreated();
        $this->postJson('/api/outlet-pos/expenses', ['category' => 'cleaning', 'amount' => 200, 'expense_date' => '2026-12-05', 'paid_from' => 'drawer'])->assertCreated();
        $this->postJson('/api/outlet-pos/cash-drawer-close', ['closing_balance' => 7650])->assertSuccessful();
        $ret = $this->postJson('/api/outlet-pos/returns', ['reason' => 'leftover', 'items' => [['inventory_item_id' => $rice, 'quantity' => 2]]])->assertCreated()->json('data');
        // The 6th: the factory finds one rice damaged and one missing.
        Carbon::setTestNow(Carbon::parse('2026-12-06 09:00:00'));
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/stock/outlet-returns/{$ret['id']}/receive", ['note' => 'One missing', 'lines' => [
            ['id' => $ret['lines'][0]['id'], 'restock_quantity' => 0, 'waste_quantity' => 1, 'waste_reason' => 'damaged'],
        ]])->assertOk();
        Carbon::setTestNow(Carbon::parse('2026-12-06 14:30:00'));
        $this->asCashier($cashier);
        $url = fn (array $p) => '/api/outlet-pos/reports/profit-loss?' . http_build_query($p);

        $p = $this->getJson($url(['from' => '2026-12-01', 'to' => '2026-12-06']))->assertOk()->json('data');
        $s = collect($p['statement'])->keyBy('key');
        $this->assertEquals([3550, 0, 3550, -2100, 1450], [$s['gross_sales']['amount'], $s['discounts']['amount'], $s['net_sales']['amount'], $s['cost_of_sales']['amount'], $s['gross_profit']['amount']]);
        $this->assertEquals([-900, -900, -50], [$s['waste']['amount'], $s['missing']['amount'], $s['cash_difference']['amount']]);
        $this->assertEquals([-45000, -200, -45200], [$s['expense_rent']['amount'], $s['expense_cleaning']['amount'], $s['expenses']['amount']]);
        $this->assertEquals(1450 - 900 - 900 - 50 - 45200, $s['net_profit']['amount']);
        $this->assertSame('Net loss', $s['net_profit']['label']);
        $this->assertEquals([40.8, 0], [$p['summary']['gross_margin'], $s['net_sales']['compare']]);
        $this->assertEquals(['Chicken Fried Rice', 1100], [$p['items'][0]['name'], $p['items'][0]['profit']]);
        $this->assertSame([], $p['months']);

        // Rent counts in the period holding the 1st of its month.
        $this->assertEquals(-200, collect($this->getJson($url(['from' => '2026-12-02', 'to' => '2026-12-06']))->json('data.statement'))->firstWhere('key', 'expenses')['amount']);
        // Over two months: one column per month.
        $m = $this->getJson($url(['from' => '2026-11-01', 'to' => '2026-12-06']))->json('data.months');
        $this->assertEquals([['2026-11', 0], ['2026-12', 1450 - 1850 - 45200]], array_map(fn ($r) => [$r['month'], $r['net_profit']], $m));

        $this->getJson($url(['from' => '2026-12-06', 'to' => '2026-12-01']))->assertStatus(422);
        Sanctum::actingAs($this->admin);
        $this->getJson("/api/outlets/{$outlet->id}/overview?section=pnl&from=2026-12-01&to=2026-12-06")->assertOk()->assertJsonPath('data.summary.net_sales', 3550);
    }
}
