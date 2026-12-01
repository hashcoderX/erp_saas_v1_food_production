<?php

require_once 'vendor/autoload.php';

$app = require_once 'bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\Role;
use App\Models\User;
use App\Models\UserRole;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

// Usage: php create_user.php [password]. With no password a random one is made and shown once.
// (A fixed default password in the code would let anyone with the code sign in as Super Admin.)
$password = $argv[1] ?? Str::password(16);

$role = Role::firstOrCreate(
	['name' => 'Super Admin'],
	[
		'description' => 'Full system access with all permissions',
		'is_active' => true,
	]
);

$user = User::updateOrCreate(
	['email' => 'superadmin@softcodelk.com'],
	[
		'name' => 'Super Admin',
		'password' => Hash::make($password),
		'role' => 'Super Admin',
	]
);

UserRole::updateOrCreate(
	['user_id' => $user->id, 'role_id' => $role->id],
	['assigned_at' => now(), 'assigned_by' => $user->id]
);

echo "Super Admin ready\n";
echo "Email: superadmin@softcodelk.com\n";
echo "Password: {$password}\n";
echo "Change it after the first sign-in.\n";