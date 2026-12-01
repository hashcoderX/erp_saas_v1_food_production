<?php

namespace App\Http\Controllers\Api\HR;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\Response;

/**
 * Employee profile pictures. Stored on the private disk and only served to signed-in users,
 * because a staff photo is personal data.
 */
class EmployeePhotoController extends Controller
{
    private const DIR = 'employee-photos';

    public function show(Employee $employee): Response
    {
        $path = $this->storedPath($employee);
        if (!$path) {
            return response()->json(['message' => 'This employee has no profile picture.'], 404);
        }

        return response()->file(Storage::disk('local')->path($path), [
            'Cache-Control' => 'private, max-age=300',
        ]);
    }

    public function store(Request $request, Employee $employee): JsonResponse
    {
        $request->validate([
            'photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:4096',
        ], [
            'photo.required' => 'Choose a picture to upload.',
            'photo.image' => 'The profile picture must be an image.',
            'photo.mimes' => 'Use a JPG, PNG or WebP picture.',
            'photo.max' => 'The profile picture must be 4 MB or smaller.',
        ]);

        $old = $this->storedPath($employee);
        $path = $request->file('photo')->store(self::DIR, 'local');
        $employee->forceFill(['photo_path' => $path])->save();
        if ($old && $old !== $path) {
            Storage::disk('local')->delete($old);
        }

        return response()->json(['message' => 'Profile picture saved.', 'has_photo' => true]);
    }

    public function destroy(Employee $employee): JsonResponse
    {
        if ($old = $this->storedPath($employee)) {
            Storage::disk('local')->delete($old);
        }
        $employee->forceFill(['photo_path' => null])->save();

        return response()->json(['message' => 'Profile picture removed.', 'has_photo' => false]);
    }

    /** The stored file, if photo_path points at one this controller saved. */
    private function storedPath(Employee $employee): ?string
    {
        $path = (string) $employee->photo_path;

        return str_starts_with($path, self::DIR . '/') && Storage::disk('local')->exists($path) ? $path : null;
    }
}
