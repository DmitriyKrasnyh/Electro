-- После 14. Общие права для кабинета, файлов и административных действий.
begin;
create schema if not exists electro_private;
revoke all on schema electro_private from public,anon,authenticated;
create table if not exists electro_private.organizations(
 name text primary key check(length(btrim(name)) between 1 and 90),
 plans boolean not null default true, documents boolean not null default true,
 photos boolean not null default true, enabled boolean not null default true
);
insert into electro_private.organizations(name)
select distinct raw_app_meta_data->>'electro_viewer' from auth.users
where raw_app_meta_data->>'electro_viewer' is not null on conflict do nothing;
alter table public.profiles add column if not exists viewer_org text;
alter table public.profiles add column if not exists suspended boolean not null default false;
revoke update on public.profiles from authenticated;
grant update(name) on public.profiles to authenticated;
update public.profiles p set viewer_org=u.raw_app_meta_data->>'electro_viewer'
from auth.users u where p.id=u.id and p.viewer_org is null and u.raw_app_meta_data->>'electro_viewer' is not null;

create or replace function public.create_profile() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.profiles(id,username,name,viewer_org) values
    (new.id,split_part(new.email,'@',1),coalesce(nullif(new.raw_app_meta_data->>'electro_name',''),split_part(new.email,'@',1)),new.raw_app_meta_data->>'electro_viewer')
    on conflict(id) do nothing;
  return new;
end $$;

create or replace function public.electro_access() returns text
language sql stable security definer set search_path='' as $$
 select case when p.suspended then null
   when p.viewer_org is null and u.raw_app_meta_data->>'electro_viewer' is null then 'crew'
   when o.enabled and u.raw_app_meta_data->>'electro_viewer' is not null then 'viewer' end
 from public.profiles p join auth.users u on u.id=p.id
 left join electro_private.organizations o on o.name=p.viewer_org where p.id=auth.uid()
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select is_admin and public.electro_access()='crew' from public.profiles where id=auth.uid()),false)
$$;

create or replace function public.manage_access(action text default 'list',payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare org text:=btrim(payload->>'name');
begin
 if not public.is_admin() then raise insufficient_privilege; end if;
 if action='add' then
   insert into electro_private.organizations(name) values(org);
 elsif action='rights' then
   update electro_private.organizations set plans=(payload->>'plans')::boolean,
    photos=(payload->>'photos')::boolean,documents=(payload->>'documents')::boolean,
    enabled=(payload->>'enabled')::boolean where name=org;
 elsif action='suspend' then
   update public.profiles set suspended=(payload->>'suspended')::boolean
    where id=(payload->>'id')::uuid and not is_admin;
   if not found then raise insufficient_privilege; end if;
 elsif action='assign' then
   update public.profiles set viewer_org=org where id=(payload->>'id')::uuid and viewer_org is not null
     and exists(select from electro_private.organizations where name=org);
   if not found then raise insufficient_privilege; end if;
 elsif action<>'list' then raise invalid_parameter_value;
 end if;
 return jsonb_build_object('orgs',array(select to_jsonb(o) from electro_private.organizations o order by name),
  'people',array(select to_jsonb(p) from public.profiles p order by name));
end $$;
revoke all on function public.manage_access(text,jsonb) from public,anon;
grant execute on function public.manage_access(text,jsonb) to authenticated;

-- Исходная выборка остаётся недоступна напрямую.
alter function public.portal_data() set schema electro_private;
alter function public.portal_file(text,text) set schema electro_private;
revoke execute on function electro_private.portal_data(), electro_private.portal_file(text,text) from public,anon,authenticated;
create function public.portal_file(bucket text,path text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles p join electro_private.organizations o on p.viewer_org=o.name
 where p.id=auth.uid() and public.electro_access()='viewer' and
 case bucket when 'plans' then o.plans when 'documents' then o.documents when 'photos' then o.photos else false end)
 and electro_private.portal_file(bucket,path)
$$;
-- Привязка политики к новой функции (после SET SCHEMA старый OID сохраняется).
drop policy portal_read on storage.objects;
create policy portal_read on storage.objects as restrictive for select to authenticated using
 ((select public.electro_access())='crew' or public.portal_file(bucket_id,name));
create function public.portal_data() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; org electro_private.organizations;
begin
 result:=electro_private.portal_data();
 if public.is_admin() then return result; end if;
 select o.* into strict org from public.profiles p join electro_private.organizations o on p.viewer_org=o.name where p.id=auth.uid();
 if not org.documents then result:=result||'{"documents":[]}'::jsonb; end if;
 if not org.photos then result:=result||'{"photos":[]}'::jsonb; end if;
 if not org.plans then result:=result||'{"floors":[]}'::jsonb; end if;
 return result || jsonb_build_object('organization',org.name,'permissions',to_jsonb(org));
end $$;
revoke all on function public.portal_data(),public.portal_file(text,text) from public,anon;
grant execute on function public.portal_data(),public.portal_file(text,text) to authenticated;

create table public.plan_features(
 id uuid primary key default gen_random_uuid(), floor text not null references public.floors(id) on delete cascade,
 kind text not null check(kind in ('equipment','cable','panel','photo')),
 title text not null check(length(btrim(title)) between 1 and 160),
 points jsonb not null check(jsonb_typeof(points)='array' and jsonb_array_length(points) between 1 and 500),
 ref text, author uuid default auth.uid() references public.profiles(id) on delete set null,
 created timestamptz not null default now());
alter table public.plan_features enable row level security;
revoke all on public.plan_features from public,anon,authenticated;
grant select,insert,delete on public.plan_features to authenticated;
create policy feature_read on public.plan_features for select to authenticated using ((select public.electro_access())='crew');
create policy feature_add on public.plan_features for insert to authenticated with check ((select public.electro_access())='crew' and author=auth.uid());
create policy feature_delete on public.plan_features for delete to authenticated using ((select public.electro_access())='crew' and (author=auth.uid() or public.is_admin()));
create index on public.plan_features(floor);
commit;
