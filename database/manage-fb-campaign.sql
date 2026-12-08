create or replace function public.manage_fb_campaign(p_id uuid,p_expected_updated_at timestamptz,p_action text,p_values jsonb default '{}'::jsonb) returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare c public.fb_group_campaigns; v_status text; v_group text; v_post text; v_code text; v_title text; v_price integer; v_url text;
begin
 if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role','')<>'admin' then raise exception '僅限管理員操作'; end if;
 select * into c from public.fb_group_campaigns where id=p_id for update;
 if not found then raise exception '活動不存在或無權限'; end if;
 if c.updated_at is distinct from p_expected_updated_at then raise exception '活動已被其他操作更新，請重新整理'; end if;
 if p_action='archive' then
  if c.status='archived' then raise exception '活動已刪除'; end if;
  update public.fb_group_campaigns set status='archived',updated_at=clock_timestamp() where id=p_id;
 elsif p_action='restore' then
  if c.status<>'archived' then raise exception '活動並未刪除'; end if;
  update public.fb_group_campaigns set status='draft',updated_at=clock_timestamp() where id=p_id;
 elsif p_action='save' then
  if c.status='archived' then raise exception '請先還原活動'; end if;
  v_code=btrim(p_values->>'campaign_code');v_title=btrim(p_values->>'title');v_group=p_values->>'fb_group_id';v_post=p_values->>'fb_post_id';v_url=nullif(btrim(p_values->>'fb_post_url'),'');v_status=p_values->>'status';v_price=(p_values->>'unit_price_twd')::integer;
  if coalesce(length(v_code),0) not between 1 and 120 or coalesce(length(v_title),0) not between 1 and 300 or v_group is null or v_group !~ '^\d{5,30}$' or v_post is null or v_post !~ '^\d{5,30}$' or v_price is null or v_price<0 or v_status is null or v_status not in ('draft','open','closed') then raise exception '活動欄位格式不正確'; end if;
  if v_url is not null and v_url !~ ('^https://(www\.|m\.)?facebook\.com/groups/'||v_group||'/(permalink|posts)/'||v_post||'/?([?#][^[:space:]]*)?$') then raise exception '網址與社團／貼文 ID 不一致'; end if;
  if (v_code,v_group,v_post) is distinct from (c.campaign_code,c.fb_group_id,c.fb_post_id) then raise exception '活動編號、社團 ID 與貼文 ID 建立後不可更換，請另建活動'; end if;
  update public.fb_group_campaigns set campaign_code=v_code,title=v_title,fb_group_id=v_group,fb_post_id=v_post,fb_post_url=v_url,unit_price_twd=v_price,status=v_status,updated_at=clock_timestamp() where id=p_id;
 else raise exception '不支援的操作'; end if;
end $$;
revoke all on function public.manage_fb_campaign(uuid,timestamptz,text,jsonb) from public,anon;
grant execute on function public.manage_fb_campaign(uuid,timestamptz,text,jsonb) to authenticated;