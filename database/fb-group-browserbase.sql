alter table public.fb_group_collection_jobs add column if not exists provider text not null default 'openai' check(provider in ('openai','browserbase'));
alter table public.fb_group_collection_jobs add column if not exists provider_run_id text;
create table public.fb_group_browserbase_accounts(
 user_id uuid primary key references auth.users(id) on delete restrict,
 secret_id uuid not null references vault.secrets(id) on delete restrict,
 context_id text,
 agent_id text,
 updated_at timestamptz not null default now()
);
alter table public.fb_group_browserbase_accounts enable row level security;
revoke all on public.fb_group_browserbase_accounts from public,anon,authenticated;
grant select,insert,update on public.fb_group_browserbase_accounts to service_role;
create function public.save_fb_browserbase_key(p_user_id uuid,p_key text) returns boolean language plpgsql security invoker set search_path='' as $$
declare account public.fb_group_browserbase_accounts; secret uuid; same boolean;
begin
 if p_key !~ '^bb_live_[a-zA-Z0-9_-]{16,250}$' then raise exception '服務憑證格式不正確'; end if;
 perform pg_advisory_xact_lock(hashtextextended('frea-browserbase:'||p_user_id::text,0));
 if exists(select 1 from public.fb_group_collection_jobs where created_by=p_user_id and status in ('starting','running','waiting','unknown')) then raise exception '請先結束正在執行的收單工作'; end if;
 select * into account from public.fb_group_browserbase_accounts where user_id=p_user_id for update;
 if found then
  select decrypted_secret=p_key into same from vault.decrypted_secrets where id=account.secret_id;
  if same then return true; end if;
  perform vault.update_secret(account.secret_id,p_key);
  update public.fb_group_browserbase_accounts set context_id=null,agent_id=null,updated_at=now() where user_id=p_user_id;
 else
  secret:=vault.create_secret(p_key,'frea-browserbase-'||p_user_id::text,'Browserbase credential for authorized frea collection');
  insert into public.fb_group_browserbase_accounts(user_id,secret_id) values(p_user_id,secret);
 end if;
 return true;
end $$;
create function public.read_fb_browserbase_key(p_user_id uuid) returns text language sql security invoker set search_path='' as $$
 select v.decrypted_secret from public.fb_group_browserbase_accounts a join vault.decrypted_secrets v on v.id=a.secret_id where a.user_id=p_user_id;
$$;
revoke all on function public.save_fb_browserbase_key(uuid,text),public.read_fb_browserbase_key(uuid) from public,anon,authenticated;
grant execute on function public.save_fb_browserbase_key(uuid,text),public.read_fb_browserbase_key(uuid) to service_role;
notify pgrst,'reload schema';
