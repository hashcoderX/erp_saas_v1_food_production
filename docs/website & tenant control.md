# Website & tenant control

How Ceylon ERP runs as a service on ceylonerp.com: the public website, company sign-up, one database per company,
the weekly subscription, and the super admin dashboard that controls companies, plans and features.

| Part | Where | Address |
|---|---|---|
| Website, sign-up, super admin dashboard | `website/` (Next.js) | `https://ceylonerp.com`, `https://ceylonerp.com/admin` |
| ERP that customers use | `frontend/` (Next.js) | `https://<code>.ceylonerp.com` |
| API, billing, tenancy | `backend/` (Laravel) | `https://api.ceylonerp.com` |
| Platform database | MariaDB `ceylon_platform` | companies, plans, payments, admins, audit log |
| One database per company | MariaDB `ceylon_t_<code>` | that company's ERP data |

---

## 1. How a company signs up

1. The owner fills in the form at `/register` (company, industry, name, email, phone, password).
2. The API saves a company row with status **awaiting_card** and sends the browser to the card page.
   **No database is made yet**, so unfinished sign-ups cost nothing.
   - Card numbers never reach our servers. PayHere keeps the card and gives us a token, which is stored encrypted.
   - Saving the card charges nothing. The first charge comes when the free trial ends.
3. PayHere tells the API the card is saved (`POST /api/platform/payhere/notify`, checked with the merchant signature).
   The API then:
   - makes the database `ceylon_t_<code>` and runs every migration;
   - adds roles, permissions and leave types;
   - creates the company record and the owner's Super Admin login.

   This takes about 20 seconds.
4. The page shows the company's address, e.g. `https://abj7k2.ceylonerp.com`. The owner gets a welcome email and signs
   in with the email and password from step 1.

The company code has 6 characters (letters and digits that cannot be confused, such as no `0/o` or `1/l`). Codes such as
`www`, `api` and `admin` are never given out (`config/tenancy.php` → `reserved_codes`).

Abuse limits:
- 5 successful sign-ups per hour from one connection, plus a hidden field that catches bots.
- Failed form submits do not count toward the limit.
- Local development has no limit.

## 2. Free trial and weekly charge

| Rule | Value | Where to change it |
|---|---|---|
| Free trial | 7 days, card required at sign-up | `BILLING_TRIAL_DAYS` |
| Price and how often it is charged | Basic: **$10 every 7 days** | Super admin → Plans & features |
| Failed charge | Tried again every 24 hours, up to 3 times | `BILLING_RETRY_HOURS`, `BILLING_MAX_ATTEMPTS` |

- `billing:charge-due` runs every hour and charges each company whose trial or paid week has ended.
- A charge made on time starts the new week at the end of the old one, so a late run of the scheduler does not shorten anyone's week.
- When the trial or paid time is over and no payment has gone through:
  - the company becomes **view only**: its users can sign in and see everything, but every change is refused (HTTP 402);
  - the ERP shows a red notice at the top.

  As soon as a charge succeeds, the company can work again.
- The ERP shows a blue notice in the last 3 days of the trial, and an amber notice when a charge has failed.
- The owner gets an email after each charge, whether it succeeded or failed.

The plan's price in the platform database is what is charged. `BILLING_AMOUNT` and `BILLING_CURRENCY` in `.env` are only
used if a company's plan has been deleted.

## 3. How a request finds the right company

- The `IdentifyTenant` middleware runs first on every API call. It reads the company code from:
  - the subdomain (`abj7k2.ceylonerp.com`), or
  - the `X-Tenant` header, which the ERP frontend adds by itself (`frontend/lib/tenant.ts`).
- It then switches the database connection to `ceylon_t_<code>`. Each request starts clean, so one company can never see another's data.
- It then checks, in order:

| Company state | Answer |
|---|---|
| Unknown code | 404 |
| Waiting for card | 402 "finish the card step" |
| Still being set up / setup failed | 503 |
| Suspended by us | 403 for everything |
| Trial or paid time over | Reading allowed, changes 402 (sign-in and sign-out still work) |
| Change in a feature the plan does not include | 403 "… is not included in your plan. Call 070 293 2000 to add it." |

A request without a company code goes to the original database (`DB_DATABASE`, Pabasara Sweets) when
`TENANCY_ALLOW_DEFAULT=true`.
- **On the shared SaaS server, set it to `false`.** Then `api.ceylonerp.com` with no company code is refused.
- Keep it `true` only on a server that also runs the original single company.

`/api/platform/*` (sign-up, PayHere, super admin) is never tied to a company.

## 4. Super admin dashboard (`ceylonerp.com/admin`)

For the Ceylon ERP team only. It has its own accounts (table `platform_admins`), separate from every company's users,
and is never listed by search engines.

### Making an account

There is no sign-up page for admins. On the server:

```bash
php artisan platform:admin you@example.com --name="Your name"   # creates the account and prints a password once
php artisan platform:admin you@example.com                      # same command later = new password, signs out everywhere
php artisan platform:admin you@example.com --deactivate         # can no longer sign in
```

Session security:
- Sign-in lasts 12 hours, and only for the open browser tab (sessionStorage).
- The server stores only a SHA-256 hash of the session token.
- 10 sign-in attempts per minute; wrong passwords are logged.

### Pages

**Overview**
- live, paying, trialing and past-due companies;
- revenue for the last 7 and 30 days;
- failed charges;
- new sign-ups and sign-ups stuck at the card step;
- a **Needs attention** list (failed payments and failed setups).

**Companies**
- search by name, code, owner or email;
- filter by status and billing.

**A company** shows its subscription, card (brand and last 4 only), owner contact, database name, payments, team notes,
and the history of every admin change. Actions:

| Action | What it does |
|---|---|
| Extend trial | Adds days to the free trial (only while on trial) |
| Give free days | Moves "paid until" forward without charging, e.g. as compensation. Resets failed attempts |
| Change plan | New price from the next charge; new features straight away |
| Charge card now | After the customer has topped up the card; does not wait for the next retry |
| Cancel subscription | No more charges. The company works until its paid time ends, then becomes view only |
| Resume subscription | Starts charging again at the end of the paid time (needs a saved card) |
| Suspend (reason required) | Locks out every user of the company at once. Data is kept |
| Reactivate | Ends a suspension |
| Retry setup | Makes the database again for a sign-up whose setup failed |
| Features | Per feature: as the plan, on for this company, or off for this company |
| Team notes | Free text that only the platform team sees |

Every action is saved in `platform_audit_logs` with the admin's name, time and details.

**Plans & features**
- For each plan: name, price, how often it is charged, whether it is offered, and which features it includes.
- Feature changes apply to every company on the plan at once (unless a company has its own setting).
- A price change applies from each company's next charge.
- The plan new sign-ups get (Basic) cannot be hidden.

### Features

| Key | Feature | Key | Feature |
|---|---|---|---|
| `hrm` | HRM & payroll | `outlets` | Outlets & POS |
| `production` | Production | `accounts` | Accounts (cash, bank, ledger, VAT) |
| `stock` | Stock | `assets` | Assets & liabilities |
| `purchasing` | Purchasing | `branches` | Branches |
| `orders` | Orders | `messages` | Internal messages |
| `distribution` | Distribution | `assistant` | AI assistant |
| `vehicle-loading` | Vehicle loading | | |

A company's features = its plan's features, then its own on/off settings on top. When a feature is off:
- it disappears from the ERP menu, and its pages send the user back to the dashboard;
- the server refuses every change in it (403), so hiding the menu is not the only protection;
- data already there is kept and can still be read, so turning a feature back on loses nothing.

Dashboard, Reports, Users, Settings and sign-in are always on.

The list lives in `backend/app/Support/Tenancy/Features.php`. Each entry has the API prefixes it covers and the ERP pages
it hides. When you add a new module to the ERP, add its prefixes to the right entry (or a new entry).

Today **Basic ($10 / 7 days) includes every feature**. To make a cheaper or bigger plan:
1. add a row to the `plans` table;
2. edit it on the Plans page;
3. move companies to it with **Change plan**.

## 5. Commands

| Command | Use |
|---|---|
| `php artisan migrate --database=platform --path=database/migrations/platform` | Create or update the platform database |
| `php artisan tenants:migrate` | After a release: run new migrations in every company database |
| `php artisan tenants:run <command> [--tenant=abc234] [--option=force]` | Run any artisan command for every (or one) company |
| `php artisan tenants:provision <code>` | Set up a pending or failed sign-up by hand |
| `php artisan billing:charge-due` | Charge due companies now (the scheduler runs it hourly) |
| `php artisan billing:retry <code>` | Charge one past-due company now |
| `php artisan platform:admin <email> [--name=] [--deactivate]` | Super admin accounts |

The scheduler (`php artisan schedule:run` every minute from cron) runs the following when `TENANCY_ENABLED=true`:
- `tenants:run ledger:sync` every 5 minutes;
- `billing:charge-due` every hour.

## 6. Settings

`backend/.env`:

```ini
TENANCY_ENABLED=true
TENANCY_BASE_DOMAIN=ceylonerp.com
TENANCY_SCHEME=https
TENANCY_URL_PORT=                # empty in production; 3000 for local *.localhost testing
TENANCY_ALLOW_DEFAULT=false      # true only if the original company runs on the same server
TENANCY_PROVISION_MODE=after_response   # or "queue" when a queue worker runs
DB_PLATFORM_DATABASE=ceylon_platform

BILLING_DRIVER=payhere           # "fake" = local test card page (refused in production)
BILLING_TRIAL_DAYS=7
WEBSITE_URL=https://ceylonerp.com
BILLING_API_PUBLIC_URL=https://api.ceylonerp.com
PAYHERE_SANDBOX=false
PAYHERE_MERCHANT_ID=
PAYHERE_MERCHANT_SECRET=
PAYHERE_APP_ID=
PAYHERE_APP_SECRET=
CORS_ALLOWED_ORIGINS=https://ceylonerp.com,https://*.ceylonerp.com
```

The database user in `DB_USERNAME` must be allowed to `CREATE DATABASE` for names starting with `ceylon_t_`.

`website/.env.local`:

```ini
NEXT_PUBLIC_PLATFORM_API_URL=https://api.ceylonerp.com
```

## 7. Going live with PayHere

1. In the PayHere merchant portal:
   - turn on **Preapproval** (saved cards) and the **Charging API** for USD;
   - add the domains `ceylonerp.com` and `api.ceylonerp.com`.
2. Under *Integrations*, copy the Merchant ID and Merchant Secret.
   Under *API keys*, create an app with the *Automated charging* permission and copy the App ID and App Secret.
3. Fill in the `PAYHERE_*` values and set `BILLING_DRIVER=payhere`.
4. Test with sandbox first:
   - set `PAYHERE_SANDBOX=true` and use sandbox keys and test cards;
   - register a company, check that it becomes active, then run `billing:retry <code>` to prove a charge works.
5. Switch to live keys, set `PAYHERE_SANDBOX=false`, and run `php artisan config:cache`.

PayHere calls `https://api.ceylonerp.com/api/platform/payhere/notify`. It must be reachable from the internet over HTTPS.

## 8. Hosting checklist

- [ ] DNS: `ceylonerp.com` and `www` point to the website; `api.ceylonerp.com` points to the backend; a wildcard
  `*.ceylonerp.com` points to the ERP frontend.
- [ ] A wildcard TLS certificate for `*.ceylonerp.com` (DNS challenge, e.g. Let's Encrypt with Cloudflare).
- [ ] The web server sends every subdomain to the ERP frontend. The frontend reads the code from the address.
- [ ] Platform database migrated; first super admin created with `platform:admin`.
- [ ] Cron runs `php artisan schedule:run` every minute.
- [ ] `TENANCY_ALLOW_DEFAULT=false` on the shared server.
- [ ] Backups include `ceylon_platform` and every `ceylon_t_*` database (e.g. `mysqldump --databases` over the list from
  `SHOW DATABASES LIKE 'ceylon\_%'`).
- [ ] Mail works (welcome and payment emails).
- [ ] After every release: `php artisan migrate --database=platform --path=database/migrations/platform`, then
  `php artisan tenants:migrate`.

## 9. Testing on your own computer

- Run the backend on `:8000`, the ERP on `:3000` and the website on `:3100`.
- Keep `TENANCY_BASE_DOMAIN=localhost`, `TENANCY_URL_PORT=3000` and `BILLING_DRIVER=fake`.
- Register at `http://localhost:3100/register`. The fake card page accepts the test card shown on it.
- The company then opens at `http://<code>.localhost:3000`. Browsers send `*.localhost` to your own computer.
- Super admin: `php artisan platform:admin you@example.com`, then go to `http://localhost:3100/admin`.
- Automated tests: `php artisan test` (`TenantAddressTest`, `SubscriptionBillingTest`, `PlatformAdminTest`).

## 10. Where the code is

| What | File |
|---|---|
| Company, plan, payment, admin, audit models | `backend/app/Models/Platform/` |
| Database switch | `backend/app/Support/Tenancy/TenantContext.php` |
| Feature list and rules | `backend/app/Support/Tenancy/Features.php` |
| Request check (company, status, billing, features) | `backend/app/Http/Middleware/IdentifyTenant.php` |
| Creating a company database | `backend/app/Services/Tenancy/TenantProvisioner.php`, `app/Jobs/ProvisionTenant.php` |
| Billing and PayHere | `backend/app/Services/Billing/` |
| Sign-up and PayHere API | `backend/app/Http/Controllers/Api/Platform/` |
| Super admin API | `backend/app/Http/Controllers/Api/Platform/Admin/`, `app/Http/Middleware/AuthenticatePlatformAdmin.php` |
| ERP: features and subscription notice | `GET /api/subscription`, `frontend/lib/subscription.ts`, `frontend/app/dashboard/DashboardShell.tsx` |
| Website sign-up | `website/app/(site)/register/`, `website/components/register/`, `website/lib/platform.ts` |
| Super admin dashboard | `website/app/admin/`, `website/components/admin/`, `website/lib/admin.ts` |
| Settings | `backend/config/tenancy.php`, `backend/config/billing.php` |
