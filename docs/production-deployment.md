# Ceylon ERP — Production Deployment Guide

For the person installing Ceylon ERP on a live server. Follow the sections in order. Each step says what to do and how to check it worked.

This guide covers one company on its own server. To run Ceylon ERP as a service on ceylonerp.com (many companies, one database each, sign-up and weekly billing), also follow [website & tenant control.md](website%20%26%20tenant%20control.md): it adds the platform database, wildcard DNS and certificate, PayHere and the super admin dashboard.

---

## 1. What the release already includes

These protections are built into the code (December 2026 hardening):

| Area | What it does |
|---|---|
| Public endpoints | The open user list (`GET /api/users`) and public sign-up (`POST /api/register`) are removed. Accounts are created by administrators only. |
| Sign-in | Limited to 20 tries per minute per IP address. After the number of wrong passwords set in Security settings (default 5), that account is locked for 15 minutes. |
| Session timeout | A sign-in that stays idle longer than the Security settings timeout (default 120 minutes) stops working. The user is sent to the sign-in page with a message. |
| Passwords | With "Enforce strong passwords" on (the default), new and reset passwords need 8+ characters with upper and lower case letters, a number and a symbol. |
| Admin-only actions | Only administrators can manage roles and permissions, create or delete companies, run maintenance or reset, and download database backups. |
| Money actions | Approving GRN payments, posting to the main account, accepting outlet, delivery or bank-transfer money, issuing cheques and editing company balances need an Accounts or management role (Accountant, Finance, Director, Managing Director, General Manager) or an administrator. |
| Module locks | When an administrator hides a module for a user and locks their widget controls, the server also refuses that user's changes in that module, and their payroll reads. |
| No self-promotion | Non-admins can't create roles or designations with "admin" in the name. |
| Headers | Every response sends `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`. Over HTTPS it also sends `Strict-Transport-Security`. |
| CORS | The API only accepts the web addresses listed in `CORS_ALLOWED_ORIGINS`. |
| Backups in Git | `.sql` files and `backend/backups/` are ignored by Git and no longer tracked. |
| Tests | 21 automated tests, 10 of them for the protections above. Tests refuse to run against a real database. |

Not included yet: two-factor sign-in and password expiry. The Security settings page marks both as "not available yet".

---

## 2. Before go-live: one-time clean-up (required)

1. **Remove old backups from the Git history.** The backup files are no longer tracked, but earlier commits still contain them. Anyone with access to the repository can read those commits, so:
   - Make a fresh private repository from a clean copy, or rewrite the history with `git filter-repo --path-glob '*.sql' --invert-paths`, and coordinate with everyone who has a copy.
   - Treat those dumps as exposed: **change every user's password** after go-live (step 6 below).
2. **Store backups outside the web root and outside Git.** For example `/var/backups/ceylon/`, encrypted, with an off-site copy.

---

## 3. Server requirements

| Item | Minimum |
|---|---|
| OS | Ubuntu 22.04/24.04 LTS (or Windows Server with IIS/Apache) |
| PHP | 8.2 or newer (tested on 8.5) with `pdo_mysql`, `mbstring`, `openssl`, `gd`, `zip`, `bcmath`, `intl` |
| Database | MySQL 8 or MariaDB 10.6+ |
| Web server | Nginx or Apache with HTTPS (Let's Encrypt or a purchased certificate) |
| Node.js | 20 LTS, to build and run the frontend |
| Memory | 4 GB RAM or more |
| Disk | 20 GB or more, plus space for backups and uploaded files |

---

## 4. Install the backend (API)

```bash
cd /var/www/ceylon/backend
composer install --no-dev --optimize-autoloader
cp .env.production.example .env        # then fill in every <...> value
php artisan key:generate                # first install only
php artisan migrate --force
php artisan storage:link
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

Point the web server's document root at `backend/public`. The `storage/` and `bootstrap/cache/` folders must be writable by the web server user, and nothing else should be.

**Scheduler (required for the general ledger).** The ledger posts new and changed documents every five minutes (`ledger:sync`), as well as whenever a ledger screen is opened. Add one cron line for the web server user:

```bash
* * * * * cd /var/www/ceylon/backend && php artisan schedule:run >> /dev/null 2>&1
```

On Windows, create a Task Scheduler task that runs `php artisan schedule:run` in the backend folder every minute.

**Check:**
- `https://<api-domain>/up` returns 200.
- `https://<api-domain>/api/users` returns 404.

---

## 5. Install the frontend (web app)

```bash
cd /var/www/ceylon/frontend
echo "NEXT_PUBLIC_API_URL=https://<api-domain>" > .env.production
npm ci
npm run build
npm start                              # or run under pm2 / systemd on port 3000
```

Put the web server in front of port 3000 with HTTPS on `https://<erp-domain>`. The same domain must be listed in the backend's `CORS_ALLOWED_ORIGINS`.

**Check:**
- The sign-in page shows "Ceylon ERP".
- Signing in works.
- The browser console shows no CORS errors.

---

## 6. First sign-in and accounts

1. Sign in with the Super Admin account. Change its password straight away.
2. Open **Security settings** and confirm the following, then save:
   - Strong passwords: on.
   - Lockout: on, 5 attempts.
   - Session timeout: for example 60–120 minutes.
3. Reset every existing user's password from **HRM › Employees** (see section 2).
4. Give each person their own login and the right role. Never share logins. Money approvals are tied to roles.
5. For users who should only see some modules, hide the other modules for them, then lock their widget controls. The server then enforces it as well.

---

## 7. Backups and monitoring

| Task | How often | How |
|---|---|---|
| Database backup | Daily, plus before every update | `mysqldump --single-transaction <db> \| gzip \| gpg -c > /var/backups/ceylon/db-$(date +%F).sql.gz.gpg`, with a copy off-site |
| Uploaded files backup | Daily | `backend/storage/app` (employee photos, documents, logos, attachments) |
| Restore test | Monthly | Restore into a separate database and sign in |
| Logs | Kept 90 days | `backend/storage/logs/laravel-*.log`. Watch for "Failed sign-in" warnings. |
| Dependency audit | Monthly | `composer audit` and `npm audit` |
| Update the server OS and PHP | Monthly | Security updates only, after a backup |

---

## 8. Updating to a new version

```bash
php artisan down
git pull                                # or copy the new release
composer install --no-dev --optimize-autoloader
php artisan migrate --force
php artisan config:cache && php artisan route:cache && php artisan view:cache
cd ../frontend && npm ci && npm run build && (restart the frontend process)
php artisan up
```

Back up the database **before** `migrate`.

---

## 9. Running the tests

The test suite uses a temporary in-memory database. Because production caches its config, clear the cache first. The tests stop by themselves if they would touch a real database.

```bash
cd backend
php artisan config:clear
php artisan test                        # expect: 21 passed
php artisan config:cache
```

---

## 10. Go-live checklist

- [ ] Old backups removed from the Git history; repository is private
- [ ] `.env` filled in: `APP_ENV=production`, `APP_DEBUG=false`, `APP_URL`, `CORS_ALLOWED_ORIGINS`
- [ ] Dedicated database user (not `root`) with a strong password, with the TRIGGER privilege (the bank ledger and the general ledger's protection are database triggers; `SHOW TRIGGERS` after `migrate` should list `bank_ledger_*` and `gl_*`)
- [ ] Scheduler running (`schedule:run` every minute) so the general ledger stays up to date
- [ ] Opening balances entered: cash (Main accounts → edit cash balance, reason "Opening balance"), bank accounts, and stock, receivables, payables and loans as an Opening balance journal; then the Trial balance shows Suspense cleared
- [ ] HTTPS on both domains; plain HTTP redirects to HTTPS
- [ ] `php artisan migrate --force`, `config:cache` and `route:cache` done
- [ ] `/api/users` returns 404; sign-in works; a wrong password 5 times locks the account
- [ ] Super Admin password changed; all user passwords reset
- [ ] Security settings reviewed and saved
- [ ] Roles assigned; Accounts staff have Accountant or Finance roles
- [ ] Daily encrypted backups running, and one restore tested
- [ ] `php artisan test` run with 34 passed (with the config cache cleared)
- [ ] Users trained on their own screens

*Ceylon ERP · SoftCode LK (Pvt) Ltd · 070 293 2000*
