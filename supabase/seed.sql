-- ============================================================================
-- seed.sql — OPTIONAL sample master data for the Bakery Business Management
-- System.
--
-- Run this ONLY if you want example categories/products/ingredients/recipes
-- to explore the app with. It is safe to run more than once (fixed UUIDs +
-- ON CONFLICT DO NOTHING) and it creates NO orders, purchases, payments,
-- stock batches or other transactions — stock starts at zero, so use
-- adjust_raw_stock() / a purchase + receive_purchase() to add opening stock.
-- Prices are in INR and are just plausible examples; edit or delete freely.
-- Delete the sample customer/supplier before real use if you don't want them.
-- ============================================================================

-- Categories ------------------------------------------------------------------
insert into public.product_categories (id, name, description) values
  ('a0000000-0000-4000-8000-000000000001', 'Cakes',    'Whole cakes and custom cakes'),
  ('a0000000-0000-4000-8000-000000000002', 'Breads',   'Loaves, buns and savoury breads'),
  ('a0000000-0000-4000-8000-000000000003', 'Pastries', 'Croissants, puffs and Danish pastries'),
  ('a0000000-0000-4000-8000-000000000004', 'Cookies',  'Cookies and biscuits')
on conflict do nothing;

-- Supplier (sample) ------------------------------------------------------------
insert into public.suppliers (id, name, contact_person, phone, email, notes) values
  ('b0000000-0000-4000-8000-000000000001',
   'Sample Wholesale Foods', 'Sample Contact', '9000000000',
   'supplier@example.com', 'Sample supplier from seed.sql — replace with a real one.')
on conflict do nothing;

-- Customer (sample) ------------------------------------------------------------
insert into public.customers (id, full_name, phone, email, notes) values
  ('c0000000-0000-4000-8000-000000000001',
   'Sample Customer', '9000000001', 'customer@example.com',
   'Sample customer from seed.sql — safe to delete.')
on conflict do nothing;

-- Ingredients ------------------------------------------------------------------
-- unit / default_unit_cost are per that unit (e.g. flour cost per kg).
insert into public.ingredients
  (id, name, sku, unit, min_stock_level, default_unit_cost, preferred_supplier_id, storage_location) values
  ('d0000000-0000-4000-8000-000000000001', 'All-purpose flour', 'ING-FLOUR',  'kg',    10,  45.00, 'b0000000-0000-4000-8000-000000000001', 'Dry store'),
  ('d0000000-0000-4000-8000-000000000002', 'Sugar',             'ING-SUGAR',  'kg',     5,  42.00, 'b0000000-0000-4000-8000-000000000001', 'Dry store'),
  ('d0000000-0000-4000-8000-000000000003', 'Butter',            'ING-BUTTER', 'kg',     3, 480.00, 'b0000000-0000-4000-8000-000000000001', 'Fridge'),
  ('d0000000-0000-4000-8000-000000000004', 'Eggs',              'ING-EGGS',   'piece', 60,   6.00, 'b0000000-0000-4000-8000-000000000001', 'Fridge'),
  ('d0000000-0000-4000-8000-000000000005', 'Cocoa powder',      'ING-COCOA',  'kg',     2, 520.00, 'b0000000-0000-4000-8000-000000000001', 'Dry store'),
  ('d0000000-0000-4000-8000-000000000006', 'Milk',              'ING-MILK',   'litre',  5,  60.00, 'b0000000-0000-4000-8000-000000000001', 'Fridge'),
  ('d0000000-0000-4000-8000-000000000007', 'Instant yeast',     'ING-YEAST',  'kg',     1, 350.00, 'b0000000-0000-4000-8000-000000000001', 'Dry store'),
  ('d0000000-0000-4000-8000-000000000008', 'Chocolate chips',   'ING-CHOCHIP','kg',     2, 420.00, 'b0000000-0000-4000-8000-000000000001', 'Dry store')
on conflict do nothing;

-- Products ---------------------------------------------------------------------
insert into public.products
  (id, category_id, name, sku, description, unit, selling_price, cost_price, min_stock_level, is_customizable) values
  ('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   'Chocolate Truffle Cake (1 kg)', 'CAKE-CHOC-1KG', 'Rich chocolate truffle cake, 1 kg',
   'piece', 899.00, 450.00, 2, true),
  ('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001',
   'Vanilla Cake (500 g)', 'CAKE-VAN-500G', 'Classic vanilla sponge cake, 500 g',
   'piece', 449.00, 220.00, 2, true),
  ('e0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003',
   'Butter Croissant', 'PASTRY-CROISSANT', 'Flaky butter croissant',
   'piece', 90.00, 40.00, 12, false),
  ('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000002',
   'Whole Wheat Bread Loaf', 'BREAD-WW-LOAF', 'Whole wheat sandwich loaf, 400 g',
   'piece', 60.00, 28.00, 10, false),
  ('e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000004',
   'Chocolate Chip Cookies (250 g)', 'COOKIE-CHOCHIP-250G', 'Chocolate chip cookies, 250 g pack',
   'pack', 180.00, 85.00, 8, false)
on conflict do nothing;

-- Recipes ----------------------------------------------------------------------
-- Yield = what one batch of the recipe makes. Ingredient quantities below
-- are for exactly that yield; production scales them automatically.
insert into public.recipes
  (id, product_id, name, yield_quantity, yield_unit, preparation_time_minutes, instructions) values
  ('f0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001',
   'Chocolate Truffle Cake — standard batch', 1, 'piece', 90,
   'Sample instructions: mix dry ingredients, fold in butter and eggs, bake, cool, layer with truffle ganache.'),
  ('f0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000003',
   'Butter Croissant — tray of 12', 12, 'piece', 150,
   'Sample instructions: laminate dough with butter, proof, shape, bake until golden.'),
  ('f0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000005',
   'Chocolate Chip Cookies — batch of 10 packs', 10, 'pack', 45,
   'Sample instructions: cream butter and sugar, add eggs and flour, fold in chips, portion and bake.')
on conflict do nothing;

insert into public.recipe_ingredients (id, recipe_id, ingredient_id, quantity, unit) values
  -- Chocolate truffle cake x1
  ('f1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 0.250, 'kg'),
  ('f1000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 0.200, 'kg'),
  ('f1000000-0000-4000-8000-000000000003', 'f0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000003', 0.150, 'kg'),
  ('f1000000-0000-4000-8000-000000000004', 'f0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000004', 4,     'piece'),
  ('f1000000-0000-4000-8000-000000000005', 'f0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000005', 0.050, 'kg'),
  ('f1000000-0000-4000-8000-000000000006', 'f0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000006', 0.100, 'litre'),
  -- Butter croissants x12
  ('f1000000-0000-4000-8000-000000000007', 'f0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 0.600, 'kg'),
  ('f1000000-0000-4000-8000-000000000008', 'f0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000003', 0.300, 'kg'),
  ('f1000000-0000-4000-8000-000000000009', 'f0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000006', 0.300, 'litre'),
  ('f1000000-0000-4000-8000-000000000010', 'f0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002', 0.060, 'kg'),
  ('f1000000-0000-4000-8000-000000000011', 'f0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000007', 0.012, 'kg'),
  -- Chocolate chip cookies x10 packs
  ('f1000000-0000-4000-8000-000000000012', 'f0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 1.250, 'kg'),
  ('f1000000-0000-4000-8000-000000000013', 'f0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000002', 0.800, 'kg'),
  ('f1000000-0000-4000-8000-000000000014', 'f0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000003', 0.600, 'kg'),
  ('f1000000-0000-4000-8000-000000000015', 'f0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000004', 5,     'piece'),
  ('f1000000-0000-4000-8000-000000000016', 'f0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000008', 0.500, 'kg')
on conflict do nothing;
