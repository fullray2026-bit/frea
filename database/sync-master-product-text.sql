-- Names and specifications flow from the master to linked storefront products.
-- Existing orders retain their stored snapshots. No historical data backfill.
create or replace function private.sync_master_product_text()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  update public.products
     set name = new.name,
         specification = new.specification,
         updated_at = now()
   where product_master_id = new.id
     and (name is distinct from new.name
       or specification is distinct from new.specification);
  return null;
end;
$function$;

create trigger product_master_sync_product_text
after update of name, specification on public.product_master
for each row
when (old.name is distinct from new.name
   or old.specification is distinct from new.specification)
execute function private.sync_master_product_text();

comment on function private.sync_master_product_text() is
'Sync changed master name/specification to linked products only; preserve order snapshots, prices, variants and stock.';
