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
 * A purchase order buys either raw materials or finished products. Lines must match the order's type, and
 * items typed in new are added to stock as that type.
 */
class PurchaseOrderTypeTest extends TestCase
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
        Schema::create('grn_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('purchase_order_item_id')->nullable();
            $t->timestamps();
        });
        // The migration under test adds the order type.
        (require database_path('migrations/2026_12_07_120000_add_purchase_type_to_purchase_orders.php'))->up();

        $this->supplier = DB::table('suppliers')->insertGetId(['name' => 'Lanka Foods']);
        $this->flour = DB::table('inventory_items')->insertGetId(['name' => 'Flour', 'code' => 'RM-FLOUR', 'type' => 'raw_material', 'unit_price' => 200]);
        $this->biscuits = DB::table('inventory_items')->insertGetId(['name' => 'Cream Biscuits', 'code' => 'FG-BISC', 'type' => 'finished_good', 'unit_price' => 150]);

        Sanctum::actingAs(User::create(['name' => 'Admin', 'email' => 'admin@example.test', 'password' => Hash::make('Admin#2026'), 'role' => 'Super Admin']));
    }

    private function order(array $values): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/purchasing/purchase-orders', $values + ['supplier_id' => $this->supplier, 'order_date' => '2026-12-07']);
    }

    public function test_orders_are_for_raw_materials_unless_finished_products_are_chosen(): void
    {
        $this->order(['items' => [['inventory_item_id' => $this->flour, 'quantity' => 10]]])
            ->assertCreated()->assertJsonPath('purchase_type', 'raw_material');

        $this->order(['purchase_type' => 'finished_good', 'items' => [['inventory_item_id' => $this->biscuits, 'quantity' => 24, 'unit_price' => 140]]])
            ->assertCreated()->assertJsonPath('purchase_type', 'finished_good')->assertJsonPath('total_amount', '3360.00');
    }

    public function test_lines_must_match_the_order_type(): void
    {
        $this->order(['purchase_type' => 'finished_good', 'items' => [['inventory_item_id' => $this->flour, 'quantity' => 5]]])
            ->assertStatus(422)->assertJsonPath('message', 'Flour is a raw material, but this order is for finished products. Put it on a separate order.');
        $this->order(['items' => [['item_name' => 'Biscuits again', 'item_code' => 'FG-BISC', 'quantity' => 5]]])
            ->assertStatus(422)->assertJsonPath('message', 'Cream Biscuits is a finished product, but this order is for raw materials. Put it on a separate order.');
        $this->assertSame(0, DB::table('purchase_orders')->count());
    }

    public function test_new_items_are_added_to_stock_as_the_order_type(): void
    {
        $this->order(['purchase_type' => 'finished_good', 'items' => [['item_name' => 'Chocolate Wafers', 'item_unit' => 'packs', 'unit_price' => 90, 'quantity' => 50]]])
            ->assertCreated();
        $item = DB::table('inventory_items')->where('name', 'Chocolate Wafers')->first();
        $this->assertSame('finished_good', $item->type);
        $this->assertSame('Purchased Products', $item->category);

        $this->order(['items' => [['item_name' => 'Sugar', 'quantity' => 20]]])->assertCreated();
        $this->assertSame('raw_material', DB::table('inventory_items')->where('name', 'Sugar')->value('type'));
    }

    public function test_changing_the_type_checks_the_lines_already_on_the_order(): void
    {
        $id = $this->order(['items' => [['inventory_item_id' => $this->flour, 'quantity' => 10]]])->json('id');

        $this->putJson("/api/purchasing/purchase-orders/{$id}", ['purchase_type' => 'finished_good'])
            ->assertStatus(422);
        $this->putJson("/api/purchasing/purchase-orders/{$id}", ['purchase_type' => 'finished_good', 'items' => [['inventory_item_id' => $this->biscuits, 'quantity' => 12]]])
            ->assertOk()->assertJsonPath('purchase_type', 'finished_good');
    }
}
