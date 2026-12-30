# Bakery Business Management System

A complete business management web application for **one small bakery shop or
home baker**. It replaces the notebook-and-spreadsheet juggling with one place
to manage customers, custom cake orders, ingredients, production, suppliers,
payments, delivery, waste, expenses, and profit reports.

There is **no separate backend server** to run or maintain: the React app in
the browser talks directly to Supabase, which provides the PostgreSQL
database, user login (Auth), and image storage (Storage). Database security
rules called Row Level Security (RLS) decide who can see and change what.

> **Current status:** All 20 modules are implemented. On 2026-12-22 the five
> SQL migrations were applied to the live Supabase project and an end-to-end
> workflow test (order → advance → production → delivery → sale → balance
> payment, plus duplicate/overpayment/RLS checks) passed against the real
> database in a rolled-back transaction, leaving the database empty so the
> first real sign-up becomes admin. Browser login/UI testing with a real
> account is the remaining step — see [`docs/testing.md`](docs/testing.md).

---

## Features — the 20 modules

| # | Module | What it does |
|---|--------|--------------|
| 1 | **Login / Users** | Email + password login, user profiles, roles (admin / staff / viewer). The first person to sign up becomes the admin. |
| 2 | **Dashboard** | Today's orders, pending balances, low-stock and expiry alerts, sales summary at a glance. |
| 3 | **Customers** | Customer list with phone, address, notes, and order history. |
| 4 | **Products / Catalogue** | Cakes and baked goods you sell, with prices, sizes, photos, and availability. |
| 5 | **Orders / Custom Cakes** | Orders with items, custom cake details (flavour, weight, message on cake, reference photo), delivery/pickup date and time. |
| 6 | **Calendar** | Orders and production tasks shown by date, so nothing is missed on a busy day. |
| 7 | **Raw Inventory** | Ingredients (flour, butter, eggs…) with stock quantity, unit, and low-stock level. |
| 8 | **Finished Inventory** | Ready-made items in stock (buns, bread, display cakes…) with quantity. |
| 9 | **Expiry** | Batch expiry dates, "expiring soon" and "already expired" warnings. |
| 10 | **Recipes** | Ingredients and quantities needed to make each product; used for costing and production. |
| 11 | **Production** | Plan and record baking batches; checks ingredient availability and deducts raw stock. |
| 12 | **Suppliers** | Supplier contacts and what each supplier sells. |
| 13 | **Purchases** | Purchase orders/bills from suppliers; receiving a purchase adds stock. |
| 14 | **Sales / Payments** | Record advances and balance payments (cash / UPI / card), track who still owes money. |
| 15 | **Delivery / Pickup** | Delivery or pickup status, address, time, and completion. |
| 16 | **Waste** | Record spoiled/unsold items and their cost, so losses are visible. |
| 17 | **Costing / Pricing** | Ingredient cost per product from recipes, suggested selling price and margin. |
| 18 | **Expenses** | Rent, electricity, packaging, transport, and other running costs. |
| 19 | **Notifications** | In-app alerts: low stock, expiring items, orders due, unpaid balances. |
| 20 | **Reports** | Sales, expenses, waste, and profit reports for a chosen period. |

For how to use each module day-to-day, see
[`docs/user-guide.md`](docs/user-guide.md).

## Tech stack

| Layer | Technology |
|-------|------------|
| Frontend | React (JavaScript) + Vite, React Router, Lucide icons, plain CSS |
| Database | Supabase PostgreSQL |
| Login | Supabase Auth (email + password) |
| Image storage | Supabase Storage (bucket: `bakery-images`) |
| Security | PostgreSQL Row Level Security (RLS) policies + role checks in the app |
| Tools | Node.js + npm, VS Code, Git / GitHub |

No Express.js, no MySQL, and no separate Node.js backend.

## Prerequisites

Install / create these before you start:

1. **Node.js 18 or newer** (includes npm) — download from
   [nodejs.org](https://nodejs.org). Check it worked:
   ```bash
   node --version
   npm --version
   ```
2. **VS Code** (or any code editor) — [code.visualstudio.com](https://code.visualstudio.com).
3. **A free Supabase account** — [supabase.com](https://supabase.com).
   Full step-by-step: [`docs/setup-supabase.md`](docs/setup-supabase.md).
4. **Git** (optional, needed later for GitHub) — [git-scm.com](https://git-scm.com).

## Local setup

### 1. Install dependencies

Open a terminal in the project folder (`bakery-business-management-system`)
and run:

```bash
npm install
```

### 2. Create your `.env.local` file

This file holds your Supabase project URL and publishable key. It is
**gitignored**, so your values never go to GitHub.

**Windows (PowerShell):**

```powershell
Copy-Item .env.example .env.local
```

**macOS / Linux:**

```bash
cp .env.example .env.local
```

### 3. Fill in your Supabase values

Open `.env.local` in VS Code and replace the placeholders:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your-publishable-key-here
```

Get the real values from the Supabase Dashboard: open your project, then
click **Connect** in the top bar (or go to **Settings → API Keys**). Copy the
**Project URL** and the **publishable key** (it starts with `sb_publishable_`).

> ⚠️ Only the **publishable** key goes in this file. Never put the **secret**
> key (`sb_secret_…`), the old **service_role** key, or your database
> password in frontend code — see [Security notes](#security-notes).

### 4. Apply the database migrations

The database tables, RLS policies, and the `bakery-images` storage bucket are
created by the SQL files in `supabase/migrations/`. They must be run **once,
in filename order**, on your Supabase project before the app can store data.

Follow the beginner-friendly steps in
[`docs/setup-supabase.md`](docs/setup-supabase.md) (SQL Editor method, plus an
optional Supabase CLI method).

### 5. Run the app

```bash
npm run dev
```

Open the address Vite prints (usually <http://localhost:5173>) in your
browser. Sign up with your email and a password — **the first user to sign up
becomes the admin**.

If you change `.env.local` later, stop the dev server (`Ctrl + C`) and run
`npm run dev` again, because Vite reads env files only at startup.

### 6. Production build (optional check)

```bash
npm run build     # creates the optimized dist/ folder
npm run preview   # serves that build locally so you can check it
npm run lint      # checks the code for common mistakes
```

## Project structure

```text
bakery-business-management-system/
├── .env.example          # template for env vars (safe to commit, no real keys)
├── .env.local            # YOUR real Supabase URL + publishable key (gitignored)
├── index.html            # Vite entry page
├── package.json          # dependencies and npm scripts
├── public/               # static files served as-is
├── src/
│   ├── main.jsx          # app entry point
│   ├── App.jsx           # routes / page layout
│   ├── components/       # reusable UI components (buttons, tables, forms…)
│   ├── pages/            # one page per module (Dashboard, Orders, …)
│   ├── services/         # Supabase client + data-access functions
│   ├── hooks/            # reusable React hooks
│   ├── context/          # auth and app-wide context providers
│   ├── utils/            # formatting, validation, calculation helpers
│   └── styles/           # shared CSS
├── supabase/
│   └── migrations/       # SQL files: tables, RLS policies, storage setup
└── docs/
    ├── setup-supabase.md # step-by-step Supabase setup
    ├── database-design.md# database tables and relationships
    ├── testing.md        # test checklist and honest status
    └── user-guide.md     # how the bakery owner/staff use the app
```

## Roles

Every signed-in user has one role. The app hides buttons a role cannot use,
**and** RLS policies in the database enforce the same rules, so data stays
protected even if someone bypasses the UI.

| Role | Who it is for | Can do |
|------|---------------|--------|
| **Admin** | Bakery owner | Everything: all modules, user/role management, reports, settings. |
| **Staff** | Counter / kitchen staff | Day-to-day work: orders, production, inventory, payments, delivery, waste. Cannot manage users or change roles. |
| **Viewer** | Accountant / family member who only needs to look | Read-only: view lists and reports, cannot create, edit, or delete. |

The **first user to sign up becomes admin** automatically. After that, the
admin changes other users' roles from inside the app (Login / Users module).
People who are not signed in (anonymous visitors) cannot read bakery data.

## Example business workflow

**Priya orders a 2 kg chocolate cake for ₹1,800.**

1. **Customers** — Add Priya (name, phone, address) if she is new.
2. **Orders** — Create an order: 2 kg chocolate cake, message on cake
   "Happy Birthday", delivery date/time, total **₹1,800**.
3. **Sales / Payments** — Priya pays an advance of **₹500** (UPI). The order
   now shows **balance due: ₹1,300** (₹1,800 − ₹500).
4. **Calendar / Dashboard** — The order appears on its delivery date, and the
   ₹1,300 balance shows as pending.
5. **Production** — On the baking day, create a production batch from the
   chocolate cake recipe. The app checks ingredient stock (flour, cocoa,
   butter…), warns about shortages, and deducts the raw ingredients used,
   using the earliest-expiring batches first (FEFO).
6. **Delivery / Pickup** — Mark the cake delivered/picked up. Finished stock
   is adjusted when the order is fulfilled.
7. **Sales / Payments** — Priya pays the remaining **₹1,300**. Balance becomes
   **₹0** and the order is fully paid.
8. **Reports** — The ₹1,800 counts as sales; the recipe ingredient cost,
   any waste, and expenses are subtracted to show real profit.

If Priya cancelled instead, cancelling the order would return any deducted
stock and the payments would need to be handled/refunded as recorded — see
the user guide.

## Security notes

- **Publishable key vs secret key.** The publishable key
  (`sb_publishable_…`) is *designed* for browser apps; it only identifies
  your project. The secret key (`sb_secret_…`, formerly `service_role`)
  **bypasses all RLS rules** and must never appear in frontend code,
  `.env.local`, GitHub, screenshots, or chat messages.
- **RLS is the real lock.** Every table has Row Level Security enabled with
  policies based on the signed-in user's role. Anonymous users get no access
  to bakery data; viewers can read but not write.
- **`.env.local` is gitignored.** `.gitignore` excludes `.env`, `.env.local`,
  and `.env.*.local`, while `.env.example` (placeholders only) is committed.
  Before your first push to GitHub, run `git status` and confirm
  `.env.local` is **not** listed.
- **Database password** — you set it when creating the Supabase project.
  Save it in a password manager. It is never needed by the frontend app and
  must never be shared or committed.
- **Passwords** for app users are handled by Supabase Auth; the app never
  stores them.

## Deployment outline (later)

The frontend is a static site, so free hosting such as **Vercel** or
**Netlify** works well. Outline:

1. Push the project to GitHub (steps below).
2. In Vercel/Netlify, import the GitHub repository.
   - Build command: `npm run build`
   - Output/publish directory: `dist`
3. In the hosting dashboard, add the same two environment variables
   (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) with the real
   values. **Never** add the secret key there either — the frontend does not
   need it.
4. Deploy, then copy your production URL (e.g.
   `https://your-bakery.vercel.app`).
5. In Supabase Dashboard → **Authentication → URL Configuration**:
   - Set **Site URL** to your production URL.
   - Add redirect URLs for both `http://localhost:5173` (local development)
     and your production URL, so login/email-confirmation links work in
     both places.
6. Redeploy after changing environment variables (hosting platforms apply
   env changes only to new builds).

## GitHub steps outline

```bash
git init                      # only if the folder is not a repo yet
git add .
git status                    # CHECK: .env.local must NOT be listed
git commit -m "Bakery Business Management System"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

Create the empty repository on GitHub first (without a README, to avoid
merge conflicts), then run the commands above. Keep the repository private
if you prefer — the publishable key is safe to expose, but your business
code does not have to be public.

## Troubleshooting

| Problem | Likely cause & fix |
|---------|--------------------|
| Blank page / "Supabase not configured" | `.env.local` missing or still has placeholder values. Create it from `.env.example`, fill in real values, restart `npm run dev`. |
| Changed `.env.local` but nothing changed | Vite reads env files at startup only. Stop with `Ctrl + C` and run `npm run dev` again. |
| `npm` / `node` not recognized | Node.js is not installed, or the terminal was open before installing. Install Node 18+ from nodejs.org, then open a **new** terminal. |
| Login works but every list is empty / permission errors | Migrations not applied yet, or applied out of order. Follow [`docs/setup-supabase.md`](docs/setup-supabase.md) and run `supabase/migrations/*.sql` in filename order. |
| "relation … does not exist" errors | A migration file was skipped. Check which tables exist in Supabase **Table Editor** and apply the missing file(s). |
| Sign-up email never arrives | Email confirmation is on and the mail went to spam, or the redirect URL is not allowed. Check spam; check **Authentication → URL Configuration** includes `http://localhost:5173`. For a small internal team you may turn "Confirm email" off — see the setup guide. |
| Image upload fails | The `bakery-images` storage bucket or its policies are missing. Re-check the storage part of the migrations / setup guide. |
| Port 5173 already in use | Another dev server is running. Stop it, or run `npm run dev -- --port 5174` and use that URL (add it to Supabase redirect URLs too). |
| Data disappeared after refresh | You may be looking at a different Supabase project than the one in `.env.local`, or the save failed due to RLS. Check the browser console and confirm the Project URL matches your dashboard. |

## Documentation

- [`docs/setup-supabase.md`](docs/setup-supabase.md) — create the Supabase
  project, apply migrations, configure Auth and Storage.
- [`docs/database-design.md`](docs/database-design.md) — tables, columns, and
  relationships.
- [`docs/user-guide.md`](docs/user-guide.md) — day-to-day usage for the owner
  and staff.
- [`docs/testing.md`](docs/testing.md) — what has been tested, and the full
  checklist still to run once the database is applied.
