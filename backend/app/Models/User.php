<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    /** @use HasFactory<\Database\Factories\UserFactory> */
    use HasFactory, Notifiable, HasApiTokens;

    private static ?bool $hasRoleColumn = null;

    /**
     * The legacy users.role column is optional: roles live in user_roles. Some
     * databases (e.g. data imported from another system) do not have it.
     */
    public static function hasRoleColumn(): bool
    {
        return self::$hasRoleColumn ??= Schema::hasColumn('users', 'role');
    }

    /** Columns to load when eager-loading a user, without the legacy role if it is missing. */
    public static function relationColumns(array $columns): string
    {
        return implode(',', array_values(array_filter($columns, fn ($c) => $c !== 'role' || self::hasRoleColumn())));
    }

    protected static function booted(): void
    {
        // Never write the legacy role column when the database does not have it.
        static::saving(function (User $user) {
            if (!self::hasRoleColumn()) {
                $user->offsetUnset('role');
            }
        });
    }

    /**
     * The attributes that are mass assignable.
     *
     * @var list<string>
     */
    protected $fillable = [
        'name',
        'email',
        'password',
        'role',
        'employee_id',
        'branch_id',
    ];

    /**
     * The attributes that should be hidden for serialization.
     *
     * @var list<string>
     */
    protected $hidden = [
        'password',
        'remember_token',
    ];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
        ];
    }

    public function employee()
    {
        return $this->belongsTo(Employee::class);
    }

    public function branch()
    {
        return $this->belongsTo(Company::class, 'branch_id');
    }

    public function roles()
    {
        return $this->belongsToMany(Role::class, 'user_roles');
    }

    public function hasRole($role)
    {
        return $this->roles()->where('name', $role)->exists();
    }

    public function hasPermission($permission)
    {
        return $this->roles()->whereHas('permissions', function ($query) use ($permission) {
            $query->where('name', $permission);
        })->exists();
    }

    public function outlet()
    {
        return $this->hasOne(Outlet::class);
    }
}
