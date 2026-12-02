-- Keep the synchronization invoker-scoped; existing admin-only RLS applies.
grant update (product_name,specification,personal_snapshot) on public.inventory_skus to authenticated;