<?php

namespace App\Services\Suppliers;

use App\Models\Platform\DirectorySupplier;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/** Emails to suppliers in the Ceylon ERP supplier directory. A failed email never stops the action itself. */
class SupplierDirectory
{
    public static function email(DirectorySupplier $supplier, string $subject, array $lines): void
    {
        $body = implode("\n", array_merge(
            ["Hello {$supplier->contact_person},", ''],
            $lines,
            ['', 'Questions? Call 070 293 2000.', '', 'Ceylon ERP supplier directory'],
        ));

        try {
            Mail::raw($body, fn ($m) => $m->to($supplier->email, $supplier->contact_person)->subject("Ceylon ERP suppliers: $subject"));
        } catch (\Throwable $e) {
            Log::warning('Supplier directory email not sent', ['supplier' => $supplier->id, 'error' => $e->getMessage()]);
        }
    }
}
