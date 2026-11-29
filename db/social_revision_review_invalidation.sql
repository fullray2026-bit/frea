create or replace function social_private.invalidate_older_draft_reviews()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.social_jobs set state='stale',error='草稿已修改，請以新版本重新送審。',lease=null,lease_until=null,updated_at=clock_timestamp()
 where draft_id=new.id and draft_revision<>new.revision and state in ('notify','pending');
 return new;
end $$;
revoke all on function social_private.invalidate_older_draft_reviews() from public,anon,authenticated;
create trigger social_invalidate_old_reviews after update on public.social_drafts for each row when (old.revision is distinct from new.revision) execute function social_private.invalidate_older_draft_reviews();
