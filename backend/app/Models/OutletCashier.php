<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Validation\Rule;

/**
 * A cashier at an outlet: their own login and the counter they work at. The counter's hardware
 * (device, screen, receipt printer, add-ons) is what the outlet POS lays its screens out for.
 */
class OutletCashier extends Model
{
    /** The machine the cashier sells from. */
    public const POS_DEVICES = ['dual_screen', 'touch', 'computer', 'tablet', 'mobile'];

    /** Receipt paper the counter's printer takes ('none' when the counter doesn't print receipts). */
    public const PRINTER_PAPERS = ['58mm', '80mm', 'a4', 'a5', 'none'];

    public const PRINTER_CONNECTIONS = ['usb', 'bluetooth', 'network'];

    public const STATUSES = ['active', 'inactive'];

    protected $fillable = [
        'outlet_id',
        'user_id',
        'name',
        'phone',
        'counter_name',
        'status',
        'pos_device',
        'pos_screen_size',
        'printer_paper',
        'printer_connection',
        'has_barcode_scanner',
        'has_cash_drawer',
        'has_weighing_scale',
        'pos_notes',
    ];

    protected $casts = [
        'has_barcode_scanner' => 'boolean',
        'has_cash_drawer' => 'boolean',
        'has_weighing_scale' => 'boolean',
    ];

    /** Validation rules for the counter and its hardware. */
    public static function counterRules(): array
    {
        return [
            'counter_name' => 'required|string|max:50',
            'pos_device' => ['required', Rule::in(self::POS_DEVICES)],
            'pos_screen_size' => 'nullable|string|max:20',
            'printer_paper' => ['required', Rule::in(self::PRINTER_PAPERS)],
            'printer_connection' => ['nullable', 'required_unless:printer_paper,none', Rule::in(self::PRINTER_CONNECTIONS)],
            'has_barcode_scanner' => 'nullable|boolean',
            'has_cash_drawer' => 'nullable|boolean',
            'has_weighing_scale' => 'nullable|boolean',
            'pos_notes' => 'nullable|string|max:1000',
        ];
    }

    /** Readable names for validation messages. */
    public static function attributeNames(): array
    {
        return [
            'counter_name' => 'counter name',
            'pos_device' => 'POS device',
            'pos_screen_size' => 'screen size',
            'printer_paper' => 'receipt paper size',
            'printer_connection' => 'printer connection',
            'pos_notes' => 'notes',
            'email' => 'login email',
        ];
    }

    /** The counter values from a validated request, ready to save. */
    public static function counterFrom(array $input): array
    {
        $paper = $input['printer_paper'];
        $text = fn (string $key) => isset($input[$key]) ? (trim((string) $input[$key]) ?: null) : null;

        return [
            'counter_name' => trim((string) $input['counter_name']),
            'pos_device' => $input['pos_device'],
            'pos_screen_size' => $text('pos_screen_size'),
            'printer_paper' => $paper,
            'printer_connection' => $paper === 'none' ? null : ($input['printer_connection'] ?? null),
            'has_barcode_scanner' => (bool) ($input['has_barcode_scanner'] ?? false),
            'has_cash_drawer' => (bool) ($input['has_cash_drawer'] ?? false),
            'has_weighing_scale' => (bool) ($input['has_weighing_scale'] ?? false),
            'pos_notes' => $text('pos_notes'),
        ];
    }

    public function outlet(): BelongsTo
    {
        return $this->belongsTo(Outlet::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
