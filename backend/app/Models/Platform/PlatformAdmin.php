<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Model;

/** A member of the Ceylon ERP platform team (super admin). Not a login of any company. */
class PlatformAdmin extends Model
{
    protected $connection = 'platform';

    protected $fillable = ['name', 'email', 'password', 'is_active', 'last_login_at'];

    protected $hidden = ['password'];

    protected function casts(): array
    {
        return [
            'password' => 'hashed',
            'is_active' => 'boolean',
            'last_login_at' => 'datetime',
        ];
    }
}
