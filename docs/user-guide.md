# User Guide — Bakery Business Management System

How the bakery owner and staff use the app day-to-day. No technical
knowledge needed: if you can use WhatsApp and a billing app, you can use
this.

**Roles in short:** the **admin** (owner) can do everything, including
managing users. **Staff** do the daily work — orders, production, payments,
delivery. **Viewers** can only look (useful for an accountant or family
member). If a button is missing for you, your role probably does not allow
that action — ask the admin.

---

## Recommended daily workflow

### Morning (10 minutes)

1. **Log in** and open the **Dashboard**.
2. Check **today's orders** — what must be baked and delivered today, and at
   what time.
3. Check **Notifications** and dashboard alerts:
   - ingredients running low → plan a purchase,
   - items expiring soon → use them first or plan a sale,
   - unpaid balances → politely remind those customers.
4. Open the **Calendar** to see today and tomorrow together, so a big order
   tomorrow does not surprise you.

### During the day

- Every new order goes into **Orders** immediately — never "I'll enter it
  later" (that is how orders get forgotten).
- Every payment (advance or balance) is recorded in **Sales / Payments**
  the moment money is received, with the method (cash / UPI / card).
- Before baking, create a **Production** batch so ingredients are deducted
  correctly.
- Mark **Delivery / Pickup** as soon as the customer takes the item.
- Anything spoiled or unsold goes into **Waste** the same day.

### Evening (5 minutes)

1. Check the Dashboard: any order not delivered? Any balance still pending?
2. Record the day's **Expenses** (packaging, transport, etc.) if not done.
3. Glance at **Reports** for today's sales — a quick sanity check against
   cash/UPI received.

### Weekly

- Review **Raw Inventory** and create **Purchases** for what is running low.
- Check **Expiry** for anything expiring in the next week.
- Review **Reports** (sales, waste, expenses, profit) and **Costing /
  Pricing** if ingredient prices changed.

---

## The modules, one by one

### Login / Users
Log in with your email and password. The first person who ever signed up is
the **admin**. The admin uses this module to change other users' roles
(admin / staff / viewer). New staff sign up themselves first, then the admin
gives them the staff role.

### Dashboard
Your home screen: today's orders, pending payments total, low-stock and
expiry alerts, and recent sales. Start and end every day here.

### Customers
Your customer address book: name, phone, address, notes (e.g. "eggless
only", "likes less sugar"). Add a customer once; after that, pick them from
the list when creating orders. Open a customer to see their order history
and any pending balance.

### Products / Catalogue
Everything you sell: cakes by size/flavour, breads, buns, cookies, etc.,
with price and photo. Mark an item unavailable instead of deleting it if you
might sell it again — old orders keep their history either way.

### Orders / Custom Cakes
The heart of the app. For each order record:
- customer,
- items (product, quantity, size/weight),
- custom cake details: flavour, weight (e.g. 2 kg), message on the cake,
  reference photo if the customer shared one,
- delivery or pickup, date and time, address if delivery,
- total amount.

Order status moves as work progresses (for example: pending → confirmed →
in production → ready → delivered, or cancelled). Keep the status updated —
the Dashboard and Calendar rely on it.

### Calendar
All orders laid out by date. Use it to spot overloaded days ("three wedding
cakes on Saturday!") and plan production and purchases ahead.

### Raw Inventory
Ingredients: flour, sugar, butter, eggs, cocoa, etc. Each item has a
quantity, a unit (kg / g / litre / pcs), and a **low-stock level** — when
stock falls to that level, you get an alert. Stock increases when you
receive a purchase and decreases when you produce or record waste. Try not
to edit quantities by hand except to correct a real counting mistake.

### Finished Inventory
Ready items waiting to be sold: display cakes, bread, buns, cookies.
Production adds to it; sales/fulfilment and waste reduce it. Check it before
promising a walk-in customer something.

### Expiry
Batches of ingredients and finished items with their expiry dates, grouped
into "expiring soon" and "expired". The app uses the earliest-expiring batch
first when you produce (this is called **FEFO** — first expiry, first out),
so older stock gets used before it spoils. Expired items should be recorded
as waste and thrown away, never used.

### Recipes
For each product, the ingredients and quantities needed (e.g. 1 kg chocolate
cake = 250 g flour, 200 g sugar, 3 eggs…). Recipes power two things:
**production** (what to deduct from raw inventory) and **costing** (what
the product costs to make). Keep recipes accurate — wrong recipe, wrong
stock and wrong profit.

### Production
When you bake, create a production batch: choose the product/recipe and
quantity. The app checks whether you have enough ingredients:
- If something is **short**, it warns you — buy more, reduce the batch, or
  reschedule. Stock never silently goes negative.
- When you confirm, raw ingredients are deducted (earliest-expiry first)
  and finished stock increases (or the order it was baked for becomes
  ready).

### Suppliers
Your vendors: name, phone, address, what they supply, payment terms. Link
purchases to suppliers so you can see who you buy what from.

### Purchases
Record every purchase: supplier, items, quantities, prices, date. When the
goods actually arrive, mark the purchase **received** — that is the moment
raw inventory increases. A purchase can be received only once, so stock
cannot be double-counted by an accidental double-click. If prices changed,
enter the new price here; costing uses the latest prices.

### Sales / Payments
Record money received against orders: amount, date, method (cash / UPI /
card). The order always shows **total − paid = balance due**. Partial
payments are fine (advance now, balance on delivery). The app rejects
payments larger than the balance, so you cannot accidentally over-record.
Use the pending-balances view to see who still owes you money.

### Delivery / Pickup
For each order: delivery or pickup, address, date/time, and completion
status. Mark it delivered/picked up when the customer actually receives the
item — this also adjusts finished stock. If a delivery fails (customer not
home), note it and reschedule rather than marking it complete.

### Waste
Record anything thrown away: item, quantity, reason (expired, damaged,
unsold, baking mistake). Waste reduces stock and its cost shows in reports.
Recording waste honestly is how you find leaks — e.g. "we throw away 10
buns every Monday" means bake fewer on Mondays.

### Costing / Pricing
For each product with a recipe, the app adds up ingredient costs to show
**cost to make**, your **selling price**, and the **margin**. If butter
prices rise, update the purchase price and check here whether your cake
price still makes sense. A product with a tiny or negative margin needs a
price increase, a recipe change, or removal.

### Expenses
All non-ingredient costs: rent, electricity, water, packaging, delivery
fuel, staff wages, repairs. Record them with date and category as they
happen. Expenses are subtracted in the profit report, so missing expenses
make profit look better than it really is.

### Notifications
In-app alerts: low stock, expiring/expired items, orders due soon, unpaid
balances. Check them in the morning and whenever the alert indicator shows.
Fixing the cause (receiving a purchase, recording a payment) clears the
alert on refresh.

### Reports
Sales, payments collected, expenses, waste cost, and profit for a period you
choose (today, this week, this month, custom dates). Use reports to answer
"are we actually making money?" — see the profit explanation below.

---

## Order-to-delivery flow (example)

**Priya orders a 2 kg chocolate cake for ₹1,800, delivery Saturday 5 pm.**

1. **Customers:** add Priya (or select her if she ordered before).
2. **Orders:** create the order — 2 kg chocolate cake, message "Happy
   Birthday", delivery Saturday 5 pm, total ₹1,800.
3. **Sales / Payments:** Priya pays a **₹500 advance** by UPI. Record it.
   Balance due now shows **₹1,300**.
4. **Calendar:** the order appears on Saturday. On Friday, check raw
   inventory for flour/cocoa/butter; if short, record a **Purchase** and
   receive it when delivered.
5. **Production (Saturday):** create the production batch from the
   chocolate cake recipe. Ingredients are deducted (oldest-expiry first).
   Mark the order ready.
6. **Delivery / Pickup:** deliver at 5 pm, mark delivered.
7. **Sales / Payments:** collect and record the **₹1,300 balance**. Balance
   becomes ₹0; the order is complete and fully paid.
8. **Reports:** ₹1,800 counts in Saturday's sales.

**If Priya cancels:** cancel the order in the app. Any stock that was
deducted for it is returned, and you handle the ₹500 advance according to
your bakery's policy (refund or adjust) and record what you did — do not
delete the payment history silently.

## Inventory → production → purchase flow

Think of it as a circle:

```text
Purchases (receive) ──► Raw Inventory ──► Production ──► Finished Inventory
        ▲                      │                              │
        │                      ▼                              ▼
   Low-stock alert         Waste / Expiry            Orders / Delivery
```

- Stock only **enters** through receiving a purchase.
- Stock only **leaves** through production, fulfilment of orders, or waste.
- If the app quantity and the shelf quantity disagree, count the shelf,
  find the missing entry (usually an unrecorded waste or purchase), and
  correct it the same day.

## Payments and balances — rules of thumb

- Always take and record an **advance** for custom cakes; it protects you
  if the customer disappears.
- Record payments **immediately**, with the correct method — end-of-day
  memory is unreliable.
- Before handing over a cake, check the order balance. Collect the balance
  at delivery unless the customer is a trusted regular.
- Review pending balances weekly and follow up politely.

## Reports and profit — what the numbers mean

For any period you select:

```text
Profit = Sales revenue
       − Ingredient cost of goods sold   (from recipes, for items sold/produced)
       − Waste cost                      (value of items thrown away)
       − Expenses                        (rent, electricity, packaging, wages…)
```

Example: in a week you sell ₹20,000 of goods. The ingredients in those
goods cost ₹7,000, you threw away ₹600 of unsold/expired items, and
expenses were ₹4,400.

```text
Profit = 20,000 − 7,000 − 600 − 4,400 = ₹8,000
```

Things to remember:

- **Sales ≠ cash collected.** If customers still owe balances, sales can be
  higher than money in hand. Check pending balances alongside reports.
- **Waste and expenses are real costs.** Not recording them does not remove
  them; it only hides them.
- **Costing accuracy matters.** Profit is only as truthful as your recipes
  and purchase prices.
- Compare periods (this month vs last month) rather than staring at one
  day — bakery sales naturally jump on weekends and festivals.

## Quick tips

- Use search in Customers/Products/Orders instead of scrolling long lists.
- Add photos to products and custom-cake orders — they prevent "this is not
  what I asked for" arguments.
- Never share your login password. Each staff member should have their own
  account so the admin can control roles.
- If something looks wrong (stock, balance, report), check the underlying
  entries first — the app adds up what was recorded, so the fix is usually
  a missing or duplicate entry.
