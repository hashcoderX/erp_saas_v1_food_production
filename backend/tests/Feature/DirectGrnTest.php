<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsValuationSchema;
use Tests\TestCase;

/**
 * Goods received without a purchase order. A direct-purchase order is made behind the GRN so the store,
 * payments and the supplier balance work as they do for ordered goods.
 */
class DirectGrnTest extends TestCase
{
    use BuildsValuationSchema;

    private int $supplier;
    private int $flour;
    private int $biscuits;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildValuationSchema();
        Schema::table('inventory_items', function (Blueprint $t) {
            $t->string('code')->nullable();
            $t->text('description')->nullable();
            $t->string('category')->nullable();
            $t->string('unit')->nullable();
            $t->decimal('minimum_stock', 15, 2)->default(0);
            $t->decimal('maximum_stock', 15, 2)->nullable();
            $t->decimal('sell_price', 15, 2)->nullable();
            $t->string('supplier_name')->nullable();
            $t->foreignId('supplier_id')->nullable();
            $t->string('location')->nullable();
            $t->date('expiry_date')->nullable();
            $t->string('status')->default('active');
            $t->json('additional_info')->nullable();
        });
        Schema::create('purchase_orders', function (Blueprint $t) {
            $t->id();
            $t->string('order_number')->unique();
            $t->foreignId('supplier_id');
            $t->date('order_date');
            $t->date('expected_delivery_date')->nullable();
            $t->string('status')->default('pending');
            $t->decimal('total_amount', 15, 2)->default(0);
            $t->text('notes')->nullable();
            $t->timestamps();
        });
        Schema::create('purchase_order_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('purchase_order_id');
            $t->foreignId('inventory_item_id');
            $t->decimal('quantity', 15, 2);
            $t->decimal('unit_price', 15, 2)->default(0);
            $t->decimal('total_price', 15, 2)->default(0);
            $t->decimal('received_quantity', 15, 2)->default(0);
            $t->timestamps();
        });
        Schema::table('goods_received_notes', function (Blueprint $t) {
            $t->foreignId('purchase_order_id')->nullable();
            $t->text('notes')->nullable();
            $t->decimal('total_amount', 15, 2)->default(0);
            $t->decimal('discount_amount', 15, 2)->default(0);
            $t->string('payment_status')->default('unpaid');
            $t->string('payment_timing')->default('post_payment');
            $t->string('payment_type')->nullable();
            $t->json('payment_breakdown')->nullable();
            $t->string('payment_reference')->nullable();
            $t->text('payment_note')->nullable();
            $t->string('store_status', 20)->default('pending');
            $t->unsignedBigInteger('store_action_by')->nullable();
            $t->timestamp('store_action_at')->nullable();
            $t->text('store_note')->nullable();
        });
        Schema::create('grn_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('grn_id');
            $t->foreignId('purchase_order_item_id');
            $t->decimal('received_quantity', 10, 2);
            $t->decimal('accepted_quantity', 10, 2)->default(0);
            $t->decimal('rejected_quantity', 10, 2)->default(0);
            $t->decimal('purchase_price', 10, 2)->nullable();
            $t->decimal('sell_price', 10, 2)->nullable();
            $t->date('expiry_date')->nullable();
            $t->text('remarks')->nullable();
            $t->string('quality_status')->default('pending');
            $t->timestamps();
        });
        Schema::create('grn_payments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('goods_received_note_id');
            $t->string('status', 20)->default('pending');
            $t->decimal('amount', 15, 2);
            $t->foreignId('requested_by')->nullable();
            $t->foreignId('decided_by')->nullable();
            $t->timestamps();
        });
        (require database_path('migrations/2026_12_07_120000_add_purchase_type_to_purchase_orders.php'))->up();
        (require database_path('migrations/2026_12_08_100000_add_source_to_purchase_orders.php'))->up();

        $this->supplier = DB::table('suppliers')->insertGetId(['name' => 'Lanka Foods', 'outstanding_balance' => 1000]);
        $this->flour = DB::table('inventory_items')->insertGetId(['name' => 'Flour', 'code' => 'RM-FLOUR', 'type' => 'raw_material', 'unit_price' => 200]);
        $this->biscuits = DB::table('inventory_items')->insertGetId(['name' => 'Cream Biscuits', 'code' => 'FG-BISC', 'type' => 'finished_good', 'unit_price' => 150]);

        Sanctum::actingAs(User::create(['name' => 'Admin', 'email' => 'admin@example.test', 'password' => Hash::make('Admin#2026'), 'role' => 'Super Admin']));
    }

    private function receive(array $values): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/purchasing/grn/direct', $values + [
            'supplier_id' => $this->supplier,
            'received_date' => '2026-12-08',
            'payment_timing' => 'post_payment',
        ]);
    }

    public function test_goods_can_be_received_without_a_purchase_order(): void
    {
        $res = $this->receive(['discount_amount' => 100, 'items' => [
            ['inventory_item_id' => $this->flour, 'received_quantity' => 50, 'rejected_quantity' => 5, 'purchase_price' => 210, 'expiry_date' => '2027-03-01'],
            ['item_name' => 'Brown Sugar', 'item_unit' => 'kg', 'received_quantity' => 20, 'purchase_price' => 300],
        ]])->assertCreated();

        // 45 × 210 + 20 × 300 = 15,450, less 100 discount.
        $res->assertJsonPath('total_amount', '15450.00')->assertJsonPath('net_amount', '15350.00')
            ->assertJsonPath('store_status', 'pending')
            ->assertJsonPath('purchase_order.source', 'direct_grn')
            ->assertJsonPath('purchase_order.supplier.name', 'Lanka Foods');

        $order = DB::table('purchase_orders')->first();
        $this->assertSame('received', $order->status);
        $this->assertSame('2026-12-08', substr((string) $order->order_date, 0, 10));
        $lines = DB::table('purchase_order_items')->orderBy('id')->get();
        $this->assertEquals([45, 20], $lines->pluck('quantity')->map(fn ($q) => (float) $q)->all());
        $this->assertEquals([45, 20], $lines->pluck('received_quantity')->map(fn ($q) => (float) $q)->all());

        // The typed item is added to stock as a raw material; stock itself waits for the store.
        $sugar = DB::table('inventory_items')->where('name', 'Brown Sugar')->first();
        $this->assertSame('raw_material', $sugar->type);
        $this->assertEquals(0, (float) $sugar->current_stock);

        $this->assertEquals(16350, (float) DB::table('suppliers')->value('outstanding_balance'));
    }

    public function test_bad_lines_and_failed_payments_leave_nothing_behind(): void
    {
        $this->receive(['items' => [['inventory_item_id' => $this->biscuits, 'received_quantity' => 5, 'purchase_price' => 100]]])
            ->assertStatus(422)->assertJsonPath('message', 'Cream Biscuits is a finished product, but this order is for raw materials. Put it on a separate order.');
        $this->receive(['items' => [['inventory_item_id' => $this->flour, 'received_quantity' => 5, 'rejected_quantity' => 6, 'purchase_price' => 100]]])
            ->assertStatus(422)->assertJsonPath('message', 'More was rejected than was received.');
        $this->receive(['items' => [
            ['inventory_item_id' => $this->flour, 'received_quantity' => 5, 'purchase_price' => 100],
            ['inventory_item_id' => $this->flour, 'received_quantity' => 2, 'purchase_price' => 100],
        ]])->assertStatus(422);

        // An on-delivery payment without its details is refused after the order was started: it is undone.
        $this->receive(['payment_timing' => 'on_time', 'paid_amount' => 500, 'items' => [['inventory_item_id' => $this->flour, 'received_quantity' => 5, 'purchase_price' => 100]]])
            ->assertStatus(422)->assertJsonPath('errors.payment_type.0', 'Payment type is required for on-time payment.');

        $this->assertSame(0, DB::table('purchase_orders')->count());
        $this->assertSame(0, DB::table('purchase_order_items')->count());
        $this->assertSame(0, DB::table('goods_received_notes')->count());
        $this->assertEquals(1000, (float) DB::table('suppliers')->value('outstanding_balance'));
    }

    public function test_editing_and_deleting_a_direct_grn_keeps_its_order_in_step(): void
    {
        $grn = $this->receive(['items' => [['inventory_item_id' => $this->flour, 'received_quantity' => 10, 'purchase_price' => 200]]])->assertCreated()->json();
        $line = $grn['grn_items'][0]['purchase_order_item_id'];

        $this->putJson("/api/purchasing/grn/{$grn['id']}", ['items' => [
            ['purchase_order_item_id' => $line, 'received_quantity' => 12, 'accepted_quantity' => 12, 'purchase_price' => 220],
        ]])->assertOk()->assertJsonPath('net_amount', '2640.00');
        $this->assertEquals(12, (float) DB::table('purchase_order_items')->value('quantity'));
        $this->assertSame('received', DB::table('purchase_orders')->value('status'));
        $this->assertEquals(3640, (float) DB::table('suppliers')->value('outstanding_balance'));

        // The order itself can't be edited or deleted from the purchase orders page.
        $orderId = $grn['purchase_order_id'];
        $this->putJson("/api/purchasing/purchase-orders/{$orderId}", ['notes' => 'x'])->assertStatus(422);
        $this->deleteJson("/api/purchasing/purchase-orders/{$orderId}")->assertStatus(422);

        $this->deleteJson("/api/purchasing/grn/{$grn['id']}")->assertOk();
        $this->assertSame(0, DB::table('purchase_orders')->count());
        $this->assertSame(0, DB::table('purchase_order_items')->count());
        $this->assertEquals(1000, (float) DB::table('suppliers')->value('outstanding_balance'));
    }
}
