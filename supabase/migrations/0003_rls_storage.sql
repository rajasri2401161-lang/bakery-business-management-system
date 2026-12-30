-- ============================================================================
-- 0003_rls_storage.sql
-- Bakery Business Management System — role helpers, auth profile trigger,
-- Row Level Security on every table, and the bakery-images storage bucket.
--
-- ROLE MODEL
--   admin    : everything, including managing profiles/roles
--   manager  : can_manage() — write + delete operational data
--   baker    : can_write()  — create/update operational data
--   staff    : can_write()
--   delivery : read operational data, update deliveries, complete_delivery()
--   viewer   : read-only
--   (is_active = false on a profile removes all access, whatever the role)
--
-- Anonymous (not signed in) users get NO access to any business table.
-- The only public surface is reading images from the bakery-images bucket.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Role helper functions.
-- SECURITY DEFINER so they can read profiles without recursing into the
-- profiles RLS policies that themselves call these helpers. STABLE because
-- the answer cannot change within a single statement. search_path is pinned
-- to public so a caller cannot shadow the profiles table.
-- ----------------------------------------------------------------------------
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select p.role
  from public.profiles p
  where p.id = auth.uid() and p.is_active;
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_user_role() = 'admin';
$$;

create or replace function public.can_manage()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_user_role() in ('admin', 'manager');
$$;

create or replace function public.can_write()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_user_role() in ('admin', 'manager', 'baker', 'staff');
$$;

-- RLS policies are evaluated as the calling role, so authenticated users
-- need EXECUTE on the helpers; anon/public do not.
revoke all on function public.current_user_role() from public, anon;
revoke all on function public.is_active_user() from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.can_manage() from public, anon;
revoke all on function public.can_write() from public, anon;
grant execute on function public.current_user_role() to authenticated;
grant execute on function public.is_active_user() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.can_manage() to authenticated;
grant execute on function public.can_write() to authenticated;

-- ----------------------------------------------------------------------------
-- Auth trigger: create a profile whenever a Supabase Auth user is created.
-- The FIRST profile ever created becomes admin (so srii, signing up first,
-- owns the system); everyone after that starts as staff and an admin can
-- promote them. full_name / phone are read from the sign-up metadata
-- (raw_user_meta_data) when the frontend supplies them.
--
-- Known, accepted race: two users signing up at the exact same instant on a
-- brand-new project could both see an empty profiles table and both become
-- admin. For a single bakery this is a non-issue in practice; if it ever
-- happens, demote the extra admin from the profiles table.
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, phone, role, is_active)
  values (
    new.id,
    new.email,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(new.raw_user_meta_data ->> 'name', ''),
      split_part(new.email, '@', 1)
    ),
    nullif(new.raw_user_meta_data ->> 'phone', ''),
    case when exists (select 1 from public.profiles) then 'staff' else 'admin' end,
    true
  )
  on conflict do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- Profile escalation guards.
-- RLS alone cannot stop a user updating their OWN row's role column, so:
--   * INSERT guard: a signed-in non-admin who inserts a profile row
--     directly (the auth trigger normally does this for them) is forced to
--     role='staff'. auth.uid() is null for the auth trigger / SQL editor /
--     service-role contexts, which are trusted and left alone.
--   * UPDATE guard: only an admin may change role or is_active, and the
--     last active admin cannot demote or deactivate themselves (which
--     would lock everyone out of role management).
-- ----------------------------------------------------------------------------
create or replace function public.guard_profile_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role := 'staff';
    new.is_active := true;
  end if;
  return new;
end;
$$;

create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role
       or new.is_active is distinct from old.is_active then
      raise exception 'Only an admin can change a user role or active status'
        using errcode = '42501';
    end if;
  end if;

  if old.role = 'admin' and old.is_active
     and (new.role <> 'admin' or not new.is_active)
     and not exists (
       select 1 from public.profiles p
       where p.id <> old.id and p.role = 'admin' and p.is_active
     ) then
    raise exception 'Cannot demote or deactivate the last active admin'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_profile_insert() from public, anon, authenticated;
revoke all on function public.guard_profile_update() from public, anon, authenticated;

drop trigger if exists trg_profiles_guard_insert on public.profiles;
create trigger trg_profiles_guard_insert
  before insert on public.profiles
  for each row execute function public.guard_profile_insert();

drop trigger if exists trg_profiles_guard_update on public.profiles;
create trigger trg_profiles_guard_update
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- ----------------------------------------------------------------------------
-- Enable RLS on every public table and set table privileges.
-- Privileges are the coarse gate (authenticated may attempt DML, anon may
-- not); the policies below are the real per-row rules.
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'customers', 'product_categories', 'products', 'suppliers',
    'ingredients', 'recipes', 'recipe_ingredients', 'orders', 'order_items',
    'custom_cake_details', 'order_status_history', 'production_orders',
    'purchases', 'purchase_items', 'raw_inventory_batches',
    'finished_inventory_batches', 'inventory_transactions',
    'production_ingredients', 'sales', 'sale_items', 'payments',
    'deliveries', 'waste_records', 'expenses', 'notifications',
    'costing_records'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('revoke all on table public.%I from anon', t);
  end loop;
end;
$$;

grant usage on schema public to authenticated;
grant usage, select on sequence public.order_number_seq to authenticated;
grant usage, select on sequence public.purchase_number_seq to authenticated;
grant usage, select on sequence public.production_number_seq to authenticated;
grant usage, select on sequence public.sale_number_seq to authenticated;
revoke all on sequence public.order_number_seq from anon;
revoke all on sequence public.purchase_number_seq from anon;
revoke all on sequence public.production_number_seq from anon;
revoke all on sequence public.sale_number_seq from anon;

-- ----------------------------------------------------------------------------
-- Standard operational-table policies:
--   SELECT : any active signed-in user (including viewer and delivery)
--   INSERT : can_write()  (admin / manager / baker / staff)
--   UPDATE : can_write()
--   DELETE : can_manage() (admin / manager) — prefer is_active soft-delete
-- Applied to every operational table; profiles, notifications and
-- deliveries get tailored policies below.
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'customers', 'product_categories', 'products', 'suppliers',
    'ingredients', 'recipes', 'recipe_ingredients', 'orders', 'order_items',
    'custom_cake_details', 'order_status_history', 'production_orders',
    'purchases', 'purchase_items', 'raw_inventory_batches',
    'finished_inventory_batches', 'inventory_transactions',
    'production_ingredients', 'sales', 'sale_items', 'payments',
    'waste_records', 'expenses', 'costing_records'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format(
      'create policy %I on public.%I for select to authenticated '
      'using (public.is_active_user())', t || '_select', t);

    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated '
      'with check (public.can_write())', t || '_insert', t);

    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format(
      'create policy %I on public.%I for update to authenticated '
      'using (public.can_write()) with check (public.can_write())',
      t || '_update', t);

    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated '
      'using (public.can_manage())', t || '_delete', t);
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- deliveries: like operational tables, except the delivery role may also
-- UPDATE deliveries (mark out-for-delivery / delivered from their screen).
-- complete_delivery() in 0004 likewise accepts the delivery role.
-- ----------------------------------------------------------------------------
drop policy if exists deliveries_select on public.deliveries;
create policy deliveries_select on public.deliveries
  for select to authenticated
  using (public.is_active_user());

drop policy if exists deliveries_insert on public.deliveries;
create policy deliveries_insert on public.deliveries
  for insert to authenticated
  with check (public.can_write());

drop policy if exists deliveries_update on public.deliveries;
create policy deliveries_update on public.deliveries
  for update to authenticated
  using (public.can_write() or public.current_user_role() = 'delivery')
  with check (public.can_write() or public.current_user_role() = 'delivery');

drop policy if exists deliveries_delete on public.deliveries;
create policy deliveries_delete on public.deliveries
  for delete to authenticated
  using (public.can_manage());

-- ----------------------------------------------------------------------------
-- profiles:
--   SELECT : own row, or admin/manager (staff list screens)
--   INSERT : own row (normally done by the auth trigger) or admin;
--            the insert guard forces non-admin inserts to role='staff'
--   UPDATE : own row or admin; the update guard blocks role/is_active
--            self-escalation
--   DELETE : admin only (deleting the auth user also cascades here)
-- ----------------------------------------------------------------------------
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.can_manage());

drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles
  for insert to authenticated
  with check (id = auth.uid() or public.is_admin());

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

drop policy if exists profiles_delete on public.profiles;
create policy profiles_delete on public.profiles
  for delete to authenticated
  using (public.is_admin());

-- ----------------------------------------------------------------------------
-- notifications:
--   SELECT : broadcast (user_id null) or own, for active users
--   INSERT : can_write() (refresh_notifications() runs as definer anyway)
--   UPDATE : own rows (mark read); managers may also update broadcasts.
--            Note a broadcast row has one shared is_read flag — marking a
--            broadcast read for yourself is a frontend concern (filter by
--            created_at / keep a local read list) unless per-user rows are
--            created instead.
--   DELETE : can_manage()
-- ----------------------------------------------------------------------------
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications
  for select to authenticated
  using (public.is_active_user() and (user_id is null or user_id = auth.uid()));

drop policy if exists notifications_insert on public.notifications;
create policy notifications_insert on public.notifications
  for insert to authenticated
  with check (public.can_write());

drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications
  for update to authenticated
  using ((user_id = auth.uid() and public.is_active_user()) or public.can_manage())
  with check ((user_id = auth.uid() and public.is_active_user()) or public.can_manage());

drop policy if exists notifications_delete on public.notifications;
create policy notifications_delete on public.notifications
  for delete to authenticated
  using (public.can_manage());

-- ----------------------------------------------------------------------------
-- Storage: bakery-images bucket (product photos, custom-cake reference
-- images). Public READ so product images can be shown without signing URLs;
-- writes restricted to can_write() users. Do not put anything private in
-- this bucket.
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('bakery-images', 'bakery-images', true)
on conflict (id) do update set public = true;

drop policy if exists bakery_images_public_read on storage.objects;
create policy bakery_images_public_read on storage.objects
  for select to public
  using (bucket_id = 'bakery-images');

drop policy if exists bakery_images_insert on storage.objects;
create policy bakery_images_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'bakery-images' and public.can_write());

drop policy if exists bakery_images_update on storage.objects;
create policy bakery_images_update on storage.objects
  for update to authenticated
  using (bucket_id = 'bakery-images' and public.can_write())
  with check (bucket_id = 'bakery-images' and public.can_write());

drop policy if exists bakery_images_delete on storage.objects;
create policy bakery_images_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'bakery-images' and public.can_write());
