create table public.fb_group_comment_review_events (
 id uuid primary key default gen_random_uuid(),
 snapshot_id uuid not null references public.fb_group_comment_snapshots(id) on delete restrict,
 comment_id text not null check(length(comment_id) between 1 and 300),
 review_kind text not null check(review_kind in ('duplicate','edited')),
 decision text not null,
 previous_event_id uuid references public.fb_group_comment_review_events(id) on delete restrict,
 reason text not null default '' check(length(reason)<=1000),
 actor_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
 created_at timestamptz not null default clock_timestamp(),
 check((review_kind='duplicate' and decision in ('keep','exclude')) or (review_kind='edited' and decision='reviewed'))
);
create index fb_group_review_lookup on public.fb_group_comment_review_events(snapshot_id,comment_id,review_kind,created_at desc,id desc);
create index fb_group_review_previous on public.fb_group_comment_review_events(previous_event_id);
create index fb_group_review_actor on public.fb_group_comment_review_events(actor_id);
alter table public.fb_group_comment_review_events enable row level security;
revoke all on public.fb_group_comment_review_events from anon,authenticated;
grant select,insert on public.fb_group_comment_review_events to authenticated;
create policy review_admin_read on public.fb_group_comment_review_events for select to authenticated using ((select auth.jwt())->'app_metadata'->>'role'='admin');
create policy review_admin_insert on public.fb_group_comment_review_events for insert to authenticated with check ((select auth.jwt())->'app_metadata'->>'role'='admin' and actor_id=(select auth.uid()));
create function public.validate_fb_comment_review() returns trigger language plpgsql security invoker set search_path='' as $$
declare payload jsonb; target jsonb; latest uuid; eligible boolean;
begin
 if tg_op<>'INSERT' then raise exception '核對紀錄只能新增，不可修改或刪除'; end if;
 if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role','')<>'admin' then raise exception '僅限管理員保存核對決定'; end if;
 select raw_payload into payload from public.fb_group_comment_snapshots where id=new.snapshot_id;
 if payload is null then raise exception '找不到可存取的快照'; end if;
 select c into target from jsonb_array_elements(payload->'comments') c where c->>'comment_id'=new.comment_id;
 if target is null then raise exception '留言不屬於此快照'; end if;
 if (select count(*) from jsonb_array_elements(payload->'comments') c where c->>'comment_id'=new.comment_id)<>1 then raise exception '留言識別不唯一，禁止核對'; end if;
 select exists(select 1 from jsonb_array_elements(coalesce(payload->'anomalies','[]'::jsonb)) a where a->'comment_ids' ? new.comment_id and a->>'type'=case new.review_kind when 'duplicate' then 'same_author_same_text_distinct_ids' else 'edited_comment' end) into eligible;
 if new.review_kind='edited' and target->'edited'='true'::jsonb then eligible:=true; end if;
 if not eligible then raise exception '此留言沒有對應的異常標記'; end if;
 perform pg_advisory_xact_lock(hashtextextended(new.snapshot_id::text||':'||new.comment_id||':'||new.review_kind,0));
 select id into latest from public.fb_group_comment_review_events where snapshot_id=new.snapshot_id and comment_id=new.comment_id and review_kind=new.review_kind order by created_at desc,id desc limit 1;
 if new.previous_event_id is distinct from latest then raise exception '核對決定已更新，請重新整理後再核對'; end if;
 new.actor_id:=auth.uid();
 new.created_at:=clock_timestamp();
 return new;
end $$;
revoke all on function public.validate_fb_comment_review() from public,anon,authenticated;
create trigger validate_fb_comment_review before insert or update or delete on public.fb_group_comment_review_events for each row execute function public.validate_fb_comment_review();
notify pgrst,'reload schema';
