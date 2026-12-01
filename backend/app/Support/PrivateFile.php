<?php

namespace App\Support;

use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;

/**
 * Private files (CVs, candidate photos, employee and candidate documents, expense bills) live on the
 * private `local` disk (W-12). Screens get a short-lived signed link instead of a public /storage URL,
 * so a copied or guessed link stops working after a few minutes (W-11).
 */
class PrivateFile
{
    public const DISK = 'local';
    public const LINK_MINUTES = 30;

    public static function url(?string $path, int $minutes = self::LINK_MINUTES): ?string
    {
        if (!$path) {
            return null;
        }

        return URL::temporarySignedRoute('private.file', now()->addMinutes($minutes), [
            'path' => rtrim(strtr(base64_encode($path), '+/', '-_'), '='),
        ]);
    }

    public static function decode(string $encoded): ?string
    {
        $path = base64_decode(strtr($encoded, '-_', '+/'), true);
        if ($path === false || $path === '' || str_contains($path, '..') || str_starts_with($path, '/') || str_contains($path, "\0")) {
            return null;
        }

        return $path;
    }

    /** Older uploads may still sit on the public disk; read from wherever the file is. */
    public static function disk(string $path): ?\Illuminate\Filesystem\FilesystemAdapter
    {
        foreach ([self::DISK, 'public'] as $name) {
            if (Storage::disk($name)->exists($path)) {
                return Storage::disk($name);
            }
        }

        return null;
    }
}
