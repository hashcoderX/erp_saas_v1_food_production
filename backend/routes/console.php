<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Keeps the general ledger up to date with every document (also runs before each ledger report).
Artisan::command('ledger:sync', function () {
    $r = app(\App\Services\Ledger\Ledger::class)->syncPending();
    $this->info("Posted {$r['posted']}, corrected {$r['corrected']}, removed {$r['removed']}" . (isset($r['skipped']) ? " ({$r['skipped']})" : ''));
    foreach ($r['errors'] as $e) {
        $this->warn("{$e['source']} #{$e['id']}: {$e['message']}");
    }
})->purpose('Post new and changed documents to the general ledger');

\Illuminate\Support\Facades\Schedule::command('ledger:sync')->everyFiveMinutes()->withoutOverlapping();
