# Ceylone ERP — Security Weakness Assessment

| | |
|---|---|
| **Document** | Weakness test report (all modules) |
| **Version** | 1.0 |
| **Date** | 1 December 2026 |
| **Prepared by** | SoftCode LK (Pvt) Ltd · 070 293 2000 |
| **Scope** | Backend API (Laravel), frontend web app and POS (Next.js), dependencies, configuration, business rules |
| **Related** | [ceylone-erp-project-report.md](ceylone-erp-project-report.md) · [production-deployment.md](production-deployment.md) |

---

## 1. Summary

The production hardening of 1 December 2026 closed the most visible problems:
- the public user list and public sign-up;
- unlimited password guessing;
- sessions that never expired;
- role and money rules checked only in the browser.

These fixes are listed in section 7.

This assessment went further and checked every module for remaining weaknesses. It found **28 weaknesses**:

| Severity | Count | Meaning |
|---|---|---|
| **Critical** | 1 | Can be exploited remotely with little effort; fix before go-live |
| **High** | 8 | Serious loss of money, data or accounts is possible; fix before go-live |
| **Medium** | 11 | Real risk that needs a specific situation or insider; fix during the pilot |
| **Low** | 8 | Defence-in-depth and good practice; plan into normal work |

**Most important items:**
1. **Outdated libraries.** Next.js, jsPDF, axios and Laravel have published security fixes that aren't installed yet (W-01).
2. **Offline sign-in needs no password.** On a shared PC, anyone who knows the last user's email can sign in while the network is down (W-02).
3. **HR can take over higher accounts.** HR can reset the password of any employee, including Directors and Accountants, and then sign in as them (W-03).
4. **Prices and discounts come from the browser.** The POS and invoices accept whatever price and discount the screen sends, so staff can sell below price (W-04, W-05).
5. **Money records can be deleted without a trace.** Main account, petty cash, payments and invoices can be deleted without reversing balances or leaving a record (W-06).

### Fix status: Critical finding W-01 (updated 1 December 2026)

**Fixed.** Both vulnerability checks now report **0 vulnerabilities** (they were about 40 PHP advisories and 25 npm advisories, 2 of them critical).

| Area | Change |
|---|---|
| PHP (`composer update`, within the same major versions) | Laravel 12.62 → 12.74, Sanctum 4.3 → 4.5, Guzzle 7.13 → 7.17, dompdf 3.1.5 → 3.1.6, league/commonmark 2.8 → 2.10, Symfony 7.4 patch releases and related packages |
| Frontend | Next.js 16.0.7 → 16.4.6, React 19.2.0 → 19.3.1, axios 1.13 → 1.21, jsPDF 4.2.0 → 4.2.1, jspdf-autotable 5.0.7 → 5.0.9, eslint-config-next 16.4.6 |
| Offline POS (PWA) | `next-pwa` (unmaintained, vulnerable build dependencies) replaced by its maintained successor `@ducanh2912/next-pwa` 10.2.9, with the same settings (no reload on reconnect) |
| Build-time dependency | `serialize-javascript` pinned to 7.1.4 with an npm override. It is used only while building the service worker |
| Lint | The newer lint config adds stricter React Compiler rules; these are warnings for now, so the error count is unchanged (283, mostly `any` types) |

Checked after the update:
- 29 automated tests pass.
- All real-data scenarios (pricing, payroll, money deletes, password reset) give the same results.
- Purchase order and payslip PDFs generate.
- TypeScript has 0 errors, and the production build succeeds.
- Main pages, the service worker and the manifest load from the production build, with the security headers in place.

Done on branch `chore/update-libraries`.

### Fix status: High findings (updated 1 December 2026)

All High findings are fixed. Two more problems found while fixing them are also fixed.

| # | Fix | Verified by |
|---|---|---|
| W-02 | Offline sign-in needs the password, checked against a salted PBKDF2 hash kept from the last online sign-in. It works only within 12 hours of that sign-in. The dashboard no longer silently restores an offline session. An expired sign-in also clears the offline copy. | Type check; code review |
| W-03 | Only an administrator can reset the password of an admin, manager, accounts or director account. A reset signs the user out everywhere and is written to the audit log. | Scenario: HR → Director refused (403); HR → Sales Ref allowed, and the old session stopped working (401) |
| W-04 | The POS uses the system selling price, not the price from the screen. Cashier discounts are capped (default 10%, setting `sales_max_discount_percent`) per line and per bill. Free and sample issues and items without a price need a manager. | Scenario: price 1 sent and charged at 250; 20% discount, 40% bill discount and free issue refused; 8% allowed |
| W-05 | Invoices compare each line with the load or stock selling price. A gap counts as a discount and has the same limits. | Scenario: rep at 60% below refused; 4% allowed; Director allowed |
| W-06 | Main account, petty cash, delivery cash, advance, customer payment, invoice and liability records can be deleted only by an administrator, with a reason. A full copy goes to the new `audit_logs` table. Entries posted by approved payments can't be deleted. Screens ask for the reason. | Automated test (`HighRiskFixesTest`); scenario: accountant refused, admin without reason refused |
| W-07 | Payroll amounts can't be typed in, only calculated. Status moves pending → approved → paid. Paid is final. The creator can't approve their own payroll. Approved payslips that recalculate to a different amount return to pending. Only pending payslips can be deleted. Every change is audited. | Scenario: amount edit, change after paid, deleting an approved payslip and self-approval all refused |
| W-08 | Every value in the vehicle-load and stock-transfer print windows is escaped (shared `escapeHtml`). The POS receipt and labels were already escaped. | Code review; pages load |
| W-09 | Content Security Policy and security headers on the web app (`next.config.ts`). Scripts can't load from, or send data to, unknown sites, and the app can't be framed. **Still open:** moving the sign-in token from `localStorage` to an HttpOnly cookie, which needs a change in every screen. | Pages load |
| W-29 (new, Critical) | **Outlet POS logins were treated as administrators**, because they have no employee record. The admin rule now lives in one place (`App\Support\UserAccess`) and excludes outlet logins, in 14 files. | Automated test; scenario |
| W-30 (new, Low) | Open redirect after sign-in (`?next=//other-site`). Only same-site paths are accepted now. | Code review |

Automated tests: **23 pass (105 assertions)**.

### Fix status: Medium findings (updated 1 December 2026)

All eleven Medium findings are fixed. Automated tests: **29 pass (122 assertions)**, including `MediumRiskFixesTest`.

| # | Fix | Verified by |
|---|---|---|
| W-10 | When an admin locks a module for a user, the server now blocks that module's sensitive *reads* too: HRM pay, documents, allowances, wallets, candidates, leave and attendance; Accounts cash books, cheques, advances, liabilities and valuations. Shared lists (employees, departments, suppliers, stock items) stay readable for other screens. Payroll is limited to the user's own branch unless they are a manager, accounts, director or admin. **Still open:** read permissions per role for the remaining modules. | Automated test (locked accounts read refused); scenario |
| W-11 | The public `/media/candidates/{id}/photo` route is removed. Candidate photos and bills use short-lived (30-minute) signed links through `/files/…`. | Automated test: valid link works, forged or unsigned link refused, old route gone |
| W-12 | CVs, candidate photos, candidate and employee documents, appointment letters and expense bills are stored on the private disk (`App\Support\PrivateFile`). Company logos stay public by design. | Automated test; pages load |
| W-13 | Super Admin confirmation on the widget screen: 5 wrong tries per user per 15 minutes, counted together with the Super Admin's own sign-in lockout. Failures and approvals are audited. | Code review |
| W-14 | `per_page` / `limit` capped at 1000 for every API call (`LimitPageSize`). A per-user limit of 600 requests a minute applies to signed-in API calls. | Automated test |
| W-15 | 33 places that returned raw error text now use `SafeError`. Business messages ("Insufficient stock…") are shown as before; database and system errors show "Something went wrong. Reference XXXX", with full details in the log. | Scenario: SQL error hidden, business message kept |
| W-16 | Cheque deposit, return and clearance re-load the cheque with a row lock and re-check its status inside the transaction (a second click gets 409). Bank and cheque account rows are locked before balances are read. Loading stock onto vehicles locks the stock row. | Code review |
| W-17 | *Correction:* the two places named before already lock rows and refuse shortages, so the clamp there is only a safety net. The real gaps were delivery orders, invoice lines not on a load, return exchanges, POS factory orders and GRN deletion, which reduced stock without a check. These now lock the stock row and record any shortfall in the audit log as `stock_shortage` (item, needed, available, where). The movement still goes through so deliveries aren't blocked. | Code review |
| W-18 | Device sync, CSV import, test punches and device settings: HR or admin only. Manual marking and edits: HR, managers or admin. Every attendance change by a person is audited with old and new values (`AttendanceObserver`). | Automated test; scenario: Sales Ref refused, HR allowed and audited |
| W-19 | Failed sign-ins are counted per email **and computer**, so someone elsewhere can't lock you out. A separate per-email limit (3× the setting) stops guessing from many computers. Admins can lift a lockout (`POST /api/security/unlock-account`). | Automated test: attacker's computer locked, owner's computer still signs in |
| W-20 | Sign-ins end after at most 12 hours (`SANCTUM_EXPIRATION`), on top of the idle timeout. "Log out" now ends the session on the server; previously it only cleared the browser. New "Log out everywhere" (`POST /api/logout-all`). Password resets already sign the user out everywhere. | Automated test |

---

## 2. How the test was done

| Method | What was checked |
|---|---|
| Dependency audit | `composer audit` (PHP) and `npm audit` (JavaScript) against public vulnerability databases |
| Code review by weakness type | SQL injection, mass assignment, file uploads, file downloads, access control, error handling, rate limits and data exposure, across all 73 backend controllers and the frontend |
| Business-logic review | Money, stock, payroll, attendance, POS, invoices and approvals, module by module |
| Configuration review | Routes outside sign-in, CORS, headers, storage, Git history and secrets |
| Automated tests | 21 tests pass, including 10 security tests (see the project report) |

**Not covered (recommended next):**
- A live penetration test of a deployed server: network, TLS, web server configuration and DAST scanning.
- A physical review of the POS and biometric devices.
- Load testing.

### Rating scale

| Rating | Likelihood × impact |
|---|---|
| Critical | Easy to exploit from outside, with severe impact |
| High | Exploitable by a normal user or insider, with severe impact on money, accounts or personal data |
| Medium | Needs a specific role, situation or a second weakness; moderate impact |
| Low | Hard to exploit or small impact; good-practice gap |

---

## 3. Weaknesses by module

| Module | Weaknesses |
|---|---|
| All modules / platform | W-01, W-09, W-10, W-14, W-15, W-20, W-25, W-26, W-27 |
| Sign-in and accounts | W-02, W-03, W-13, W-19, W-20 |
| Outlets (POS) | W-02, W-04, W-17 |
| Distribution and sales | W-05, W-06, W-17, W-22 |
| Accounts | W-06, W-16, W-28 |
| HRM and payroll | W-03, W-07, W-11, W-12, W-18 |
| Vehicle loading | W-08, W-12, W-22 |
| Stock | W-08, W-17, W-22 |
| Purchasing | W-28 |
| Production | W-17 (stock moves) |
| Assets | W-23 (attachments) |
| Administration | W-13, W-21, W-24 |

---

## 4. Findings

Each finding lists:
- **Where:** the file and line.
- **Weakness:** what is wrong.
- **Risk:** what could go wrong.
- **Fix:** how to fix it.
- **Research:** keywords and references to read more. OWASP is the Open Web Application Security Project; CWE is the Common Weakness Enumeration.

---

### W-01 · Critical · Outdated libraries with published vulnerabilities

**Where:** `frontend/package.json`, `backend/composer.json`.

**Weakness:** the libraries the system is built on have known, published security bugs, and fixed versions exist.

| Package | Severity | Example advisory | Fixed by |
|---|---|---|---|
| `next` (frontend framework) | Critical | Several advisories; also pulls in vulnerable `sharp`, `postcss` | Upgrade to `next@16.4.6` or later |
| `jspdf` (PDF in browser) | Critical | Published advisories | `npm audit fix` / latest `jspdf` |
| `axios` (HTTP client) | High | Published advisories | Latest `axios` |
| `next-pwa` and `workbox-*` (offline POS) | High | Inherited from old build tools | Replace `next-pwa` with a maintained PWA plugin (for example `@ducanh2912/next-pwa` or `serwist`) |
| `laravel/framework` | Critical (one item) | CVE-2026-114509 TokenGuard authentication bypass; CVE-2026-114508 | `composer update laravel/framework` |
| `guzzlehttp/guzzle` (used by the AI assistant) | High | CVE-2026-69246 host-check bypass | `composer update` |
| `league/commonmark`, `symfony/*` | High / medium | DoS and URL-generation issues | `composer update` |
| `dompdf/dompdf` (payslip / PO PDF) | Medium | CVE-2026-56722 local file read through SVG | `composer update barryvdh/laravel-dompdf dompdf/dompdf` |

In total: npm has 25 advisories (2 critical, 17 high, 5 moderate, 1 low), and Composer has advisories in 12 packages.

**Risk:** attackers scan for known library bugs automatically. Some, like the Laravel token bypass or the dompdf file read, can expose data or sign-ins without any other weakness. The app uses Sanctum rather than TokenGuard, so W-01's Laravel item may not apply directly, but it must still be updated.

**Fix:**
1. Run `composer update` and `npm update`, plus the specific upgrades above, on a branch.
2. Run the 21 automated tests and click through the main screens.
3. Add `composer audit` and `npm audit --omit=dev` to a monthly checklist or to CI, so new advisories are seen.

**Research:** OWASP Top 10 A06:2021 *Vulnerable and Outdated Components*; CWE-1104; "software composition analysis"; GitHub Dependabot; `npm audit`; `composer audit`.

---

### W-02 · High · Offline sign-in works without a password

**Where:** `frontend/lib/offlineSession.ts:62` (`canUseOfflineSession`), `frontend/app/page.tsx:102`, `frontend/app/dashboard/page.tsx:201`.

**Weakness:** when the server can't be reached, sign-in falls back to the last saved session. It only checks that the typed **email** matches the saved user. The password isn't checked at all, and the saved login token is reused.

**Risk:**
- On a shared POS or office PC, anyone who knows the last user's email can force "offline" mode (unplug the network, or block the API in the browser) and sign in as that person.
- When the network comes back, the reused token still works on the server until the idle timeout ends.

**Fix:**
1. Ask for the password or a short **offline PIN** and check it locally. Store only a salted hash, made with PBKDF2 or Argon2 through the Web Crypto API, never the password itself.
2. Allow offline sign-in only for POS users and only for a limited time (for example 12 hours since the last online sign-in). Show "offline mode" clearly.
3. Don't reuse the server token for offline sign-in. Queue offline actions and sign in properly when the network returns.

**Research:** OWASP A07:2021 *Identification and Authentication Failures*; CWE-287 *Improper Authentication*; CWE-306; "offline authentication PWA"; Web Crypto PBKDF2.

---

### W-03 · High · HR can reset any employee's password, including management (account takeover)

**Where:** `backend/app/Http/Controllers/Api/HR/EmployeeController.php:503` (`resetPassword`).

**Weakness:** any user who can change data in HRM can set a new password for **any** employee's login. There is no check on the target's role. Existing sessions of the target aren't ended, and nothing records who did it.

**Risk:** an HR user, or anyone who gets an HR login, can reset the password of a Director or Accountant and sign in as them. They then gain those people's money-approval rights.

**Fix:**
1. Allow resets only by an administrator, or only for users with a lower role than the person resetting.
2. Delete all of the target's tokens after a reset (`$user->tokens()->delete()`), and make them choose a new password at next sign-in.
3. Record each reset in an audit log (who, whom, when, IP), and notify the account owner by email or SMS.

**Research:** OWASP A01:2021 *Broken Access Control*; CWE-269 *Improper Privilege Management*; CWE-640 *Weak Password Recovery*; "horizontal and vertical privilege escalation".

---

### W-04 · High · POS trusts the price and discount sent by the screen

**Where:** `backend/app/Http/Controllers/OutletPosController.php:1632` (validation `items.*.unit_price` only `min:0`), lines 1755–1790 (the price is taken from the request).

**Weakness:**
- **Price:** the server uses the unit price the browser sends. It never compares it with the item's selling price.
- **Discount:** discounts per line and per bill aren't limited.
- **Free items:** lines marked "free" or "sample" are accepted with no approval.

**Risk:** a cashier, or anyone editing the request, can sell items at any price, give unlimited discounts or mark sales as free samples. Cash shortages then look like legitimate sales.

**Fix:**
1. Take the price from the server (inventory selling price or price list). Ignore the client price, or accept it only if it matches.
2. Set a maximum discount per role (for example 5% for cashiers). Anything above needs a manager PIN on the server.
3. Require manager approval for "free" and "sample" lines, and report them daily.
4. Keep an audit trail of price overrides.

**Research:** OWASP A04:2021 *Insecure Design*; CWE-602 *Client-Side Enforcement of Server-Side Security*; CWE-840 *Business Logic Errors*; "price manipulation vulnerability".

---

### W-05 · High · Invoices trust the price and discount sent by the screen

**Where:** `backend/app/Http/Controllers/DistributionInvoiceController.php:285` and `:872` (`items.*.unit_price`, `items.*.discount`).

**Weakness:** the same as W-04, for route and distribution invoices. There is also no check of customer credit limits when issuing credit invoices.

**Risk:** sales reps can invoice below list price or give unapproved discounts. Customers can be given credit beyond what was agreed.

**Fix:**
1. Use customer or route price lists stored on the server.
2. Set discount limits by role, with approval above the limit.
3. Add a credit limit per customer, and refuse credit invoices over the limit without approval.

**Research:** CWE-602; CWE-840; "credit limit control ERP"; OWASP Business Logic testing guide (WSTG-BUSL).

---

### W-06 · High · Money records can be deleted without reversing balances or leaving a trace

**Where:**
- `MainCashTransactionController.php:175` (`destroy` deletes and never reverses balances)
- `PettyCashTransactionController.php:76`
- `AdvancePaymentController.php:256`
- `DeliveryCashTransactionController.php:76`
- `DistributionPaymentController.php:656`
- `DistributionInvoiceController.php:996`
- `LiabilityController.php:154` and `:228`

**Weakness:** these endpoints delete accounting records outright. Some, like the main account entries, don't reverse the balance the entry changed. Nothing records who deleted what.

**Risk:**
- Books stop adding up.
- Fraud can be hidden by deleting entries.
- Auditors can't rebuild the history.

This goes against the basic accounting rule that posted entries are never deleted, only reversed.

**Fix:**
1. Replace deletes with **reversing entries**: a new entry for the opposite amount, linked to the original, with a reason.
2. If a delete is really needed, use soft deletes, allow only administrators, require a reason, and record it in an audit log.
3. Lock periods once they're closed (for example after month-end), so nothing in them can change.

**Research:** "immutable ledger", "reversing journal entry", CWE-778 *Insufficient Logging*, OWASP A09:2021 *Security Logging and Monitoring Failures*, "period close accounting control".

---

### W-07 · High · Payroll can be edited and approved by the same person, even after payment

**Where:** `backend/app/Http/Controllers/Api/HR/PayrollController.php:366–392` (`update`).

**Weakness:**
- `net_salary`, `allowances` and `deductions` can be set directly instead of being calculated.
- The person who created a payroll can also approve and pay it.
- A payroll already marked **paid** can still be edited.

**Risk:** someone in HR or payroll could raise their own or a friend's net pay, approve it and mark it paid without anyone else checking. Paid records can be changed afterwards.

**Fix:**
1. Make net salary always calculated on the server from the inputs. Never accept it from the screen.
2. Require that approver ≠ creator, and payer ≠ approver.
3. Lock a payroll once it's approved. Changes after that need a new correcting payroll.
4. Record every change with old and new values.

**Research:** "segregation of duties payroll", "maker-checker control", CWE-284, OWASP A04:2021 *Insecure Design*.

---

### W-08 · High · Unescaped data in print windows (stored XSS)

**Where:**
- `frontend/app/dashboard/vehicle-loading/loads/page.tsx:1503` (`${item.name}` and other fields written into `document.write`).
- The same pattern in `frontend/app/dashboard/stock/transfers/page.tsx:521`.
- For comparison, `assets/_lib/valuationReports.ts` escapes correctly with `xml()`.

**Weakness:** item names, codes and other text typed by users are inserted as raw HTML into the print window. A name such as `<img src=x onerror=...>` becomes running code.

**Risk:** the print window runs as the ERP itself, so the injected script can read the saved login token (see W-09) and act as the user who printed. That could be an administrator. This is **stored cross-site scripting (XSS)**.

**Fix:**
1. Escape every value inserted into HTML (`&`, `<`, `>`, `"`, `'`), using one shared `escapeHtml` helper like the one the POS receipt already uses.
2. Better: build print views as React pages or server PDFs, as payslips and purchase orders already do, instead of `document.write`.
3. Add a Content Security Policy (see W-09) so injected scripts can't run.

**Research:** OWASP A03:2021 *Injection*; CWE-79 *Cross-site Scripting*; "DOM-based XSS document.write"; OWASP XSS Prevention Cheat Sheet.

---

### W-09 · High · Login token kept in browser storage, with no Content Security Policy

**Where:** `localStorage.getItem('token')` throughout the frontend; `frontend/next.config.ts` has no security headers.

**Weakness:**
- **Token storage:** the login token is stored in `localStorage`, where any script running on the page can read it.
- **No CSP:** there is no Content Security Policy to stop scripts injected through a weakness like W-08 from running.

**Risk:** a single XSS bug anywhere in the 125 screens lets an attacker copy the token and use the ERP as that user from anywhere, until the idle timeout ends.

**Fix:**
1. Move to cookie-based sign-in for the web app: Sanctum's SPA mode, with `HttpOnly`, `Secure` and `SameSite=Lax` cookies and CSRF protection. The token is then unreadable to scripts.
2. Add security headers in `next.config.ts`:
   - `Content-Security-Policy` (start with `default-src 'self'; script-src 'self'; connect-src 'self' https://<api-domain>; frame-ancestors 'self'`)
   - `X-Content-Type-Options`
   - `Referrer-Policy`
3. Keep tokens short-lived. Idle expiry is already in place; add an absolute lifetime (W-20).

**Research:** "localStorage vs HttpOnly cookie JWT", Laravel Sanctum SPA authentication, OWASP *HTML5 Security Cheat Sheet*, MDN *Content-Security-Policy*, CWE-922 *Insecure Storage of Sensitive Information*.

---

### W-10 · Medium · Any signed-in user can read data outside their job; branch separation is optional

**Where:**
- Most `index` and `show` endpoints, for example `PayrollController.php:32`, where the `branch_id` filter comes from the request and is optional.
- The access policy (`EnforceAccessPolicy`) protects changes, but only payroll reads.

**Weakness:**
- Read access is mostly not tied to role. A sales rep's login can call the API for salaries (unless HRM is locked for them), supplier balances, all customers or the main account history.
- Users linked to one branch can request other branches' data. Only valuation enforces branch separation (there's a test for it).

**Risk:** personal data, salaries, margins, customer lists and cash positions can be read by staff who don't need them, and copied out.

**Fix:**
1. Define read permissions per role and module (for example `payroll.view`, `accounts.view`). Check them in policies or the access middleware for `GET` routes too.
2. Add a branch scope: a global query scope on branch-owned models that limits non-admin users to their `branch_id`.
3. Add tests per role, like the existing valuation branch test.

**Research:** OWASP A01:2021 *Broken Access Control*; CWE-639 *Authorization Bypass Through User-Controlled Key (IDOR)*; Laravel Policies and Gates; "multi-tenant data isolation global scope".

---

### W-11 · Medium · Candidate photos are public without sign-in

**Where:** `backend/routes/web.php:12` (`/media/candidates/{candidate}/photo`).

**Weakness:** the route has no sign-in check, and candidate IDs are sequential (1, 2, 3 …).

**Risk:** anyone can download every job applicant's photo by counting through IDs. That is personal data exposure.

**Fix:**
1. Move the route behind `auth:sanctum` with an HR permission check.
2. Or serve photos through **signed, expiring URLs** (`URL::temporarySignedRoute`).

**Research:** CWE-200 *Exposure of Sensitive Information*; CWE-639; "insecure direct object reference"; Laravel signed URLs; data-protection law (Sri Lanka Personal Data Protection Act No. 9 of 2022).

---

### W-12 · Medium · CVs, employee documents and bills are stored on the public disk

**Where:**
- `CandidateController.php:86, 92, 183, 191` (CVs, photos)
- `CandidateDocumentController.php:27`
- `EmployeeDocumentController.php:27`
- `LoadExpenseController.php:62` (expense bills)

**Weakness:** these files are saved on Laravel's `public` disk. Once `php artisan storage:link` runs, which production needs for logos, anyone with the file URL can open them without signing in. Employee photos, asset files and cheque layouts already use the private disk correctly.

**Risk:** NIC copies, CVs, certificates and bills can leak if a URL is shared, logged or guessed.

**Fix:**
1. Store them on the `local` (private) disk.
2. Serve them through signed-in download endpoints that check permission, as `EmployeePhotoController` does.
3. Move existing files over once.

**Research:** CWE-552 *Files Accessible to External Parties*; CWE-200; Laravel private file storage; "secure file download controller".

---

### W-13 · Medium · Super Admin password can be guessed through the widget lock screen

**Where:** `backend/app/Http/Controllers/DashboardWidgetPermissionController.php:604–620` (`updateMe`).

**Weakness:**
- **Unlimited guessing:** when a user's widget controls are locked, they can unlock them by sending a Super Admin email and password. This check has **no rate limit and no lockout**, unlike the sign-in page.
- **Password typed into another user's session:** the Super Admin's password is entered on other users' computers.

**Risk:** any signed-in user can try passwords for the Super Admin account without limit. Shoulder-surfing or a keylogger on a staff PC exposes the Super Admin password.

**Fix:**
1. Rate-limit and lock this check the same way as sign-in.
2. Better: replace it with an approval flow. The admin approves the change from their own session, or uses a one-time code.

**Research:** CWE-307 *Improper Restriction of Excessive Authentication Attempts*; OWASP *Authentication Cheat Sheet*; "step-up authentication".

---

### W-14 · Medium · Page size not limited (data scraping and slowdowns)

**Where:**
- `AdvancePaymentController.php:82`
- `ChequeRegistryController.php:43`
- `DistributionCustomerController.php:69`
- `DistributionPaymentController.php:321` and `:342`
- `DistributionReturnController.php:59`
- `InventoryController.php:62` and `:168`
- `MainCashTransactionController.php:130`
- `OutletController.php:36`
- `OutletPosController.php:1113`
- `LeaveTypeController.php:24`

**Weakness:** `per_page` comes straight from the request. A request with `per_page=1000000` makes the server load whole tables.

**Risk:**
- **Slowdowns:** a few such requests can slow or crash the server.
- **Scraping:** they also make it easy to copy entire tables in one call.

**Fix:** clamp page sizes everywhere, for example `min(max((int) $request->input('per_page', 25), 1), 200)`, or add a small shared helper. Add a general API rate limit (for example `throttle:240,1`) for signed-in routes.

**Research:** CWE-770 *Allocation of Resources Without Limits*; OWASP API Security Top 10 API4:2023 *Unrestricted Resource Consumption*.

---

### W-15 · Medium · Internal error details sent to users

**Where:** 42 places return `$e->getMessage()` to the client, for example:
- `AttendanceController.php:263, 268, 1027, 1045`
- `CandidateController.php:246`
- `DistributionInvoiceController.php:85, 304`
- `AssistantController.php:90`
- `SystemResetController.php` (the reset error)

**Weakness:** database and system error messages, which can include SQL, table names and file paths, are shown to users.

**Risk:** this helps an attacker map the system, and it confuses normal users.

**Fix:** log the full error (`Log::error`), and return a short message with a reference ID. Return the real message only for expected validation errors. Keep `APP_DEBUG=false` in production, as the deployment guide says.

**Research:** CWE-209 *Information Exposure Through an Error Message*; OWASP A05:2021 *Security Misconfiguration*.

---

### W-16 · Medium · Balance updates not protected against simultaneous requests

**Where:**
- `ChequeRegistryController.php:287, 446, 582, 609` (balance changed with `DB::raw` and no row lock).
- Only 15 files use `lockForUpdate`. `GrnPaymentService` is a good example of doing it right.

**Weakness:** when two requests change the same balance at the same moment, both can read the old value and both succeed. This is a race condition.

**Risk:** two cheques or payments can be accepted against a balance that only covers one. A double click on "Accept" can post twice.

**Fix:**
1. Wrap every balance change in a database transaction, and lock the balance row first (`lockForUpdate`).
2. Check the balance after locking.
3. Make posting actions idempotent: refuse a second accept of the same item, and use an idempotency key for POS sales.

**Research:** CWE-362 *Race Condition*; CWE-367 *TOCTOU*; "pessimistic locking Laravel lockForUpdate"; "idempotency key API".

---

### W-17 · Medium · Negative stock hidden instead of refused

**Where:**
- `OutletPosController.php:3185–3190` (`GREATEST(qty - …, 0)`, `GREATEST(current_stock - …, 0)`)
- `DistributionInvoiceController.php:568`

**Weakness:** when more stock is taken out than exists, the result is silently set to 0. Nothing refuses the movement or records the shortage.

**Risk:**
- **Stock shortages vanish:** theft or errors don't show up on the stock reports.
- **Records stop matching:** stock figures no longer agree with sales.

**Fix:** refuse the movement when stock isn't enough. Or, if the business must allow it, record the shortage as a separate "stock variance" line for the store keeper to review. Report all variances weekly.

**Research:** CWE-840 *Business Logic Errors*; "inventory variance control"; "negative inventory policy ERP".

---

### W-18 · Medium · Attendance can be added or edited without strong control

**Where:**
- `routes/api.php:238` (`attendance/device-events`) and `AttendanceController::syncDeviceEvents`
- `AttendanceController.php:61, 97` (manual add and edit)
- The listener setting "allow any IP" (`AttendanceListen.php:351`).

**Weakness:**
- **Fake punches:** any user who can change HRM data can post punch events as if they came from the fingerprint device.
- **Untracked edits:** attendance can be edited manually, with no approval and no record of old values.
- **Open listener:** when "allow any IP" is on, the device listener accepts punches from any computer on the network.

**Risk:** attendance can be faked, and payroll is calculated from attendance, so this is payroll fraud.

**Fix:**
1. Accept device events only from the listener service, using a separate device token, and only from the configured device IP and serial number.
2. Require manager approval for manual attendance changes, with a reason. Keep the original punch, and record the change with old and new values.
3. Keep "allow any IP" off in production.

**Research:** "time and attendance fraud controls", CWE-345 *Insufficient Verification of Data Authenticity*, CWE-778.

---

### W-19 · Medium · The sign-in lockout can be used to lock others out

**Where:** `backend/app/Http/Controllers/AuthController.php` (lockout counted per email address).

**Weakness:** anyone who knows a manager's email can type a wrong password five times and lock that account for 15 minutes, and repeat it.

**Risk:** an important user, such as the accountant on payroll day, can be kept out deliberately.

**Fix:**
1. Count failures per **email and IP address**, and add a stricter limit per IP.
2. Show a CAPTCHA after a few failures instead of a hard lock.
3. Let administrators unlock an account, and email the account owner when it's locked.

**Research:** OWASP *Blocking Brute Force Attacks*; CWE-645 *Overly Restrictive Account Lockout*; "progressive delay login".

---

### W-20 · Medium · Sessions not ended after a password change; no maximum session length

**Where:** `EmployeeController::resetPassword`; Sanctum `expiration = null` (only the idle timeout applies).

**Weakness:** changing or resetting a password doesn't end existing sessions. A session that stays active is never forced to sign in again.

**Risk:** a stolen token keeps working after the victim changes their password.

**Fix:** delete all tokens on a password change or reset. Set an absolute lifetime, for example `sanctum.expiration = 720` minutes (12 hours). Add "sign out of all devices" for users.

**Research:** OWASP *Session Management Cheat Sheet*; CWE-613 *Insufficient Session Expiration*.

---

### W-21 · Low · Whole request copied into records (mass assignment)

**Where:**
- `VehicleController.php:47, 89`
- `EmployeeAllowanceDeductionController.php:80`
- `PermissionController.php:31, 52` (admin-only now)

**Weakness:** `create($request->all())` and `update($request->all())` copy every field sent. The models' `$fillable` lists limit this today. Any future column added to `$fillable` becomes writable from the screen, though. On allowances, `employee_id` can be changed, which moves a deduction to another employee.

**Fix:** always use `$request->validate([...])`, and save only the validated fields. Keep `$fillable` short.

**Research:** CWE-915 *Mass Assignment*; OWASP API Security API3:2023 *Broken Object Property Level Authorization*.

---

### W-22 · Low · Spreadsheet formula injection in CSV exports

**Where:** `vehicle-loading/loads/page.tsx:1574` and `stock/transfers/page.tsx:570` (`escapeCsv` only adds quotes).

**Weakness:** text starting with `=`, `+`, `-` or `@`, such as an item name `=HYPERLINK(...)`, is exported unchanged. Excel runs it as a formula.

**Risk:** someone opening the export in Excel can be tricked into running a formula that sends data out.

**Fix:** put a single quote (`'`) in front of any cell that starts with `= + - @` or a tab character, in one shared export helper.

**Research:** CWE-1236 *CSV Injection*; OWASP *CSV Injection*.

---

### W-23 · Low · Uploads accept Office files and aren't scanned

**Where:**
- `CandidateController.php:69` (doc, docx)
- `CandidateDocumentController.php:23`
- `EmployeeDocumentController.php:23`
- `AssetController.php:648` (doc, docx, xls, xlsx)

**Weakness:** Office files can carry macros or exploits, and nothing checks uploads for malware. File types are checked, which is good.

**Fix:** accept PDF and images only where possible. Scan uploads with ClamAV, or a scanning service. Keep files private (W-12) and serve them with `Content-Disposition: attachment`.

**Research:** OWASP *File Upload Cheat Sheet*; CWE-434 *Unrestricted Upload of File with Dangerous Type*; ClamAV with Laravel.

---

### W-24 · Low · AI assistant: cost abuse and data sent outside

**Where:** `backend/app/Http/Controllers/AssistantController.php`; route `assistant/query`.

**Weakness:**
- **No limit:** any signed-in user can send unlimited prompts, which costs money per request.
- **Data leaves the company:** prompts may contain business or personal data and go to an external provider.
- **Prompt injection:** if the assistant is later given ERP data, crafted text could steer it.

**Fix:** rate-limit per user (for example `throttle:20,1`) and set a monthly budget cap. Make the assistant opt-in by role. Tell users not to paste personal data. Never let the assistant run actions directly.

**Research:** OWASP Top 10 for LLM Applications (LLM01 *Prompt Injection*, LLM06 *Sensitive Information Disclosure*, LLM10 *Unbounded Consumption*).

---

### W-25 · Low · No general audit log

**Where:** the whole system. Some modules record who approved what, for example payroll, GRN payments and valuation, but edits and deletes are generally not logged.

**Weakness:** there's no single record of who changed which record, when, and from what to what.

**Risk:** fraud or mistakes can't be traced. Investigations depend on memory.

**Fix:** add an activity log (for example `spatie/laravel-activitylog`) on money, stock, payroll, attendance, user and role models, with old and new values, user, IP and time. Make it read-only, and keep it at least 7 years for financial records.

**Research:** OWASP A09:2021 *Security Logging and Monitoring Failures*; CWE-778; "audit trail requirements accounting".

---

### W-26 · Low · CORS falls back to "allow all" when not configured

**Where:** `backend/config/cors.php` (empty `CORS_ALLOWED_ORIGINS` means `*`).

**Weakness:** if the production `.env` forgets `CORS_ALLOWED_ORIGINS`, any website can call the API from a browser.

**Fix:** when `APP_ENV=production`, refuse to fall back to `*`. Use only the configured addresses, or fail at startup with a clear message.

**Research:** OWASP *CORS misconfiguration*; CWE-942 *Permissive Cross-domain Policy*.

---

### W-27 · Low · Old database dumps still in the Git history

**Where:** 5 earlier commits contain `.sql` dumps. They're now untracked and ignored, but still in the history.

**Risk:** anyone with access to the repository, now or later, can recover business data and password hashes.

**Fix:** rewrite the history (`git filter-repo --path-glob '*.sql' --invert-paths`) or start a clean private repository. Then reset all passwords, as in the deployment guide, section 2.

**Research:** "remove sensitive data from git history", GitHub *Removing sensitive data from a repository*, CWE-538.

---

### W-28 · Low · GRN payment approval: same person can raise and approve; store check is only a warning

**Where:** `backend/app/Services/Purchasing/GrnPaymentService.php` (`approve`).

**Weakness:**
- **Same person both steps:** someone with an Accounts role can raise a payment and approve it themselves.
- **Store check is only a warning:** payment can be approved before the store has accepted the goods.

**Risk:** a single person could pay a supplier without a second check, or pay for goods not yet confirmed as received.

**Fix:**
1. Refuse approval when `requested_by` is the approver (maker-checker), except for administrators.
2. Optionally block approval until the GRN is store-accepted. That is a "three-way match" of PO, GRN and invoice.

**Research:** "maker-checker principle", "three-way match accounts payable", "segregation of duties".

---

## 5. Fix plan

| Priority | When | Items | Effort (indicative) |
|---|---|---|---|
| 1 | Before go-live | W-01 (update libraries), W-02 (offline sign-in), W-03 (password reset), W-08 (XSS in print windows), W-27 (Git history) | 3–5 days |
| 2 | Before go-live | W-04, W-05 (server prices and discount limits), W-06 (no deletes; reversing entries), W-07 (payroll separation) | 1–2 weeks |
| 3 | During the pilot | W-09 (cookie sign-in and CSP), W-10 (read permissions and branch scope), W-11, W-12 (private files), W-13, W-16 (locking), W-18 (attendance) | 2–3 weeks |
| 4 | During the pilot | W-14, W-15, W-17, W-19, W-20 | 3–5 days |
| 5 | Ongoing | W-21 – W-26, W-28; a professional penetration test before scaling to more branches | As planned |

For each fix: add an automated test that proves it, following the pattern in `backend/tests/Feature/SecurityHardeningTest.php`.

---

## 6. Module checklist

✔ = good; ⚠ = weakness listed above; — = not applicable.

| Check | Sign-in | HRM / Payroll | Production | Purchasing | Stock | Distribution | Outlets / POS | Accounts | Assets | Admin |
|---|---|---|---|---|---|---|---|---|---|---|
| Requires sign-in | ✔ | ✔ (⚠ W-11 photos) | ✔ | ✔ | ✔ | ✔ | ✔ (⚠ W-02 offline) | ✔ | ✔ | ✔ |
| Server-side role rules for changes | ✔ | ⚠ W-03 | ✔ module lock | ✔ module lock | ✔ module lock | ✔ module lock | ✔ module lock | ✔ accounts roles | ✔ module lock | ✔ admin only |
| Server-side role rules for reading | — | ⚠ W-10 | ⚠ W-10 | ⚠ W-10 | ⚠ W-10 | ⚠ W-10 | ✔ per outlet | ⚠ W-10 | ⚠ W-10 | ✔ |
| Input validation | ✔ | ✔ (⚠ W-07) | ✔ | ✔ | ✔ | ⚠ W-05 | ⚠ W-04 | ✔ | ✔ | ✔ (⚠ W-21) |
| SQL injection | ✔ none found | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Files private | — | ⚠ W-12 | — | — | — | ⚠ W-12 | — | ✔ | ✔ | ✔ |
| History kept (no hard delete) | — | ⚠ W-07 | ✔ archived | ✔ | ⚠ W-17 | ⚠ W-06 | ⚠ W-17 | ⚠ W-06 | ✔ | ⚠ W-25 |
| Separation of duties | — | ⚠ W-07 | ✔ | ✔ store acceptance | ✔ | ⚠ W-05 | ⚠ W-04 | ⚠ W-28 | ✔ valuation | ✔ |
| Protection from simultaneous requests | — | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ⚠ W-16 | ✔ | ✔ |
| Output escaping (XSS) | ✔ | ✔ | ✔ | ✔ | ⚠ W-08 | ✔ | ✔ | ✔ | ✔ | ✔ |

SQL injection: the raw SQL found uses fixed column names or numbers cast to `float`/`int` (for example `ChequeRegistryController`, `OutletPosController`, `PackagingManagementController`), so no injection was found. Keep using bound parameters for any new raw query.

---

## 7. Already fixed (December 2026 hardening)

For reference. Each item is covered by an automated test in `SecurityHardeningTest.php`.

| Item | Status |
|---|---|
| Public user list `GET /api/users` | Removed |
| Public sign-up `POST /api/register` | Removed |
| Unlimited password guessing | 20/min per IP and an account lockout from Security settings |
| Sessions never expiring | Idle timeout from Security settings |
| Strong password setting not enforced | Enforced on employee, outlet user and password reset |
| Any user could create or assign roles, including admin | Admin only; no admin-named roles or designations by non-admins |
| Anyone could approve GRN payments or edit company balances | Accounts and management roles or admin only |
| Hidden modules reachable through the API | Writes and payroll reads blocked when the admin locks a module |
| CORS open to all | Configurable allow-list (see W-26 for the fallback) |
| SQL backups tracked in Git | Untracked and ignored (see W-27 for the history) |
| Tests could hit the live database | Tests stop themselves |
| No security headers on the API | nosniff, frame protection, referrer and permissions policy, HSTS over HTTPS |

---

*Ceylone ERP · SoftCode LK (Pvt) Ltd · 070 293 2000. This assessment reflects the code as reviewed on 1 December 2026. Re-test after each fix and before each major release.*
