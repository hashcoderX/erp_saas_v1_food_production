# Ceylon ERP — Project Report

| | |
|---|---|
| **Document** | Project overview, evaluation and status report |
| **Version** | 1.2 — adds the new outlet POS and the SaaraAI assistant |
| **Date** | 8 December 2026 |
| **Prepared by** | Project Manager, SoftCode LK (Pvt) Ltd |
| **Status** | Hardened for production; ready for a supervised pilot once the deployment checklist is complete |

---

## 1. Author and ownership

| Role | Name / organisation | Contact |
|---|---|---|
| Lead developer and project owner | Sudharma Hewavitharana | Through SoftCode LK |
| Development company | SoftCode LK (Pvt) Ltd | 070 293 2000 |
| Product | Ceylon ERP | — |
| First client deployment | A food production and distribution business (sweets and bakery) | — |
| Source control | Git repository on GitHub (`erp_saas_v1_food_production`, branch `main`), 53 commits from 1 March 2026 to date | — |

Every printed document the system produces (payslips, purchase orders, delivery orders, invoices) carries the company header and the developer footer *"SoftCode LK (Pvt) Ltd · 070 293 2000"*.

---

## 2. Executive summary

Ceylon ERP is a web-based system that runs the whole business of a sweets and bakery manufacturer in one place: buying raw materials, receiving and storing them, producing goods from recipes, packing, selling through delivery vehicles and outlets, collecting money, paying staff and keeping the accounts.

It replaces separate spreadsheets, paper books and single-purpose tools with one database, so a number entered once (a GRN, a sale, an attendance punch) flows to stock, accounts and reports without being typed again.

**Where the project stands**

- **Scope is broad and functional.** 20 business areas, 137 screens, about 540 API endpoints and 199 database migrations.
- **New outlet POS.** The outlet counter is now a full point-of-sale app (section 4.5):
  - touch and keyboard sale screens, table bills and kitchen tickets
  - cashier logins per counter, receiving stock and returns to the factory
  - outlet expenses, and its own profit and loss and balance sheet
  - more than 30 reports
  
  The ERP sees the same figures for each outlet.
- **New AI assistant (SaaraAI).** A chat assistant on Anthropic's Claude (section 4.10):
  - answers questions about how the system works
  - looks up the company's live records, with each user seeing only what their own screens allow
  - drafts documents and maps processes
  
  It replaces the earlier OpenAI-based helper.
- **Business controls have been strengthened recently.** Stock only rises when the store keeper accepts a GRN. Supplier payments only leave the bank after Accounts approves them. Recipes and plans used in production can't be deleted.
- **Security hardening is done in code.** All critical and high findings from the 1 December review are fixed (section 10). The public user list and sign-up are removed. Sign-in is rate-limited and locks after repeated wrong passwords. Idle sessions expire. Role and money rules are enforced on the server. Database backups are no longer tracked in Git.
- **Two items remain before go-live, and they are operational, not code:** remove the old backups from the Git history, and complete the deployment checklist in [production-deployment.md](production-deployment.md) (HTTPS, production `.env`, password reset for all users).
- **Automated tests: 124 pass.** They now cover the outlet POS (sales, setup and the POS app), the AI assistant and its access rules, GRN without a PO and the general ledger, as well as valuation and security. Payroll and route sales are still checked by scripted scenario tests rather than automated ones.

**Recommendation:** complete the deployment checklist, then run a supervised pilot of 4 to 6 weeks with real data. Add automated tests for money and stock flows during the pilot, before full roll-out.

---

## 3. Project overview

### 3.1 The business problem

A food manufacturer that also distributes its own goods has money and stock moving through many hands:

- Purchasing orders ingredients, and the store receives them.
- Production turns ingredients into products using recipes.
- Packing turns bulk product into sellable packs.
- Vehicles carry stock out, sell on routes and bring cash, cheques and returns back.
- Outlets sell over the counter.
- Accounts pays suppliers and staff and must know the true cash position every day.

Without one system, each step keeps its own records, and the gaps between them are where stock goes missing, payments are duplicated and month-end takes days.

### 3.2 What the system is

| Item | Description |
|---|---|
| Type | Web ERP (enterprise resource planning) for small and medium manufacturers and distributors |
| Users | Directors, accountants, HR, store keepers, production managers, sales reps, drivers, outlet managers and outlet cashiers (each cashier with their own login) |
| Access | Any browser on the office network or internet. The outlet POS installs as an app (PWA), opens from the outlet's own link, and doesn't save a bill twice if the connection drops while saving |
| Companies | Several companies or branches, each with its own cash, bank and cheque balances |
| Language and currency | English interface, LKR by default, with country and currency set per company |

### 3.3 Size of the system

| Measure | Count |
|---|---|
| Business areas (sidebar sections) | 20 |
| Screens (pages) | 137 |
| API routes | about 540 |
| Database tables / migrations | about 120 tables, 199 migrations |
| Data models | 99 |
| Frontend code | about 139,000 lines (TypeScript/React) |
| Backend code | about 53,000 lines (PHP/Laravel) |

---

## 4. Features

### 4.1 Purchasing and stores

- **Suppliers:** profiles, active or inactive status (inactive suppliers can't be put on new orders), and a supplier summary of orders, GRNs, returns and amount owed.
- **Purchase orders:**
  - Item table with type-to-search items and new items created on the fly.
  - Editing with protection for lines already received.
  - Printing on A4, A5, Letter or dot-matrix paper.
- **GRN (goods received note):** a three-step form with received, accepted and rejected quantities, purchase and sell prices, expiry dates and quality status.
- **Store acceptance (Stock › Goods in):** a GRN raises stock only when the store keeper accepts it. The store can reject it back to purchasing, and quantities lock once the GRN is accepted.
- **Supplier payments:** see 4.6.

### 4.2 Stock

- Inventory items, categories and stock levels with minimum and maximum limits.
- Raw-material and finished-goods views, transfers to outlets and stock reports.
- **Valuation:** book value, snapshots, adjustments that need approval, and an audit log.

### 4.3 Production

- **Base products and recipes (BOM):**
  - Ingredients per batch, with versions.
  - A calculator that works out materials for any quantity and checks them against stock.
  - Recipes already used in production are archived, never deleted.
- **Production planning:** plans by date, shift and priority, with a live material check. A plan can't be deleted once production has run against it.
- **Execution:** production runs that consume materials and record output.
- **Quality control, packaging and labels:** QC inspections, packaging batches with packing materials used, and barcode and QR labels.

### 4.4 Distribution and sales

- **Customers and routes:** customers, routes, vehicles and drivers.
- **Vehicle loading:** loads, load items, load routes and load expenses with bill attachments.
- **Selling:** delivery orders (DO) with preview and print, and invoices created from DOs.
- **Payments:** cash, cheque, bank transfer and credit, with credit bill confirmation.
- **Returns and exchanges.**
- **Tracking and targets:** live location of reps on the road, and sales targets by product and area.
- **Delivery cash:** cash handover at the end of a delivery, accepted into the main account.

### 4.5 Outlets (point of sale)

The outlet POS is a separate app at `/outlet-pos` for the people who work at an outlet. It can be installed on the counter machine (PWA). The ERP manages the outlets, and looks at each one with the same figures the outlet sees.

**Setting up an outlet (in the ERP)**

- **Outlets** can be company-owned or franchise. A franchise has its own discount, payment terms and credit days.
- **Each outlet has a POS link.** The link opens the outlet's sign-in page directly.
- **Cashiers and counters:**
  - Every cashier has their own login (role `outlet_user`), which reaches the POS only.
  - Each cashier is tied to a counter with its hardware:
    - Device: dual screen, touch, computer, tablet or mobile. The device sets how the sale screen is laid out.
    - Screen size.
    - Receipt paper: 58 mm, 80 mm, A4 or A5.
    - Printer connection: USB, Bluetooth or network.
    - Barcode scanner, cash drawer and weighing scale.
- **Outlet overview (Outlets › Overview):** the outlet's details, team, sales, stock, cash, expenses, returns and waste, using the same report code as the POS.

**Selling (New sale)**

- **Two sale screens:**
  - A touch screen with item tiles.
  - A keyboard screen for fast entry with a barcode scanner.
- **Prices always come from the system,** never from the screen.
- **Discounts:** cashiers can give a discount up to the company's limit (Settings › sales policy); a manager can give more.
- **Payment:** cash, card, or split between them. Only the cash part goes into the drawer.
- **Credit:** anything left unpaid is credit, allowed only for a loyalty customer.
- **Order types:** dine-in, takeaway and delivery. Free items and samples are recorded separately, not as sales.
- **Table bills:**
  - A bill stays open for a table, with several "send to kitchen" rounds and a kitchen ticket (KOT) for each.
  - Served items leave stock at once, so another counter can't sell the last portion.
  - Removing an item needs a reason and is kept on the bill as void.
- **Safe saving:** each bill carries a reference from the counter, so a bill sent twice after a connection drop is saved only once.

**Running the outlet**

- **Bills:** every bill, filtered by day, payment, order type, cashier or amount, and reprinted in full.
- **Cash drawer:**
  - The day opens with a float.
  - A running balance follows each cash sale, expense and handover.
  - At closing, the cash count shows whether the drawer is over or short.
  - Takings are handed to the main account, where Accounts accepts them.
- **Expenses:**
  - Running costs such as rent, electricity, water, cleaning and repairs.
  - Each is paid from the drawer, the bank, or by head office.
  - Rent and monthly bills record the month they are for, so a missed or doubled month stands out.
  - Mistakes are voided with a reason; nothing is deleted.
- **Receiving stock:** stock sent from the factory waits until the outlet counts it in. Anything short is noted for the factory, or the whole delivery can be sent back.
- **Returns to the factory:**
  - Unsold, expired or damaged goods leave the outlet's stock as soon as they are sent.
  - The factory counts them in (Stock › Outlet returns) and records what was wasted.
  - A return can be cancelled until the factory receives it.
- **Customers:** loyalty customers with spending, visits, points and credit owed, worked out from their bills.
- **Counters and cashiers:**
  - Everyone can see who works where, and how each cashier sold.
  - Only the outlet manager can add cashiers, reset passwords, or switch a cashier off or sign them out.

**Outlet reports** (any period up to a year, with the same filters throughout)

| Group | Reports |
|---|---|
| Sales | Overview against the previous period, daily, items, categories, busy hours and days, cashiers, payments and order types |
| Stock | On hand with days of cover, movement (opening + received − sold − returned = closing), received, returns, reorder suggestions, slow movers |
| Cash and expenses | Overview, daily, drawer cash-ups, expenses by category, monthly bills, cash handovers |
| Returns and waste | Overview, returns, waste at cost and sell price, per-item return and waste rates, short or refused deliveries, voids and free items |
| Profit and loss | Net sales − cost of sales = gross profit, then stock losses, free items, cash over or short and running expenses, ending in net profit |
| Balance sheet | What the outlet holds (drawer cash, cash in transit, stock, customer credit) and, for a franchise on credit, what it owes the company |

Cost of sales uses the factory cost for a company-owned outlet. For a franchise it uses the price the franchise paid: the sell price less its discount.

### 4.6 Accounts

- **Main account:** cash, bank and cheque balances per company and per bank account. The posting panel handles cash in, transfers and withdrawals.
- **Acceptance pending transactions.** Money moves only after acceptance for:
  - Outlet day-close takings (money in).
  - Delivery cash (money in).
  - Distribution bank transfers (money in).
  - GRN supplier payments (money out). The approval screen shows the balance before and after, and the entry it posts: *Dr Accounts payable / Cr Cash, Bank or Cheques*.
- **Books and registers:**
  - Cash book, petty cash and advance payments.
  - Cheque registry and cheque printing with custom layouts.
  - GRN payment control.
  - Liabilities and instalments.
- **Assets:** register, depreciation, revaluation, transfers, maintenance, verification and disposal.
- **Financial reports:** income, profit and loss, balance sheet, delivery-cash account and petty-cash account.

### 4.7 Human resources and payroll

- **Employees:**
  - Full profile with photo upload and lightbox view.
  - Reporting line, commission and type-to-search fields.
  - An attendance calendar heat-map.
- **Organisation:** departments (a default list of about 160 with categories) and designations.
- **Working time:** fixed hours, fixed shift, rotating shift (for example 6–2, 2–10, 10–6), flexible and part-time arrangements.
- **Attendance:** a biometric device listener that marks IN and OUT live from fingerprint punches.
- **Leave:** leave types and requests with section-head and HR approval.
- **Payroll:**
  - Pay rules with a late grace period, calculated from each employee's own schedule.
  - Allowances and deductions.
  - An approve, then pay workflow that records who did each step.
  - Single and bulk payslip printing on A4, A5, Letter or dot-matrix paper.
- **Recruitment:** candidates with documents, education, experience and interviews.

### 4.8 Administration

- **Companies and branches:** company profiles, logos and branch performance snapshots by period or date range.
- **Roles and permissions:** dashboard widgets that can be shown or hidden per user.
- **Security settings page:** see 10.3 for what is enforced today.
- **System settings:** turn the system on or off for non-admins, maintenance tasks and backup and restore.
- **Data reset:** reset by section (HRM, Production, Purchasing, Stock, Distribution, Outlets, Accounts, Assets) with automatic dependency checks, or reset everything.
- **Terms of use:** acceptance is recorded per user.
- **AI assistant:** see 4.10.

### 4.9 Reports

More than 40 report screens across accounting, distribution, HRM, production, purchasing, stock and vehicle loading, plus per-module summary reports. The outlet POS adds more than 30 reports of its own (see 4.5).

### 4.10 AI assistant (SaaraAI)

SaaraAI is a chat assistant in the sidebar (Assistant). It runs on Anthropic's Claude (Haiku 5.5, the lowest-cost model) and is called from the server, so the API key never reaches the browser.

**What it does**

- **Chat:**
  - A real conversation: follow-up questions use the earlier messages.
  - The chat stays in the browser tab until "New chat".
- **Answers about the company's own records.** It can read, but never change, live data from every module:

  | Area | What it can look up |
  |---|---|
  | HR | Employees, attendance, leaves, payroll |
  | Purchasing and stock | Stock items, suppliers, purchase orders, GRNs |
  | Sales and operations | Outlet sales, distribution customers and invoices, production |
  | Accounts and assets | Cash and bank balances, assets and liabilities |

  For example: "Who hasn't marked attendance today?" or "What do we owe suppliers?" Each reply shows which records it checked.
- **Knows how the system works.** A guide to the HRM module is built in: menu paths, payroll formulas, leave approval and statutory deadlines. Guides for other modules can be added as text files without code changes.
- **Four modes:**
  - Help.
  - Document: drafts such as SOPs.
  - Graph: a process flowchart.
  - Detail finder: the key checks and risks.

**Controls**

- **Each user sees only what their own screens allow:**
  - Administrators see everything.
  - Outlet POS logins get no records.
  - A module the administrator has hidden and locked for a user is hidden from the assistant too.
  - Non-admins see HR records for their own branch only.
  - Payroll is limited to HR, managers and administrators.
- **Personal fields are never sent:** NIC numbers, bank account numbers and passwords. Employee lookups leave out salary.
- **Limits:**
  - Each user can ask 10 questions a minute and 300 a day.
  - Each lookup returns at most 50 rows, but totals still cover everything that matched.
- **Errors and logs:**
  - Errors show a plain message.
  - The log records only the type of failure, never the question or the key.
- **Cost:**
  - The fixed instructions and guides are cached, so repeat questions cost about a tenth for that part.
  - A typical question costs a fraction of a cent.
- **Switching it off:** leave `ANTHROPIC_API_KEY` empty.

---

## 5. Advantages

1. **One source of truth.** A GRN, a sale or a punch is entered once and flows to stock, accounts and reports.
2. **Built-in controls that match how the business really works:**
   - The store keeper controls stock in and out.
   - Accounts approves money out.
   - Outlets and drivers hand over cash that must be accepted.
   - People who raise a payment are not the people who release it.
3. **Accounting-aware design.**
   - Supplier debt is recorded when goods arrive.
   - Payments post a proper double entry.
   - Records used in production or paid for can't be deleted. They are archived instead, so the history stays complete.
4. **Fits local practice.**
   - LKR, dot-matrix printing for payslips and orders, and cheque printing and registers.
   - Customer cheques used to pay suppliers.
   - Rotating factory shifts and biometric attendance.
5. **Covers the full chain.** Most small ERPs stop at accounts and inventory. This one also covers recipes, production, packing, vehicle loading, route sales and outlet POS.
6. **No licence fees per user.** It is built on open-source technology, and the business owns the code and the data.
7. **Modern, consistent interface.**
   - A calm design system across modules.
   - Every table row opens a detail view, and results appear in clear message boxes.
   - The interface reads in plain language rather than system codes.
8. **Works on ordinary hardware.** It runs on a single PC with XAMPP or on any PHP and MySQL server. The POS works as an installed app and adapts to each counter's device, from a dual-screen till to a phone.
9. **A full outlet business, not just a till.** Each outlet runs its own sales, stock, cash, expenses and returns, and has its own profit and loss. Head office sees the same numbers.
10. **Answers in plain language.** Managers can ask SaaraAI about live records ("who is absent today?", "what do we owe suppliers?") instead of opening several reports. It applies the same access rules as the screens.

---

## 6. How the system improves the business

| Area | Before (typical manual process) | With the ERP | Expected benefit |
|---|---|---|---|
| Ingredient buying | Orders by phone and paper; no link to stock | PO → GRN → store acceptance → stock | Fewer missing deliveries; buying based on real stock and recipe needs |
| Stock accuracy | Counted at month-end; differences unexplained | Stock moves only through accepted GRNs, production runs, loads and sales | Shrinkage becomes visible within days, not months |
| Production cost | Estimated | Recipes with quantities per batch; materials worked out per run | Real cost per batch; better pricing decisions |
| Wastage | Not measured | QC, wastage and scrap reports | Targets for reducing waste |
| Route sales | Driver books reconciled by hand | Loads, invoices, returns and cash handover tied to each load | Faster settlement; fewer cash differences |
| Supplier payments | Paid from memory or files; risk of paying twice | Payment raised → approved → posted; supplier balance always current | No double payments; clear amounts owed |
| Cash position | Known at month-end | Live cash, bank and cheque balances per company | Daily decisions on spending and collection |
| Payroll | Spreadsheet, fixed 30-day month | Calculated from each person's schedule and real attendance | Fair, explainable pay; less HR time |
| Outlet counter | Cash register and a notebook; stock and takings checked at month-end | POS with per-cashier logins, drawer counts, receiving, returns and expenses | Over/short known daily; each outlet's real profit known |
| Outlet returns and waste | Returns counted by eye; waste not valued | Returns leave outlet stock when sent; the factory counts them in and records waste | Waste is valued and traced per item and per outlet |
| Management view | Reports assembled by hand | 40+ ERP reports, 30+ outlet reports and branch snapshots on demand | Decisions on current data |
| Finding information | Ask someone, or search several screens | Ask SaaraAI in plain language; it looks up the live records | Faster answers; less time spent learning screens |

**How to get the most value.** These are recommendations for the business, not features.

1. **Make the system the only record.** Stop parallel spreadsheets after the pilot. Value comes from everything being in one place.
2. **Assign roles strictly.**
   - Store keeper: Goods in.
   - Accountant: approvals.
   - Production manager: plans and runs.
   - Each person uses their own login.
3. **Review weekly:**
   - Stock differences.
   - Wastage report.
   - Pending approvals.
   - Supplier outstanding.
   - Route collection.
4. **Keep recipes and prices current.** Production costing is only as good as the recipes.
5. **Use attendance and payroll together.** Set each employee's work schedule, so lateness and overtime are calculated rather than argued.

---

## 7. Disadvantages and current limitations

| # | Limitation | Impact | Suggested action |
|---|---|---|---|
| 1 | Two-factor sign-in and password expiry not built yet (other security gaps are fixed, see section 10) | Sign-in relies on password plus lockout | Add two-factor sign-in in a later release |
| 2 | Automated tests (124) cover the outlet POS, the assistant, valuation, security, GRN without a PO and the ledger, but not yet GRN payments, payroll or route sales | Changes to those flows could break without anyone noticing | Add feature tests for GRN payments, payroll and distribution |
| 3 | Server rules lock admin actions, money actions and locked modules, but data in other modules can still be *read* by any signed-in user (except payroll for locked users) | A signed-in user could read data outside their job through the API | Define read permissions per role and extend the access policy |
| 4 | Balances stored as running totals, not calculated from a full general ledger | Totals can drift if an edit bypasses the normal flow; there is no trial balance or chart of accounts | Move to a double-entry ledger table with a chart of accounts over time |
| 5 | Some modules use older screens and colours | Inconsistent feel; lint reports 284 errors (mostly loose typing) | Continue the redesign module by module; fix lint errors |
| 6 | Single-server design | No high availability; backup and restore are manual | Scheduled off-site backups; staging server |
| 7 | No tax engine (VAT/SSCL), e-invoicing or bank feeds | Tax returns prepared outside the system | Add a tax module when needed |
| 8 | The AI assistant depends on an external paid service (Anthropic Claude). The records it looks up are sent to that service to write the answer | Small running cost; company data such as names, sales and balances leaves the server (NIC, bank account numbers and passwords never do) | Review Anthropic's data terms; set a monthly spend limit in the Anthropic console; leave the key empty to switch it off |
| 8a | The assistant can give a wrong answer, like any AI | A user might act on a mistaken figure or step | It only reports what its lookups return, and each reply shows what it checked; confirm important figures on the screen before acting |
| 8b | Approved leave is not yet linked to attendance or payroll | A day on approved paid leave counts as not worked unless attendance is marked | Mark attendance for leave days for now; link approved paid leave to payroll in a later release |
| 9 | English only | Some floor staff may prefer Sinhala or Tamil | Add translations for POS, driver and attendance screens |
| 10 | Knowledge held by a small team | Risk if key people are unavailable | Keep these docs current; add an admin guide and a user guide |

---

## 8. Comparison with related systems

The comparison is qualitative and based on publicly known product scope. It doesn't quote prices, which change often.

| Capability | **Ceylon ERP** | Odoo (Community/Enterprise) | ERPNext | SAP Business One | QuickBooks / Zoho Books |
|---|---|---|---|---|---|
| Accounting and banking | Running balances, approvals, cheques; no full general ledger yet | Full double-entry general ledger | Full double-entry general ledger | Full general ledger | Strong accounting |
| Recipes / BOM and production | Yes, food-oriented (batches, QC, packing) | Yes (Manufacturing app) | Yes | Yes | Limited or none |
| Route sales, vehicle loading and cash handover | **Built in, local style** | Needs add-ons or customisation | Needs customisation | Partner add-ons | No |
| Outlet POS | Yes (PWA): touch and keyboard screens, table bills, per-counter hardware, outlet profit and loss | Yes | Yes | Add-on | Limited |
| AI assistant over live company data | Yes (Claude), using the same access rules as the screens | Varies by version and edition | Varies; often add-ons | Varies by version | Varies by plan |
| HR, shifts, biometric and payroll | Yes, local rules and devices | Yes (payroll by localisation) | Yes | Add-ons | Payroll in some regions |
| Dot-matrix and cheque printing | **Yes** | Customisation | Customisation | Customisation | No |
| Fit to Sri Lankan SME practice | **High (built for it)** | Medium (needs a partner) | Medium | Medium | Low–medium |
| Licence cost | None (owned code) | Free Community; Enterprise per user | Free open source; paid hosting optional | High per user | Monthly subscription |
| Ecosystem, updates and support | Small (one vendor) | Very large | Large | Large partner network | Large |
| Maturity, testing and security certification | Early | Mature | Mature | Mature | Mature |

**Reading the comparison**

- **Strengths:** Ceylon ERP's advantage is fit. Route distribution, food production, local printing and cheques are built in rather than configured, and there is no per-user licence.
- **Weaknesses:** its gaps are depth and maturity: no full general ledger, few automated tests, a small support base and outstanding security work.
- **Main alternatives:** Odoo or ERPNext would give a mature general ledger and ecosystem but need significant local customisation for route sales, cash handover and dot-matrix documents.
- **Recommended direction:** continue with Ceylon ERP, close the gaps in section 11, and consider adding a proper general ledger rather than migrating.

---

## 9. Technical details

### 9.1 Architecture

```
 Browser (ERP)  /  installed outlet POS app (PWA, /outlet-pos)
            │  HTTPS, JSON, Bearer token
            ▼
 Next.js 16 frontend (React 19, TypeScript, Tailwind 4)
            │  axios → /api/*
            ▼
 Laravel 12 REST API (PHP 8.2+, tested on 8.5)
   ├─ Controllers (per module;      ├─ Services (payroll, payslip PDF, PO PDF,
   │   OutletPos* for the POS app)  │   GRN payments, section reset, valuation,
   ├─ Sanctum token authentication  │   ledger, assistant: ClaudeAssistant + ErpTools)
   └─ Eloquent models (99)          └─ dompdf for printable documents
            │
            ▼
 MySQL / MariaDB (about 120 tables)
            │
 Local disk: private (employee photos, asset files, cheque layouts)
             public  (logos, candidate CVs, load-expense bills)

 Side services: biometric punch listener (ZKTeco-style devices)
               Anthropic Claude API (assistant, optional; called from the server only)
```

### 9.2 Technology stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16.0.7 (App Router), React 19.2, TypeScript 5, Tailwind CSS 4, next-pwa, axios, jsPDF, JsBarcode, qrcode |
| Backend | Laravel 12, PHP ^8.2, Laravel Sanctum 4 (API tokens), barryvdh/laravel-dompdf 3, Anthropic PHP SDK (`anthropic-ai/sdk`) with Guzzle 7 |
| AI | Claude Haiku 5.5 (`claude-haiku-5-5`): structured JSON answers, prompt caching, read-only tool use for data lookups |
| Database | MySQL / MariaDB (XAMPP in development); SQLite in memory for tests |
| PDF documents | dompdf with DejaVu Sans, DejaVu Sans Mono for dot-matrix, font subsetting (about 25 KB per page) |
| Paper sizes | A4, A5, Letter, dot-matrix 9.5 × 11 in |
| Development tools | Composer, npm, PHPUnit 11, Laravel Pint, ESLint 9 |
| Hosting | XAMPP on Windows (development); any Linux server with PHP-FPM, Nginx or Apache and MySQL for production |

### 9.3 Main design rules in the code

- **Money moves only through approval services.** For example, `GrnPaymentService` raises, approves and rejects supplier payments, locks rows and checks balances.
- **Deletes respect history.**
  - Recipes used in production are archived.
  - GRNs with approved payments can't be deleted.
  - Purchase order lines already received can't be removed.
- **Store workflow.** A GRN has a store status of `pending`, `accepted` or `rejected`. Batch queries, recipe stock checks and reports count accepted GRNs only.
- **Section reset follows foreign keys.** The reset reads the database's foreign keys before deleting. Linked sections are added and explained, and the whole reset runs in one transaction.
- **One set of outlet figures.** The ERP's outlet overview runs the same report code as the outlet's POS, so head office and the outlet can't disagree.
- **The POS trusts the server, not the screen.** Prices, discount limits, credit rules and stock are checked on the server for every bill.
- **The assistant reads through a fixed list of lookups.** It never runs free-form database queries. Every lookup checks the user's access first, and the list it is offered contains only the lookups that user may make.

### 9.4 Deployment notes

1. Backend: `composer install`, set `.env` (database, `APP_KEY`, `APP_URL`, and for the assistant the optional `ANTHROPIC_API_KEY` and `ASSISTANT_TIMEZONE`, default `Asia/Colombo`), run `php artisan migrate`, `php artisan storage:link`, then `php artisan config:cache` and `route:cache`.
2. Frontend: `npm ci`, `npm run build`, `npm start`, or serve behind the same domain.
3. After adding API routes, run `php artisan route:cache` again.
4. **Before running tests, clear the config cache.** Tests now stop by themselves if they would reach a real database.
5. The full step-by-step guide is in [production-deployment.md](production-deployment.md), with the production settings template in `backend/.env.production.example`.

---

## 10. Security

### 10.1 Security controls in place

| Control | Detail |
|---|---|
| Authentication | Laravel Sanctum bearer tokens; passwords hashed with bcrypt; constant-time check so response time doesn't reveal which emails exist |
| Sign-in protection | 20 tries per minute per IP; account locked for 15 minutes after the set number of wrong passwords (default 5); failed attempts logged |
| Session timeout | A sign-in idle longer than the set timeout (default 120 minutes) is revoked; the user is returned to the sign-in page with a message |
| Password policy | 8+ characters with upper and lower case letters, a number and a symbol (when "strong passwords" is on, the default) |
| Server access policy | Admin-only: roles, permissions, company create/delete, maintenance, reset, backup download. Accounts or management roles only: GRN payment approval, main-account postings, accepting outlet, delivery and bank-transfer money, cheque issue, company balance edits. Module locks enforced for writes and payroll reads. No admin-named roles or designations by non-admins. |
| Security headers | nosniff, frame protection, referrer and permissions policy on every response; HSTS over HTTPS |
| CORS | Limited to the addresses in `CORS_ALLOWED_ORIGINS` |
| Logout | Token revoked on logout |
| System switch | Admin can disable the system for all non-admin users |
| Roles and permissions | Roles linked to permissions; dashboard widgets shown or hidden per user, and enforced on the server when the admin locks them |
| Data separation | Branch users see only their own branch in valuation and in the assistant's HR lookups (covered by tests) |
| Outlet POS logins | Outlet and cashier logins reach the POS only, for their own outlet; they can't manage outlets in the ERP. Only the outlet manager can manage cashiers (covered by tests) |
| AI assistant | API key kept on the server. Read-only lookups limited to what the user's screens allow. NIC, bank account numbers and passwords never sent. 10 questions a minute and 300 a day per user. Failures logged by type only (covered by tests) |
| Separation of duties | Raise and approve split for supplier payments, valuation adjustments (an adjuster can't approve their own) and payroll (approve → pay) |
| Audit fields | Who created, approved, paid, accepted or rejected, and when, on payroll, GRN store actions, GRN payments and valuation |
| Private files | Employee photos, asset attachments and cheque layouts stored on the private disk and served through authenticated endpoints |
| Destructive actions | Section reset and full reset need Super Admin, a preview of exactly what will be deleted, and typing `RESET` |
| Input validation | Server-side validation on every write endpoint reviewed |
| Database integrity | Foreign keys with restrict, cascade or set-null rules; money updates use row locks inside transactions |

### 10.2 Findings from the security review (1 December 2026)

| # | Severity | Finding | Status (December 2026) |
|---|---|---|---|
| S1 | **Critical** | `GET /api/users` had no authentication and returned every user | **Fixed.** Route removed (returns 404); covered by a test |
| S2 | **Critical** | Database dumps were committed to Git | **Fixed in the working tree.** Files untracked and `*.sql` / `backups/` ignored. **Still to do:** remove them from the Git history and reset all passwords (deployment guide, section 2) |
| S3 | High | `POST /api/register` was public | **Fixed.** Route removed; covered by a test |
| S4 | High | No sign-in rate limit; the lockout setting wasn't enforced | **Fixed.** 20/minute per IP plus per-account lockout from Security settings; covered by a test |
| S5 | High | Role rules were checked mainly in the browser | **Fixed for writes.** Server access policy for admin actions, money actions and locked modules; covered by tests. Reads outside a user's modules are still open (limitation 3 in section 7) |
| S6 | Medium | Tokens never expired; the session timeout wasn't enforced | **Fixed.** Idle tokens are revoked after the Security settings timeout; covered by a test |
| S7 | Medium | Strong passwords, 2FA and password expiry were configurable but not enforced | **Fixed for strong passwords** (enforced on employee, outlet user and password reset). 2FA and password expiry are now shown as "not available yet" instead of pretending to work |
| S8 | Medium | CORS allowed all origins | **Fixed.** Origins come from `CORS_ALLOWED_ORIGINS` (must be set in production) |
| S9 | Medium | GRN payment approval wasn't limited by role | **Fixed.** Accounts or management roles, or admin; covered by a test |
| S10 | Low → Medium | The AI assistant sends prompts to an external service. Since December it also sends the records it looks up | **Open by design, with controls.** Moved from OpenAI to Anthropic Claude. Off when `ANTHROPIC_API_KEY` is empty. Lookups follow the user's access, and the most personal fields are never sent (see 10.1). Still to do: review the provider's data terms and set a spend limit |
| S11 | High | Found during hardening: any signed-in user could create or assign roles, including an admin role, and edit company balances | **Fixed.** Admin-only and accounts-only rules; covered by tests |
| S12 | Medium | Found during hardening: a test run could reach the live database when the config was cached | **Fixed.** Tests stop before running if the database isn't the in-memory test database |

### 10.3 Status of the security settings page

| Setting | Saved | Enforced |
|---|---|---|
| Strong passwords | Yes | **Yes** |
| Require two-factor | — | Not available yet (marked on the page) |
| Lockout after failed attempts | Yes | **Yes** (15-minute lock) |
| Session timeout | Yes | **Yes** (idle timeout) |
| Password expiry | — | Not available yet (marked on the page) |

### 10.4 Security and operations checklist before go-live

1. Done in code: S1, S3–S9, S11, S12. Still to do: remove old backups from the Git history (S2) and reset all passwords.
2. Serve only over HTTPS. Set `APP_DEBUG=false` and `APP_ENV=production`.
3. Use a separate database user with least privilege, not `root`.
4. Schedule encrypted off-site backups, and test a restore every month.
5. Restrict approvals and resets to named roles. Review user accounts every quarter.
6. Turn on server and application logs, and keep them for at least 90 days.
7. Run a dependency audit (`composer audit`, `npm audit`) every month.
8. **Testing safety.** With a cached config, `php artisan test` would ignore `phpunit.xml`. The tests now refuse to run in that case. Run `php artisan config:clear` before testing. (During the first review, one test run reached the live database but changed nothing.)
9. Follow the full checklist in [production-deployment.md](production-deployment.md), section 10.

---

## 11. Testing report

### 11.1 Automated tests

Run on 8 December 2026 against in-memory SQLite.

| Area | Suite | Tests | Result |
|---|---|---|---|
| Outlet POS | `OutletPosSaleTest`: prices, discounts, split and credit payments, table bills, repeat saves, stock | 25 | Pass |
| | `OutletSetupTest`: outlets, cashiers, counters and their hardware | 10 | Pass |
| | `OutletPosAppTest`: POS link, sign-in, session and dashboard | 7 | Pass |
| AI assistant | `AssistantTest`: sign-in required, input checks, chat history, plain error messages, rate limit, HRM guide loaded | 8 | Pass |
| | `AssistantToolsTest`: lookups per role, locked modules, own-branch HR data, no NIC or salary in employee lookups | 3 | Pass |
| Purchasing and ledger | `DirectGrnTest` (GRN without a PO), `PurchaseOrderTypeTest`, `SupplierDirectoryTest`, `GeneralLedgerTest` | 17 | Pass |
| Security | `SecurityHardeningTest`, `HighRiskFixesTest`, `MediumRiskFixesTest` | 18 | Pass |
| Valuation | `CompanyValuationTest` | 9 | Pass |
| Platform and website | `PlatformAdminTest`, `SubscriptionBillingTest`, `TenantAddressTest`, `AcademyRegistrationTest`, `CustomErpRequestTest`, `CustomerStoryTest`, `WebsiteChatTest` | 25 | Pass |
| Basic | Unit and Feature `ExampleTest` | 2 | Pass |
| **Total** | **22 suites** | **124 tests, 1,553 assertions** | **All pass** |

The assistant tests replace Claude with a fake, so no test calls the paid service. The assistant was also checked live against the real database with real HRM and data questions, and gave correct answers. A user without payroll access was correctly refused payroll figures.

`CompanyValuationTest` covers:
- Book-value totals and net asset value.
- Unavailable data not being treated as zero.
- Duplicate liabilities counted once.
- Only approved adjustments changing the adjusted net asset value.
- Zero denominators and negative equity in ratios.
- Frozen snapshots.
- Branch data separation.
- Permission enforcement.
- Adjusters not being able to approve their own adjustments.

`SecurityHardeningTest` covers:
- The public user list and sign-up returning 404.
- Sign-in locking after 5 wrong passwords, even for the right password while locked.
- A correct sign-in returning a token.
- Security headers on responses.
- Non-admins being refused role management and data reset.
- No admin-named designation by a non-admin.
- Only accounts roles moving money.
- Locked modules blocking changes and payroll reads.
- Idle sign-ins expiring, with the token deleted.
- The strong password rule.

The PHP 8.5 deprecation notice (`PDO::MYSQL_ATTR_SSL_CA`) is fixed in `config/database.php`.

### 11.2 Static checks (frontend)

| Check | Result |
|---|---|
| TypeScript (`tsc --noEmit`) | 0 errors |
| ESLint | 581 problems: 284 errors (mostly `no-explicit-any` in older pages), 297 warnings (unused variables, hook dependencies) |

### 11.3 Scenario tests run during development

Each of these was run on the real database inside a transaction that was rolled back afterwards, so no data changed.

| Area | Scenario | Result |
|---|---|---|
| GRN store workflow | Stock rises only when the store accepts (145 → 149); double accept refused; editing quantities after accept refused; deleting reverses only accepted stock | Pass |
| GRN payments | Saving a GRN with a cash payment moves no money; the supplier is owed the full amount | Pass |
| | Over-requesting refused ("only LKR 2,000 left, counting pending payments") | Pass |
| | Approval: cash 100,000 → 97,000, supplier owed 5,000 → 2,000, GRN marked partly paid, main account entry posted | Pass |
| | Second approval of the same payment refused; rejection moves no money; insufficient cash refused | Pass |
| | Editing the GRN doesn't raise a second payment for money already approved; deleting a paid GRN refused | Pass |
| Purchase order editing | Quantity change, line removal and a new typed item → total 33,700 → 34,340 (correct) | Pass |
| | Duplicate item, quantity below received, removing a received line and changing a received line's item all refused | Pass |
| Recipes | A recipe used in production is archived (hidden, history kept); an unused one is deleted | Pass |
| Production plans | A plan with production runs can't be deleted | Pass |
| Section reset | Each section's delete order passes the foreign-key checks; linked sections are pulled in with reasons (for example, Stock setup pulls in recipes and production runs); employee logins removed while the admin login is kept | Pass |
| Section reset | Restarting ID numbers and removing uploaded files | Not tested (these changes can't be rolled back) |
| Payroll and payslips | Payslip PDFs on all four paper sizes, each on one page | Pass (manual) |
| Pages | Changed pages load (HTTP 200) after each change | Pass |

### 11.4 Test gaps and plan

| Priority | Add automated tests for |
|---|---|
| 1 | GRN → store acceptance → stock; GRN payments; purchase order editing rules |
| 2 | Payroll calculation for each work arrangement, including late grace and overtime |
| 3 | Distribution: load → invoice → payment → return → cash handover |
| 4 | Outlet day close and cash handover → main account acceptance; outlet returns → factory count-in |
| 5 | Read permissions per role (after limitation 3 is addressed) |
| 6 | Assistant answer quality: a fixed set of real questions with expected answers, re-run when the model or guides change |
| 7 | End-to-end browser tests (for example Playwright) for the 10 most used screens, including the POS sale screen |

Target: about 60% of business-rule code covered by automated tests before full roll-out, with tests run on every commit.

---

## 12. Roadmap and recommendations

| Phase | Timeline (indicative) | Work |
|---|---|---|
| 1. Harden | **Done in code (December 2026)** | Remaining: remove old backups from the Git history, deploy with HTTPS and the production `.env`, reset passwords |
| 2. Prove | 2–3 weeks | Automated tests for money and stock flows; fix lint errors in core modules |
| 3. Pilot | 4–6 weeks | Run with real data in one branch alongside current records; weekly review of differences |
| 4. Roll out | 2 weeks | Train by role; switch off parallel spreadsheets; monitor |
| 5. Grow | Ongoing | Double-entry general ledger and chart of accounts; tax (VAT/SSCL); Sinhala and Tamil for floor screens and the POS; scheduled off-site backups; mobile-friendly driver app; assistant guides for every module (Purchasing, Stock, Outlets, Accounts) and streamed replies; approved paid leave feeding payroll |

---

## 13. Conclusion

Ceylon ERP already covers the full journey of a food manufacturer and distributor, from buying sugar to banking the day's route cash, in one system designed around how the business actually operates. Its recent changes put real business controls into the software: the store keeper owns stock, Accounts owns money out, and history can't be quietly deleted. These controls are where an ERP pays for itself.

Two December additions extend this:
- **The outlet POS.** Each outlet becomes a fully accounted business, with its own sales, stock, cash, expenses, returns and profit, seen the same way by the outlet and by head office.
- **The SaaraAI assistant.** Managers and staff can ask plain-language questions about live records, within the same access rules as their screens, at a running cost of a fraction of a cent per question.

The security hardening is now in place: public endpoints are closed, sign-in is protected, sessions expire, and money and admin actions are enforced on the server and covered by automated tests. What remains is typical of a young product rather than a wrong design: more automated tests for money and stock flows, per-role read permissions, two-factor sign-in and a full general ledger. None of them requires rebuilding. Once the deployment checklist is complete, the system is ready for a supervised pilot. It will give management a live, trustworthy view of stock, production cost and cash, with no per-user licence cost and full ownership of the code and data.

**Decision requested:** approve the go-live checklist (deployment guide, section 10) and the start of the pilot.

---

*Prepared by the Project Manager, SoftCode LK (Pvt) Ltd · 070 293 2000. This document reflects the system as reviewed on 1 December 2026, updated on 8 December 2026 for the outlet POS and the SaaraAI assistant.*
