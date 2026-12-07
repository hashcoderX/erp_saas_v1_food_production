<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/** A customer story for the public website, managed in Admin › Customers. */
class CustomerStory extends Model
{
    protected $connection = 'platform';

    protected $fillable = ['company', 'industry', 'place', 'person', 'role', 'quote', 'results', 'logo_path', 'is_featured', 'is_published', 'sort_order'];

    protected function casts(): array
    {
        return [
            'results' => 'array',
            'is_featured' => 'boolean',
            'is_published' => 'boolean',
            'sort_order' => 'integer',
        ];
    }

    /** Website order: the featured story first, then by position, newest first. */
    public function scopeInOrder(Builder $q): Builder
    {
        return $q->orderByDesc('is_featured')->orderBy('sort_order')->orderByDesc('id');
    }

    /** Public address of the logo, with the change time so browsers fetch a replaced logo. */
    public function logoUrl(): ?string
    {
        return $this->logo_path ? route('platform.story.logo', ['id' => $this->id, 'v' => $this->updated_at?->timestamp]) : null;
    }

    /** As the website shows it. */
    public function card(): array
    {
        return [
            'id' => $this->id,
            'company' => $this->company,
            'industry' => $this->industry,
            'place' => $this->place,
            'person' => $this->person,
            'role' => $this->role,
            'quote' => $this->quote,
            'results' => array_values($this->results ?? []),
            'logo' => $this->logoUrl(),
            'featured' => $this->is_featured,
        ];
    }
}
