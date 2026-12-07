<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Model;

/** A learner or job seeker who registered for the Ceylon ERP Academy on the website (Admin › Learners). */
class AcademyRegistration extends Model
{
    protected $connection = 'platform';

    public const TYPES = ['learner', 'job_seeker', 'both'];
    public const CURRENT = ['student', 'employed', 'not_working', 'business_owner', 'other'];
    public const EXPERIENCE = ['none', 'some', 'experienced'];
    public const MODES = ['online', 'classroom', 'either'];
    public const STATUSES = ['new', 'contacted', 'enrolled', 'certified', 'placed', 'closed'];

    public const TYPE_LABEL = ['learner' => 'Wants to learn', 'job_seeker' => 'Looking for a job', 'both' => 'Learn and find a job'];

    protected $fillable = [
        'reference', 'type', 'name', 'email', 'phone', 'country', 'city', 'current_status', 'education', 'experience', 'interests',
        'study_mode', 'job_roles', 'cv_link', 'share_with_employers', 'message', 'status', 'admin_notes', 'ip', 'user_agent',
    ];

    protected function casts(): array
    {
        return ['interests' => 'array', 'share_with_employers' => 'boolean'];
    }

    public static function newReference(): string
    {
        $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // nothing that is easy to misread (no 0/O, 1/I/L)
        do {
            $ref = 'ACD-';
            for ($i = 0; $i < 6; $i++) {
                $ref .= $alphabet[random_int(0, strlen($alphabet) - 1)];
            }
        } while (self::where('reference', $ref)->exists());

        return $ref;
    }

    public function wantsJob(): bool
    {
        return in_array($this->type, ['job_seeker', 'both'], true);
    }

    public function wantsTraining(): bool
    {
        return in_array($this->type, ['learner', 'both'], true);
    }
}
