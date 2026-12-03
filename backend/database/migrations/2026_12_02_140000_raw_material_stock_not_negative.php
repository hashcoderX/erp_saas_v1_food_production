<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Raw and packing material stock can never go below zero. Production, packaging and stock transfers already
 * check before taking stock; this trigger is the last line of defence for every other path (a GRN deleted
 * after its goods were used, an import, a direct database change). It refuses any change that would take a
 * raw material below zero, but still allows corrections that raise a negative balance.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() !== 'mysql') {
            return;
        }
        DB::unprepared('DROP TRIGGER IF EXISTS inventory_raw_not_negative_update');
        DB::unprepared('DROP TRIGGER IF EXISTS inventory_raw_not_negative_insert');
        DB::unprepared(<<<'SQL'
CREATE TRIGGER inventory_raw_not_negative_update BEFORE UPDATE ON inventory_items FOR EACH ROW
BEGIN
    IF NEW.type = 'raw_material' AND NEW.current_stock < 0 AND NEW.current_stock < OLD.current_stock THEN
        SET @stock_left = TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM CAST(ROUND(GREATEST(OLD.current_stock, 0), 3) AS CHAR)));
        SET @stock_message = LEFT(CONCAT('Not enough stock of ', COALESCE(NEW.name, NEW.code), ': ',
            IF(OLD.current_stock <= 0, 'none left', CONCAT('only ', @stock_left, ' ', COALESCE(NEW.unit, ''), ' left')),
            '. Raw material stock cannot go below zero.'), 128);
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = @stock_message;
    END IF;
END
SQL);
        DB::unprepared(<<<'SQL'
CREATE TRIGGER inventory_raw_not_negative_insert BEFORE INSERT ON inventory_items FOR EACH ROW
BEGIN
    IF NEW.type = 'raw_material' AND NEW.current_stock < 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Raw material stock cannot be below zero.';
    END IF;
END
SQL);
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'mysql') {
            DB::unprepared('DROP TRIGGER IF EXISTS inventory_raw_not_negative_update');
            DB::unprepared('DROP TRIGGER IF EXISTS inventory_raw_not_negative_insert');
        }
    }
};
