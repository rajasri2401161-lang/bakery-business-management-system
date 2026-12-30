# Supabase Setup Guide

Step-by-step instructions to create the Supabase project for the Bakery
Business Management System, connect the React app to it, create the database
tables, and set up login and image storage.

You only do this **once**. Take it slowly — every step says exactly what to
click. No prior Supabase experience needed.

> **Never share these with anyone** (not in chat, screenshots, or GitHub):
> - Your **database password**
> - The **secret key** (`sb_secret_…`) / old **service_role** key
>
> The **Project URL** and **publishable key** (`sb_publishable_…`) are the
> only two values the frontend app needs, and the publishable key is safe to
> use in a browser app because Row Level Security (RLS) protects the data.

---

## Step 1 — Create a Supabase account

1. Go to [supabase.com](https://supabase.com) and click **Start your project**
   / **Sign in**.
2. Sign up with GitHub or with an email + password. (Using the same email you
   will use as the bakery admin is a good idea.)
3. If you signed up with email, open the confirmation email and click the
   link to verify your account.

## Step 2 — Create the project

1. In the Supabase Dashboard, click **New project**.
2. Fill in:
   - **Name:** something clear, e.g. `bakery-business-management-system`
   - **Database password:** click **Generate a password** (recommended) or
     type a strong one. **Save it immediately in a password manager or a
     private note.** You will rarely need it, but if you lose it you must
     reset it from the dashboard. Never share it or commit it to Git.
   - **Region:** choose **South Asia (Mumbai)** — `ap-south-1` — if you and
     the bakery are in India. A closer region means the app feels faster.
     (If Mumbai is not listed, pick the region closest to the bakery.)
   - **Plan:** **Free** is enough to start.
3. Click **Create new project** and wait a minute or two while Supabase
   provisions the database. The dashboard will tell you when it is ready.

## Step 3 — Get the Project URL and publishable key

1. With your project open, click the **Connect** button in the top bar of
   the dashboard.
   - Alternative: go to **Settings → API Keys** in the left sidebar.
2. Copy these two values:
   - **Project URL** — looks like `https://abcdefghijklmnop.supabase.co`
   - **Publishable key** — starts with `sb_publishable_`
     (On older projects you may see an **anon / public** key instead; that
     plays the same role.)
3. Do **not** copy the **secret key** (`sb_secret_…`) or **service_role**
   key anywhere. The app must never contain it — it bypasses all database
   security rules.

## Step 4 — Put the values into `.env.local`

In the project folder on your computer:

**Windows (PowerShell):**

```powershell
Copy-Item .env.example .env.local
```

**macOS / Linux:**

```bash
cp .env.example .env.local
```

Open `.env.local` in VS Code and fill in your real values (no spaces, no
quotes):

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your-publishable-key-here
```

`.env.local` is listed in `.gitignore`, so Git will not commit it. If the dev
server is already running, restart it (`Ctrl + C`, then `npm run dev`) —
Vite reads env files only at startup.

## Step 5 — Apply the database migrations (SQL Editor method)

The files in `supabase/migrations/` create everything the app needs: tables,
relationships, RLS security policies, helper functions/triggers, and the
`bakery-images` storage bucket with its policies.

1. On your computer, open the `supabase/migrations/` folder and note the
   files. They are named with a number/date prefix so that **filename order
   is the correct running order**, for example:

   ```text
   supabase/migrations/0001_....sql
   supabase/migrations/0002_....sql
   supabase/migrations/0003_....sql
   ...
   ```

   (Exact filenames may differ — what matters is: **every `.sql` file in
   that folder, in filename order, exactly once.**)

2. In the Supabase Dashboard, open **SQL Editor** (left sidebar) and click
   **New query**.
3. Open the **first** migration file in VS Code, select all (`Ctrl + A`),
   copy, paste into the SQL Editor, and click **Run**.
4. Wait for the success message. If you see an error, **stop** — do not run
   the next file. Read the error: it usually names the table or line that
   failed. Fix the cause (often: a previous file was skipped, or the file
   was already run before) before continuing.
5. Repeat for each remaining migration file, **in filename order**, one at
   a time.

### Optional: seed data

If the project contains a `supabase/seed.sql` file with sample/demo data
(example customers, products, ingredients), you may run it **after** all
migrations, the same way (paste into SQL Editor → Run). It is optional —
skip it if you want to start with a completely empty bakery. Never run seed
data on a live bakery database that already has real records.

### Alternative: Supabase CLI method

If you prefer the command line (and have the
[Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)
installed), you can apply the same migrations with:

```bash
supabase login
supabase link --project-ref your-project-ref
supabase db push
```

`supabase db push` applies every migration in `supabase/migrations/` that
has not been applied yet, in order. Use **either** the SQL Editor method
**or** the CLI method for a given database — not both for the same files,
or you will try to create the same tables twice.

> ⚠️ **Re-running migrations:** migration files are written to be run once
> on an empty database. Running one again will usually fail with errors like
> "relation already exists" — that is expected and harmless if nothing was
> changed, but do not force it. If you need to start over completely, see
> [Resetting](#resetting--starting-over-read-carefully) below. Never edit a
> migration that has already been applied to a database with real data;
> instead, add a **new** migration file for the change.

## Step 6 — Verify tables, RLS, and storage

After the migrations run without errors, check:

1. **Tables:** Dashboard → **Table Editor**. You should see the bakery
   tables (for example: profiles/users, customers, products, orders,
   order items, raw inventory, finished inventory, recipes, production,
   suppliers, purchases, payments, expenses, waste, notifications — exact
   names are in `docs/database-design.md`). They will be empty at first;
   that is correct.
2. **RLS is on:** Dashboard → **Authentication → Policies** (or
   **Database → Policies**, depending on dashboard version). Every bakery
   table should show **RLS enabled** with policies listed. If a table says
   RLS is disabled, a migration was missed — do not use the app until this
   is fixed, because without RLS the publishable key could expose data.
3. **Storage bucket:** Dashboard → **Storage**. There should be a bucket
   named **`bakery-images`** (used for product and custom-cake photos), with
   policies that let signed-in users upload/view images as designed and do
   not allow anonymous uploads. If the bucket is missing, check whether the
   storage migration ran; the setup SQL creates it, so prefer fixing the
   migration over creating it by hand (hand-created buckets miss the
   policies).

## Step 7 — Configure Authentication

1. Dashboard → **Authentication → Providers** (or **Sign In / Providers**):
   - Make sure the **Email** provider is **enabled**.
2. **Confirm email** setting (same page): decide based on how the bakery
   will use the app:
   - **On (default, safer for a public sign-up page):** new users must click
     a link in their email before they can log in. Good if the deployed app
     is reachable by anyone.
   - **Off (simpler for a small internal team):** users can log in
     immediately after sign-up, no email link needed. Reasonable when only
     known staff will ever sign up and the admin controls roles — but then
     anyone who finds the URL could create an account (they would get the
     lowest role and the admin can remove/disable them; still, prefer "on"
     once the app is deployed publicly).
3. Dashboard → **Authentication → URL Configuration**:
   - **Site URL:** for now, `http://localhost:5173`. When you deploy, change
     this to your production URL (e.g. `https://your-bakery.vercel.app`).
   - **Redirect URLs:** add both of these so email/login links work locally
     and in production:
     - `http://localhost:5173`
     - your production URL (add it when you deploy; you can also add a
       wildcard like `https://your-bakery.vercel.app/**` if your dashboard
       asks for path patterns)

   If a confirmation/reset email link sends you to the wrong address or an
   error page, this URL configuration is the first thing to check.

## Step 8 — Create the first user (becomes admin)

1. Run the app locally:
   ```bash
   npm install
   npm run dev
   ```
2. Open <http://localhost:5173> and **sign up** with the bakery owner's
   email and a strong password.
3. If "Confirm email" is on, click the link in the confirmation email, then
   log in.
4. **The first user to sign up automatically becomes the admin** (this is
   handled by the database setup). You should now see the full app,
   including user/role management.

> Do this sign-up yourself, promptly, before sharing the app URL with
> anyone — whoever signs up first gets admin.

## Step 9 — Adding more users and changing roles

- **New staff member:** they sign up themselves from the app's sign-up page
  (or, if email invites are enabled in your Supabase plan/settings, the
  admin can invite them from **Authentication → Users → Invite user** in the
  dashboard). New users start with the lowest/default role.
- **Changing a role:** the **admin** opens the app's **Login / Users**
  module, finds the user, and changes their role to **staff** or **viewer**
  (or back). Role changes take effect through the database policies, so a
  viewer truly cannot write data even if they try.
- **Removing access:** the admin can set the user to viewer, or delete/disable
  the user in Dashboard → **Authentication → Users**. Deleting an Auth user
  does not delete bakery records they created.

## Storage policies note

Product photos and custom-cake reference images go into the
**`bakery-images`** bucket. The migration SQL creates the bucket and its
policies (typically: signed-in users can view images; admin/staff can upload
and replace; anonymous users cannot upload). If uploads fail in the app,
check **Storage → bakery-images → Policies** before changing anything, and
prefer fixing the policy SQL in a new migration over loosening policies by
hand in the dashboard — dashboard-only changes are lost if the database is
ever recreated from migrations.

## What never to share — recap

| Value | Share? | Where it belongs |
|-------|--------|------------------|
| Project URL | Safe | `.env.local`, hosting env vars |
| Publishable key (`sb_publishable_…`) | Safe in the app | `.env.local`, hosting env vars |
| Secret key (`sb_secret_…`) / service_role key | **Never** | Nowhere in this project — the frontend does not need it |
| Database password | **Never** | Your password manager only |
| Your app login password | **Never** | Your password manager only |

If a secret key or database password is ever accidentally shared or
committed to GitHub, treat it as compromised: reset/rotate it in the
Supabase dashboard immediately (Settings → API Keys / Database settings).

## Resetting / starting over (read carefully)

Only do this on a **test** project or before any real bakery data exists.
Resetting **deletes all data** in the tables.

- Safest beginner option: create a **brand-new Supabase project**, apply the
  migrations there in order, and point `.env.local` at the new project.
  Delete the old project afterwards if you no longer need it.
- With the Supabase CLI, `supabase db reset` resets a **local** database;
  do not run destructive commands against your hosted project unless you
  are completely sure which project you are linked to.
- There is no undo. If the bakery has real orders/payments in the database,
  export a backup first (Dashboard → **Database → Backups**, or export
  tables from the Table Editor) before any reset.

## Quick checklist

- [ ] Supabase account created and email verified
- [ ] Project created (Mumbai region if in India, Free plan)
- [ ] Database password saved privately
- [ ] Project URL + publishable key copied into `.env.local`
- [ ] All `supabase/migrations/*.sql` applied in filename order, no errors
- [ ] Optional `seed.sql` applied (only if wanted)
- [ ] Tables visible in Table Editor; RLS enabled on every bakery table
- [ ] `bakery-images` bucket exists with policies
- [ ] Email provider enabled; "Confirm email" choice made
- [ ] Site URL + redirect URLs set (`http://localhost:5173` + production)
- [ ] First sign-up done by the owner → admin access confirmed
- [ ] `npm run dev` loads the app and login works
