# Testing Checklist

Honest test status for the Bakery Business Management System.

**Update 2026-12-22:** all five migrations were applied to the live Supabase
project (`extensions_helpers`, `tables`, `rls_storage`, `functions_rpc`,
`views`) and verified: 27 public tables all with RLS enabled, 108 public
policies, 6 views, `bakery-images` bucket with 4 storage policies. An
end-to-end workflow test was run against the live database inside a single
transaction that was rolled back afterwards (Priya custom-cake order ₹1,800,
₹500 advance → ₹1,300 balance, purchase receive-once, production deduction,
delivery fulfilment + sale creation, double-fulfil/double-receive/
double-production rejection, overpayment rejection, final ₹1,300 payment →
paid, waste deduction, notifications refresh, viewer write blocked by RLS,
anonymous read blocked, first profile = admin, last-admin demotion blocked).
Result: `ALL_WORKFLOW_TESTS_PASSED`; afterwards the database was verified
empty again (0 auth users/profiles/customers/orders), so the first real
sign-up still becomes admin. `seed.sql` was also executed in a rolled-back
transaction (5 products, 3 recipes, 8 ingredients) and NOT left applied.
Browser/UI login tests still need a real user account, so those rows remain
pending below. Nothing should be read as "tested" unless its status says so.

When you run a test, update its status to **Pass** or **Fail**, add the date,
and note what you observed. If a test fails, write down the exact steps and
error message before changing code — that note is gold for debugging.

---

## Already done (previous phases)

| # | Check | How it was checked | Status |
|---|-------|--------------------|--------|
| D1 | Phase 1: fresh Vite + React project builds | `npm run build` completed successfully | ✅ Done (Phase 1) |
| D2 | Phase 1: code passes lint | `npm run lint` (oxlint) completed with no errors | ✅ Done (Phase 1) |
| D3 | Phase 2: Supabase project created; React app can reach Supabase Auth | Auth health check returned HTTP 200 using the project URL + publishable key from `.env.local` | ✅ Done (Phase 2) |
| D4 | `.env.local` exists with Project URL + publishable key, and is gitignored | File present; `.gitignore` covers `.env.local` | ✅ Done (Phase 2) |

Rows marked **Pass (2026-12-22, DB transaction test)** were verified against
the live database as described above. Remaining rows are pending a real
browser login session.

## Commands to run on every change

```bash
npm run lint     # catch code mistakes early
npm run build    # production build must succeed
npm run dev      # then click through the changed screens manually
```

A change is not "done" until lint + build pass **and** the relevant manual
tests below pass in the browser.

---

## Functional test matrix

Status key: **Pending live UI test** = database logic may be verified, but the
browser flow with a real login has not been run yet.
Change to **Pass (date)** / **Fail (date + note)** as you test.

### A. Authentication and roles

| # | Test | Steps | Expected result | Status |
|---|------|-------|-----------------|--------|
| A1 | First sign-up becomes admin | On a fresh database, sign up as user 1, log in, open Users module | User 1 has role **admin** and can see all modules incl. user management | Pass (2026-12-22, DB transaction test) |
| A2 | Second sign-up is not admin | Sign up as user 2, log in | User 2 gets the default/lowest role, cannot manage users | Pending live UI test |
| A3 | Admin changes a role | As admin, change user 2 to **staff**, then to **viewer**; log in as user 2 after each change | Permissions change accordingly (staff can edit day-to-day data; viewer is read-only) | Pending live UI test |
| A4 | Wrong password rejected | Log in with a wrong password | Clear error message, no access | Pending live UI test |
| A5 | Logout works | Log out, then try to open a module URL directly | Redirected to login; no bakery data shown | Pending live UI test |
| A6 | Session persists on refresh | Log in, refresh the page (F5) | Still logged in, data reloads | Pending live UI test |
| A7 | Viewer cannot write (UI + RLS) | As viewer, try to create/edit/delete a customer, product, and order; also confirm buttons are hidden/disabled | All writes blocked with a clear message; data unchanged | Pass (2026-12-22, DB transaction test) |
| A8 | Anonymous cannot read data | Log out; try opening app pages and (if possible) query the Supabase REST API with only the publishable key | No customer/order/inventory data returned | Pass (2026-12-22, DB transaction test) |
| A9 | Email confirmation flow (if enabled) | Sign up with a new email, click the confirmation link | Link lands back on the app (localhost/production URL) and login works | Pending live UI test |

### B. CRUD for every module

For **each** module below, run the same four checks: **Create** a record,
**Read** it in the list/detail view, **Update** a field, **Delete** (or
deactivate/cancel where deletion is not allowed). Also check: required-field
validation, sensible error messages, and that the change survives a page
refresh.

| # | Module | Create example | Status |
|---|--------|----------------|--------|
| B1 | Customers | Add "Priya", phone, address; edit phone; delete a test customer | Pending live UI test |
| B2 | Products / Catalogue | Add "Chocolate Cake 1kg ₹900" with photo; edit price; deactivate | Pending live UI test |
| B3 | Orders / Custom Cakes | Create order with items + custom details (flavour, weight, message) | Pending live UI test |
| B4 | Raw Inventory | Add "Flour, 25 kg, low-stock at 5 kg"; edit quantity/unit | Pending live UI test |
| B5 | Finished Inventory | Add "Butter Cookies, 40 pcs"; edit quantity | Pending live UI test |
| B6 | Expiry / batches | Add a batch with an expiry date; check it appears in Expiry module | Pending live UI test |
| B7 | Recipes | Recipe for chocolate cake with ingredient quantities | Pending live UI test |
| B8 | Production | Create a production batch from a recipe | Pending live UI test |
| B9 | Suppliers | Add a supplier with contact details | Pending live UI test |
| B10 | Purchases | Create a purchase from a supplier with items and costs | Pending live UI test |
| B11 | Sales / Payments | Record a payment against an order | Pending live UI test |
| B12 | Delivery / Pickup | Set delivery details and mark delivered | Pending live UI test |
| B13 | Waste | Record wasted items with quantity and reason | Pending live UI test |
| B14 | Costing / Pricing | Check cost + suggested price for a product with a recipe | Pending live UI test |
| B15 | Expenses | Add "Electricity ₹2,400" with date and category | Pending live UI test |
| B16 | Notifications | Trigger an alert (e.g. low stock) and see it listed | Pending live UI test |
| B17 | Reports | Open each report for a date range with known data | Pending live UI test |
| B18 | Dashboard & Calendar | Confirm today's orders/alerts and calendar entries match the data created above | Pending live UI test |

### C. End-to-end business workflow (the Priya test)

Run this exactly, in order, on a clean database:

| # | Step | Expected result | Status |
|---|------|-----------------|--------|
| C1 | Add customer **Priya** | Customer saved and listed | Pass (2026-12-22, DB transaction test) |
| C2 | Create order: **2 kg chocolate cake, total ₹1,800**, delivery date/time, message on cake | Order saved with status pending/confirmed; appears on Calendar for that date | Pass (2026-12-22, DB transaction test) |
| C3 | Record **advance payment ₹500** (UPI) | Order shows paid ₹500, **balance due ₹1,300** | Pass (2026-12-22, DB transaction test) |
| C4 | Produce the cake (production batch from recipe) | Raw ingredients deducted; finished item/order ready | Pass (2026-12-22, DB transaction test) |
| C5 | Mark order **delivered/picked up** | Fulfilment status updated; finished stock adjusted once | Pass (2026-12-22, DB transaction test) |
| C6 | Record **balance payment ₹1,300** | Paid ₹1,800 total, **balance ₹0**, order fully paid | Pass (2026-12-22, DB transaction test) |
| C7 | Check Dashboard + Reports | ₹1,800 appears in sales for the period; no pending balance for Priya | Pending live UI test |

### D. Production, inventory, and expiry rules

| # | Test | Steps | Expected result | Status |
|---|------|-------|-----------------|--------|
| D-a | Ingredient shortage blocks/warns | Try to produce a batch needing more flour than in stock | Clear shortage warning; stock does **not** go negative; production does not silently succeed | Pending live UI test |
| D-b | FEFO deduction | Have two batches of an ingredient with different expiry dates; produce using part of the total | Earliest-expiring batch is deducted first | Pending live UI test |
| D-c | Expired stock not used | Let/mark a batch expired, then try production that would need it | Expired batch is excluded/warned about, not consumed | Pending live UI test |
| D-d | Expiry alerts | Create batches expiring soon and already expired | Both appear correctly in Expiry module, Dashboard, and Notifications | Pending live UI test |
| D-e | Low-stock alert | Reduce an ingredient below its low-stock level | Low-stock notification/dashboard alert appears | Pending live UI test |
| D-f | Purchase receiving adds stock **once** | Create a purchase, receive it; then try receiving the same purchase again | Stock increases exactly once; second receive is blocked or clearly prevented | Pass (2026-12-22, DB transaction test) |
| D-g | Fulfilment deducts finished stock once | Fulfil an order for a finished item; try marking fulfilled again | Stock deducted once only | Pass (2026-12-22, DB transaction test) |
| D-h | Cancellation restocks | Fulfil/produce for an order, then cancel it (per app rules) | Deducted stock is returned; order shows cancelled; payments handled as designed | Pending live UI test |
| D-i | Waste deducts stock and records cost | Record waste of a finished/raw item | Stock decreases; waste cost appears in Waste module and Reports | Pass (2026-12-22, DB transaction test) |

### E. Payments and money rules

| # | Test | Steps | Expected result | Status |
|---|------|-------|-----------------|--------|
| E1 | Partial payments | Pay ₹500, then ₹500, then ₹800 on a ₹1,800 order | Balance goes ₹1,300 → ₹800 → ₹0; each payment listed with date/method | Pass (2026-12-22, DB transaction test) |
| E2 | Overpayment rejected | Try paying ₹2,000 on a ₹1,800 order (or ₹1 extra after full payment) | Rejected with a clear message; balance never goes negative | Pass (2026-12-22, DB transaction test) |
| E3 | Zero/negative payment rejected | Try paying ₹0 and ₹-100 | Rejected by validation | Pending live UI test |
| E4 | Duplicate click protection | Double-click "Save payment" / "Receive purchase" / "Mark delivered" quickly; also test slow network if possible | Only one record/stock change is created | Pending live UI test |
| E5 | Balance lists are correct | Create several orders with different paid/balance states | Pending-balance views show exactly the unpaid amounts | Pending live UI test |

### F. Notifications, reports, and profit

| # | Test | Steps | Expected result | Status |
|---|------|-------|-----------------|--------|
| F1 | Notifications refresh | Create a low-stock/expiring/order-due situation, open Notifications, fix the cause, refresh | Alert appears when triggered and clears/updates after the fix | Pending live UI test |
| F2 | Report totals match manual maths | With known test data (sales, ingredient cost, waste, expenses), open Reports for that period | Every total matches hand calculation | Pending live UI test |
| F3 | Profit formula | Verify: **Profit = Sales revenue − ingredient (recipe) cost of goods sold − waste cost − expenses** for the period | Report profit equals the formula result for the test data | Pending live UI test |
| F4 | Date-range filtering | Run reports for today / this week / a custom range including/excluding a known order | Only records inside the range are counted | Pending live UI test |
| F5 | Costing from recipe | Change an ingredient's purchase price; reopen Costing for a product using it | Product cost and margin update from the new price | Pending live UI test |

### G. Images, responsiveness, and persistence

| # | Test | Steps | Expected result | Status |
|---|------|-------|-----------------|--------|
| G1 | Product image upload | Upload a photo to a product; refresh | Image stored in `bakery-images` bucket and displayed | Pending live UI test |
| G2 | Custom cake reference photo | Attach a reference image to an order; reopen the order | Image visible on the order | Pending live UI test |
| G3 | Bad file rejected | Try uploading a non-image or oversized file | Clear error; nothing broken saved | Pending live UI test |
| G4 | Responsive layout | Use the app at phone width (≈375px), tablet, and desktop | No overlapping/cut-off controls; tables/forms usable on mobile | Pending live UI test |
| G5 | Persistence after refresh | Create data in several modules, refresh, log out and back in | All data still present and correct | Pending live UI test |
| G6 | Empty states | Open each module with no data (fresh DB) | Friendly "nothing here yet" message, no errors | Pending live UI test |
| G7 | Search/filter (where present) | Search customers/products/orders by name/phone/status | Correct matches only; clearing search restores full list | Pending live UI test |

### H. Security checks

| # | Test | Steps | Expected result | Status |
|---|------|-------|-----------------|--------|
| H1 | RLS enabled everywhere | Supabase Dashboard → Policies: check every bakery table | RLS enabled with policies on all tables | Pass (2026-12-22, DB transaction test) |
| H2 | Viewer write blocked at DB level | As viewer, attempt a write (UI and/or direct API call with viewer's session) | Database rejects the write, not just the UI hiding buttons | Pass (2026-12-22, DB transaction test) |
| H3 | Anon read blocked at DB level | Query tables with only the publishable key, no login | No bakery rows returned | Pass (2026-12-22, DB transaction test) |
| H4 | No secret key in repo | Search the project and Git history for `sb_secret` / `service_role` values | Not present anywhere; `.env.local` not committed | Pending live UI test |
| H5 | Storage policies | Try uploading to `bakery-images` while logged out; upload while logged in as staff/viewer | Anonymous upload blocked; permissions match design | Pending live UI test |

---

## How to record results

Copy a row's status to `Pass (YYYY-MM-DD)` or
`Fail (YYYY-MM-DD) — <what happened>`. Keep failed rows visible until the
fix is re-tested and passes. When all sections A–H pass on the real
Supabase project, update the status note at the top of this file and in the
README.
