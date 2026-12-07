<?php

namespace Tests\Feature;

use App\Http\Middleware\IdentifyTenant;
use Illuminate\Http\Request;
use Tests\TestCase;

/** Which company a request belongs to, from its address or the X-Tenant header (Ceylon ERP as a service). */
class TenantAddressTest extends TestCase
{
    private function code(string $host, ?string $header = null): ?string
    {
        $server = ['HTTP_HOST' => $host];
        if ($header !== null) {
            $server['HTTP_X_TENANT'] = $header;
        }

        return IdentifyTenant::codeFrom(Request::create('/api/user', 'GET', [], [], [], $server));
    }

    public function test_company_code_comes_from_the_address(): void
    {
        config(['tenancy.base_domain' => 'ceylonerp.com']);

        $this->assertSame('abj7k2', $this->code('abj7k2.ceylonerp.com'));
        $this->assertSame('abj7k2', $this->code('ABJ7K2.ceylonerp.com'));
        $this->assertSame('abj7k2', $this->code('abj7k2.localhost:3000'));
    }

    public function test_addresses_without_a_company_code(): void
    {
        config(['tenancy.base_domain' => 'ceylonerp.com']);

        $this->assertNull($this->code('ceylonerp.com'));
        $this->assertNull($this->code('localhost'));
        $this->assertNull($this->code('127.0.0.1'));
        $this->assertNull($this->code('www.ceylonerp.com'));          // reserved
        $this->assertNull($this->code('a.b.ceylonerp.com'));          // not a single label
        $this->assertNull($this->code('abj7k2.ceylonerp.com.evil.lk')); // look-alike domain
    }

    public function test_header_is_used_only_when_the_address_has_no_code(): void
    {
        config(['tenancy.base_domain' => 'ceylonerp.com']);

        $this->assertSame('abj7k2', $this->code('api.ceylonerp.com', 'abj7k2'));
        $this->assertSame('first1', $this->code('first1.ceylonerp.com', 'other2'));
        $this->assertNull($this->code('api.ceylonerp.com', 'bad code!'));
        $this->assertNull($this->code('api.ceylonerp.com', 'admin'));
    }
}
