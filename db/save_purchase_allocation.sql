CREATE OR REPLACE FUNCTION public.save_purchase_allocation(p_value jsonb, p_expected_updated_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare a purchase_order_allocations; pb inventory_bindings; db inventory_bindings; target_snapshot jsonb; target_key text; iid uuid:=(p_value->>'id')::uuid;
begin
 if coalesce(auth.jwt()->'app_metadata'->>'role','')<>'admin' then raise exception '僅管理員可對應訂單' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(iid::text,2));
 select * into a from purchase_order_allocations where id=iid for update;
 if found then
  if a.purchase_item_id is distinct from (p_value->>'purchase_item_id')::uuid then raise exception '進貨來源不符';end if;
  if a.updated_at is distinct from p_expected_updated_at then
   if a.quantity=(p_value->>'quantity')::numeric and a.order_quantity=(p_value->>'order_quantity')::numeric and a.order_item_id is not distinct from nullif(p_value->>'order_item_id','')::bigint and
    a.personal_request_id is not distinct from nullif(p_value->>'personal_request_id','')::bigint and a.personal_item_index is not distinct from nullif(p_value->>'personal_item_index','')::integer
    and a.purchase_snapshot=p_value->'purchase_snapshot' and a.order_snapshot=p_value->'order_snapshot' then return to_jsonb(a);end if;
   raise exception '對應紀錄已更新，請重新載入';
  end if;
 elsif p_expected_updated_at is not null then raise exception '對應紀錄已移除，請重新載入';end if;

 -- An explicit allocation save also confirms the existing personal-to-stock mapping.
 -- Do not infer a new SKU or alter a shared SKU's specification.
 if nullif(p_value->>'personal_request_id','') is not null then
  target_key:=(p_value->>'personal_request_id')||':'||(p_value->>'personal_item_index');
  perform 1 from personal_shopping_requests where id=(p_value->>'personal_request_id')::bigint for update;
  target_snapshot:=inventory_source_snapshot('personal',target_key);
  if target_snapshot is distinct from p_value->'order_snapshot'
    or inventory_source_snapshot('purchase',p_value->>'purchase_item_id') is distinct from p_value->'purchase_snapshot'
  then raise exception '商品名稱、規格或數量已更新，請重新載入核對';end if;
  select * into pb from inventory_bindings where source_type='purchase' and source_key=p_value->>'purchase_item_id'
    and source_snapshot=p_value->'purchase_snapshot' and purpose='sale' for update;
  select * into db from inventory_bindings where source_type='personal' and source_key=target_key for update;
  if db.id is not null and db.source_snapshot is distinct from target_snapshot and pb.sku_id is not null then
   if db.purpose<>'sale' or db.sku_id is distinct from pb.sku_id then
    raise exception '既有庫存規格與進貨不同，請先核對商品，不可直接覆蓋規格';end if;
   if exists(select 1 from inventory_skus where id=db.sku_id and personal_request_id is not null) then
    raise exception '單次代購的原始規格已變更，請先在進貨編輯核對原代購明細';end if;
   update inventory_bindings set source_snapshot=target_snapshot,
    note=note||E'\n管理員儲存進貨對應時，同步確認代購商品名稱、規格與數量；沿用原庫存規格及換算比例。'
    where id=db.id;
  end if;
 end if;
 insert into purchase_order_allocations(id,purchase_item_id,order_item_id,personal_request_id,personal_item_index,quantity,order_quantity,purchase_snapshot,order_snapshot,note)
 values(iid,(p_value->>'purchase_item_id')::uuid,nullif(p_value->>'order_item_id','')::bigint,nullif(p_value->>'personal_request_id','')::bigint,nullif(p_value->>'personal_item_index','')::integer,
 (p_value->>'quantity')::numeric,(p_value->>'order_quantity')::numeric,p_value->'purchase_snapshot',p_value->'order_snapshot',coalesce(p_value->>'note',''))
 on conflict(id) do update set order_item_id=excluded.order_item_id,personal_request_id=excluded.personal_request_id,personal_item_index=excluded.personal_item_index,quantity=excluded.quantity,order_quantity=excluded.order_quantity,purchase_snapshot=excluded.purchase_snapshot,order_snapshot=excluded.order_snapshot,note=excluded.note returning * into a;
 return to_jsonb(a);
end $function$
