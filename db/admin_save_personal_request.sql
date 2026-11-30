CREATE OR REPLACE FUNCTION public.admin_save_personal_request(p_id bigint, p_expected_updated_at timestamp with time zone, p_changes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare existing public.personal_shopping_requests%rowtype; saved public.personal_shopping_requests%rowtype; index_map jsonb; ref_index integer; old_index integer; last_index integer := -1; entry jsonb;
begin
 if coalesce(auth.jwt()->'app_metadata'->>'role','')<>'admin' then raise exception 'Admin access required' using errcode='42501';end if;
 if p_expected_updated_at is null then raise exception 'Missing expected version' using errcode='22023';end if;
 if jsonb_typeof(p_changes) is distinct from 'object' or jsonb_typeof(p_changes->'items') is distinct from 'array' or jsonb_typeof(p_changes->'quote_details') is distinct from 'object' then raise exception 'Invalid personal request data' using errcode='22023';end if;
 if (p_changes->>'status') is null or (p_changes->>'status') not in ('new','reviewing','quoted','confirmed','purchased','shipped','shipped_unpaid','payment_received','completed','cancelled') then raise exception 'Invalid status' using errcode='22023';end if;
 if (p_changes->>'quote_amount') is null or (p_changes->>'quote_amount')::numeric<0 or (p_changes->>'quote_amount')::numeric<>trunc((p_changes->>'quote_amount')::numeric) then raise exception 'Invalid quote amount' using errcode='22023';end if;
 select * into existing from public.personal_shopping_requests where id=p_id for update;
 if not found then raise exception 'Personal request not found' using errcode='P0002';end if;
 if existing.updated_at<>p_expected_updated_at then raise exception '此代購單已被其他視窗更新，請保留目前輸入並重新核對。' using errcode='PT409';end if;

 if jsonb_array_length(p_changes->'items')<1 then raise exception '代購單至少保留一項商品。' using errcode='22023';end if;
 index_map:=p_changes->'item_original_indices';
 if index_map is not null then
  if jsonb_typeof(index_map)<>'array' or jsonb_array_length(index_map)<>jsonb_array_length(p_changes->'items') then raise exception 'Invalid item index map' using errcode='22023';end if;
  for entry in select value from jsonb_array_elements(index_map) loop
   if entry<>'null'::jsonb then
    if jsonb_typeof(entry)<>'number' or (entry::text)::numeric<>trunc((entry::text)::numeric) then raise exception 'Invalid item index' using errcode='22023';end if;
    old_index:=(entry::text)::integer;
    if old_index<=last_index or old_index>=jsonb_array_length(existing.items) then raise exception 'Invalid item order' using errcode='22023';end if;
    last_index:=old_index;
   end if;
  end loop;
 end if;
 if index_map is not null or jsonb_array_length(p_changes->'items')<>jsonb_array_length(existing.items) then
  for ref_index in
   select personal_item_index from public.purchase_order_allocations where personal_request_id=p_id
   union
   select substring(source_key from length(p_id::text)+2)::integer from public.inventory_bindings
    where source_type='personal' and source_key like p_id::text||':%' and substring(source_key from length(p_id::text)+2) ~ '^[0-9]+$'
  loop
   if (index_map is not null and (index_map->ref_index is distinct from to_jsonb(ref_index)))
      or (index_map is null and existing.items->ref_index is distinct from p_changes->'items'->ref_index) then
    raise exception '此商品或後續商品已有進貨／庫存對應，請先解除受影響商品的對應，再刪除並重新對應。' using errcode='23514';
   end if;
  end loop;
 end if;

 update public.personal_shopping_requests set status=p_changes->>'status',items=p_changes->'items',quote_amount=(p_changes->>'quote_amount')::integer,quote_details=jsonb_set(p_changes->'quote_details','{fulfillment_shipped}',to_jsonb(case when p_changes->>'status' in ('shipped','shipped_unpaid','completed') then true when p_changes->>'status'='payment_received' then existing.status in ('shipped','shipped_unpaid','completed') or (existing.status='payment_received' and coalesce(existing.quote_details->'fulfillment_shipped'='true'::jsonb,false)) else false end)),admin_note=coalesce(p_changes->>'admin_note',''),updated_at=greatest(clock_timestamp(),existing.updated_at+interval '1 microsecond') where id=p_id returning * into saved;
 return to_jsonb(saved);
end $function$
