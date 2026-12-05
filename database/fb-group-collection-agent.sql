create table public.fb_group_agent_connections(
 user_id uuid primary key references auth.users(id) on delete restrict,
 session_id text not null,
 updated_at timestamptz not null default now()
);
create table public.fb_group_collection_jobs(
 id uuid primary key,
 campaign_id uuid not null references public.fb_group_campaigns(id) on delete restrict,
 created_by uuid not null references auth.users(id) on delete restrict,
 expected_source jsonb not null,
 status text not null default 'starting' check(status in ('starting','running','waiting','unknown','completed','blocked','failed','cancelled')),
 session_id text,
 snapshot_id uuid references public.fb_group_comment_snapshots(id) on delete restrict,
 message text not null default '',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index fb_group_one_active_agent_job on public.fb_group_collection_jobs(created_by) where status in ('starting','running','waiting','unknown');
create index fb_group_agent_job_campaign on public.fb_group_collection_jobs(campaign_id,created_at desc);
create index fb_group_agent_job_snapshot on public.fb_group_collection_jobs(snapshot_id);
alter table public.fb_group_agent_connections enable row level security;
alter table public.fb_group_collection_jobs enable row level security;
revoke all on public.fb_group_agent_connections,public.fb_group_collection_jobs from public,anon,authenticated;
grant all on public.fb_group_agent_connections,public.fb_group_collection_jobs to service_role;
create function public.finish_fb_group_collection(p_job_id uuid,p_payload jsonb,p_hash text) returns uuid language plpgsql security invoker set search_path='' as $$
declare job public.fb_group_collection_jobs; campaign public.fb_group_campaigns; sid uuid;
begin
 select * into strict job from public.fb_group_collection_jobs where id=p_job_id for update;
 if job.status='completed' then return job.snapshot_id; end if;
 if job.status not in ('running','waiting') then raise exception '工作狀態不允許保存快照'; end if;
 select * into strict campaign from public.fb_group_campaigns where id=job.campaign_id for share;
 if campaign.fb_group_id<>p_payload->>'fb_group_id' or campaign.fb_post_id<>p_payload->>'fb_post_id' or campaign.fb_group_id<>job.expected_source->>'fb_group_id' or campaign.fb_post_id<>job.expected_source->>'fb_post_id' then raise exception '活動來源已改變或不符，已停止'; end if;
 if jsonb_typeof(p_payload->'comments')<>'array' or jsonb_array_length(p_payload->'comments')>5000 then raise exception '留言資料不正確'; end if;
 if (select count(*) from jsonb_array_elements(p_payload->'comments') c)<>(select count(distinct c->>'comment_id') from jsonb_array_elements(p_payload->'comments') c) then raise exception '留言 ID 不唯一'; end if;
 if p_hash !~ '^[0-9a-f]{64}$' then raise exception '快照雜湊不正確'; end if;
 perform pg_advisory_xact_lock(hashtextextended(job.campaign_id::text||p_hash,0));
 select id into sid from public.fb_group_comment_snapshots where campaign_id=job.campaign_id and snapshot_hash=p_hash order by created_at limit 1;
 if sid is null then
  insert into public.fb_group_comment_snapshots(campaign_id,snapshot_hash,is_complete,total_comments_seen,raw_payload,synced_by)
  values(job.campaign_id,p_hash,false,jsonb_array_length(p_payload->'comments'),p_payload,job.created_by) returning id into sid;
 end if;
 update public.fb_group_collection_jobs set status='completed',snapshot_id=sid,message='已保存待核對快照；未建立訂單或發送通知。',updated_at=now() where id=job.id;
 return sid;
end $$;
revoke all on function public.finish_fb_group_collection(uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.finish_fb_group_collection(uuid,jsonb,text) to service_role;
notify pgrst,'reload schema';
