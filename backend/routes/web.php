<?php

use App\Support\PrivateFile;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

// Private files (candidate photos and CVs, documents, expense bills) through short-lived signed links.
// The old public /media/candidates/{id}/photo route let anyone count through IDs (W-11).
Route::get('/files/{path}', function (string $path) {
    $relative = PrivateFile::decode($path);
    $disk = $relative ? PrivateFile::disk($relative) : null;
    if (!$disk) {
        abort(404);
    }

    return $disk->response($relative, null, [
        'Cache-Control' => 'private, max-age=600',
        'X-Content-Type-Options' => 'nosniff',
        'Content-Security-Policy' => "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    ]);
})->where('path', '[A-Za-z0-9_\-]+')->middleware('signed')->name('private.file');
