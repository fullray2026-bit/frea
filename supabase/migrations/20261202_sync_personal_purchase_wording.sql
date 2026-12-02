alter table public.purchase_order_items add column if not exists receipt_original_snapshot jsonb;
comment on column public.purchase_order_items.receipt_original_snapshot is 'Original purchase description before automatic personal-item wording synchronization; accounting evidence retained.';
create or replace function public.sync_personal_purchase_wording()
returns trigger language plpgsql set search_path='' as $$
declare idx integer; prev jsonb; curr jsonb; k text; i public.purchase_order_items; b public.inventory_bindings; s public.inventory_skus; a public.purchase_order_allocations; ps jsonb;
begin
 if old.items is not distinct from new.items then return new;end if;
 if coalesce(auth.jwt()->'app_metadata'->>'role','')<>'admin' then return new;end if;
 -- Structural changes require the existing explicit removal/remapping workflow.
 if jsonb_array_length(old.items)<>jsonb_array_length(new.items) then return new;end if;
 for idx in 0..jsonb_array_length(new.items)-1 loop
 prev:=jsonb_build_object('name',old.items->idx->>'name','specification',old.items->idx->>'specification','quantity',old.items->idx->'quantity');
 curr:=public.inventory_source_snapshot('personal',new.id::text||':'||idx);
 if prev=curr or prev->'quantity' is distinct from curr->'quantity' then continue;end if;
 if nullif(btrim(curr->>'name'),'') is null or nullif(btrim(curr->>'specification'),'') is null then continue;end if;
 k:=new.id::text||':'||idx;
 select * into b from public.inventory_bindings where source_type='personal' and source_key=k for update;
 if b.id is null or b.purpose<>'sale' or b.source_snapshot is distinct from prev then continue;end if;
 select * into s from public.inventory_skus where id=b.sku_id for update;
 -- Never rename a shared regular-product SKU or a different customer's SKU.
 if s.id is null or s.personal_request_id is distinct from new.id or s.personal_item_index is distinct from idx or s.personal_snapshot is distinct from prev then continue;end if;
 perform 1 from public.purchase_order_items where personal_request_id=new.id and personal_item_index=idx order by id for update;
 perform 1 from public.purchase_order_allocations where personal_request_id=new.id and personal_item_index=idx order by id for update;
 if not exists(select 1 from public.purchase_order_items where personal_request_id=new.id and personal_item_index=idx)
 or (select coalesce(sum(order_quantity),0) from public.purchase_order_allocations where personal_request_id=new.id and personal_item_index=idx)<>(prev->>'quantity')::numeric
 or exists(select 1 from public.purchase_order_allocations x join public.purchase_order_items pi on pi.id=x.purchase_item_id
 where x.personal_request_id=new.id and x.personal_item_index=idx and
 (pi.personal_request_id is distinct from new.id or pi.personal_item_index is distinct from idx or x.order_snapshot is distinct from prev or x.sku_id is distinct from s.id or x.purchase_snapshot is distinct from public.inventory_source_snapshot('purchase',pi.id::text)))
 or exists(select 1 from public.purchase_order_items pi left join public.inventory_bindings pb on pb.source_type='purchase' and pb.source_key=pi.id::text join public.purchase_orders po on po.id=pi.purchase_order_id
 where pi.personal_request_id=new.id and pi.personal_item_index=idx and
 (po.status='cancelled' or pi.personal_snapshot is distinct from prev or pi.inventory_sku_id is distinct from s.id or pb.sku_id is distinct from s.id or pb.source_snapshot is distinct from public.inventory_source_snapshot('purchase',pi.id::text) or pb.purpose is distinct from 'sale'
 or (select coalesce(sum(quantity),0) from public.purchase_order_allocations where purchase_item_id=pi.id)<>pi.quantity))
 then continue;end if;
 update public.inventory_skus set product_name=curr->>'name',specification=curr->>'specification',personal_snapshot=curr where id=s.id;
 update public.inventory_bindings set source_snapshot=curr,note=concat_ws(E'\n',nullif(note,''),'代購名稱／規格同步，數量與原對應保留。') where id=b.id;
 for i in select * from public.purchase_order_items where personal_request_id=new.id and personal_item_index=idx order by id loop
 if i.receipt_original_snapshot is null then
 update public.purchase_orders set notes=concat_ws(E'\n',nullif(notes,''),'【原始進貨文字】'||coalesce(i.personal_snapshot->>'name','')||'｜'||coalesce(i.receipt_specification,i.personal_snapshot->>'specification','')),updated_at=clock_timestamp() where id=i.purchase_order_id;
 end if;
 update public.purchase_order_items set receipt_original_snapshot=coalesce(receipt_original_snapshot,jsonb_build_object('personal_snapshot',i.personal_snapshot,'receipt_specification',i.receipt_specification)),personal_snapshot=curr,
 receipt_specification=case when receipt_specification is null then null else curr->>'specification' end where id=i.id;
 ps:=public.inventory_source_snapshot('purchase',i.id::text);
 update public.inventory_bindings set source_snapshot=ps,note=concat_ws(E'\n',nullif(note,''),'沿用原代購品項，自動同步名稱／規格；原始文字已保留。') where source_type='purchase' and source_key=i.id::text;
 update public.purchase_order_allocations set purchase_snapshot=ps,order_snapshot=curr,note=concat_ws(E'\n',nullif(note,''),'名稱／規格自動同步；數量及成本不變。')
 where purchase_item_id=i.id and personal_request_id=new.id and personal_item_index=idx;
 end loop;
 end loop;
 return new;
end $$;
revoke all on function public.sync_personal_purchase_wording() from public,anon,authenticated;
create trigger sync_personal_purchase_wording after update of items on public.personal_shopping_requests for each row execute function public.sync_personal_purchase_wording();