# Ceylon ERP website (ceylonerp.com)

The public website (product pages, pricing, company sign-up) and the super admin dashboard at `/admin`.
It is separate from the ERP app in `../frontend`, which customers use at their own subdomain (`<code>.ceylonerp.com`).

How sign-up, billing, company databases and the dashboard work together: [`../docs/website & tenant control.md`](../docs/website%20%26%20tenant%20control.md).

```
cp .env.example .env.local   # NEXT_PUBLIC_PLATFORM_API_URL = the ERP backend
npm install
npm run dev      # http://localhost:3100
npm run build && npm start
```

## Where things are

| Path | What it holds |
|---|---|
| `app/layout.tsx` | Root shell: font, metadata, skip link |
| `app/(site)/layout.tsx` | Public pages: header and footer |
| `app/(site)/page.tsx` | Home page: the order of its sections |
| `app/(site)/register/` | Company sign-up (form → card page → setting up → ready) |
| `app/admin/` | Super admin dashboard: sign-in, overview, companies, one company, plans & features (not indexed) |
| `components/site/` | Header (with phone menu), footer, brand |
| `components/ui/` | Building blocks: Container, Section + headings, Button, Card, Skeleton |
| `components/home/` | Home page sections, including pricing and customer stories |
| `components/register/` | Sign-up steps |
| `components/admin/` | Dashboard frame (sign-in guard, menu), tables, badges, panels |
| `lib/site.ts` | Name, contact details, navigation |
| `lib/content.ts` | All home page text, and the plan shown on the site (`plan`: $10 every 7 days, 7-day trial) |
| `lib/platform.ts` | Sign-up API calls |
| `lib/admin.ts` | Super admin API calls, session (sessionStorage) and types |
| `public/assets/` | Illustrations. The current SVGs are stand-ins; replace them with the final artwork using the same file names |

Brand colours are Tailwind tokens in `app/globals.css` (`bg-gold`, `text-ink`, `text-muted`, `border-line`, `text-green`, `bg-surface`).

## Super admin dashboard

Accounts are made on the server, never on the website:

```
cd ../backend
php artisan platform:admin you@example.com --name="Your name"   # prints the password once
```

Then sign in at `/admin`. The session lasts 12 hours and ends when the tab is closed.

If the price changes on the Plans page, also update `plan` in `lib/content.ts`. The sign-up page reads the live price from
the API, but the home page pricing cards use this value.
