-- После 15–17. Совместимо с 18. При первом включении все внешние публикации закрыты.
begin;
create table electro_private.extra_materials(
 id uuid primary key default gen_random_uuid(), object text not null references public.objects(id),
 bucket text not null check(bucket in ('documents','photos')), title text not null, path text not null,
 room text references public.rooms(id) on delete set null, unique(bucket,path)
);
create table electro_private.material_events(
 seq bigint generated always as identity primary key,
 source text not null, bucket text not null, path text not null, audience text[] not null,
 actor uuid not null, actor_name text not null, happened timestamptz not null default now(),
 action text not null, category text, rooms text[] not null
);
create index material_latest on electro_private.material_events(source,seq desc);
create index material_paths on electro_private.material_events(bucket,path);
alter table electro_private.material_events enable row level security;
alter table electro_private.extra_materials enable row level security;

-- Отдельная версия для кабинета организаций. Смена оригинала не наследует права.
create view electro_private.sources as
with obj as (select id from public.objects order by created,id limit 1),
floors as (select f.* from public.floors f join obj on obj.id=f.object)
select 'doc:'||d.id||':'||d.file as source,'documents'::text as bucket,d.id,d.file as original,d.title,
 null::text as floor,null::text as room,null::text as system,coalesce(l.category,'Общие') as category,coalesce(l.rooms,'{}') as rooms
 from public.documents d join obj on d.object=obj.id left join public.portal_library l on l.document=d.id
union all select 'floor:'||id||':'||coalesce(plan,''),'plans',id,nullif(plan,''),name,id,null,null,null,'{}' from floors
union all select 'task:'||p.id||':'||p.file,'photos',p.id,p.file,t.title,t.floor,t.room,t.system,null,'{}'
 from public.photos p join public.tasks t on t.id=p.task join floors f on f.id=t.floor
union all select 'site:'||p.id||':'||p.file,'photos',p.id,p.file,'Скрытые работы',p.floor,p.room,p.system,null,'{}'
 from public.site_photos p join obj on p.object=obj.id
union all select 'extra:'||e.id,e.bucket,e.id::text,e.path,e.title,r.floor,e.room,null,'Общие','{}'
 from electro_private.extra_materials e join obj on obj.id=e.object left join public.rooms r on r.id=e.room;

create view electro_private.materials as
select s.source,s.bucket,s.id,s.original,s.title,s.floor,s.room,s.system,
 coalesce(e.category,s.category) category,coalesce(e.rooms,s.rooms) rooms,
 coalesce(e.path,s.original) file,coalesce(e.audience,'{}') audience,coalesce(e.seq,0) revision
from electro_private.sources s left join lateral
 (select * from electro_private.material_events where source=s.source order by seq desc limit 1) e on true;

create function electro_private.allowed(o electro_private.organizations,b text) returns boolean
language sql stable set search_path='' as $$
 select o.enabled and case b when 'documents' then o.documents when 'photos' then o.photos when 'plans' then o.plans else false end
$$;

create or replace function public.portal_file(bucket text,path text) returns boolean
language sql stable security definer set search_path='' as $$
 select public.electro_access()='viewer' and exists(
 select from electro_private.materials m join public.profiles p on p.id=auth.uid()
 join electro_private.organizations o on p.viewer_org=o.name
 where m.bucket=$1 and m.file=$2 and o.name=any(m.audience) and electro_private.allowed(o,m.bucket))
$$;

create function electro_private.snapshot(target text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare base jsonb; org electro_private.organizations;
begin
 base:=electro_private.portal_data();
 if target is not null then
   select * into strict org from electro_private.organizations where name=target and enabled;
   base:=base||jsonb_build_object('organization',org.name,'permissions',to_jsonb(org));
 elsif not public.is_admin() then raise insufficient_privilege;
 end if;
 return (with visible as (
   select m.* from electro_private.materials m where m.file is not null and exists(
   select from electro_private.organizations o where (target is null or o.name=target)
   and o.name=any(m.audience) and electro_private.allowed(o,m.bucket)))
 select base||jsonb_build_object(
 'floors',array(select jsonb_set(f,'{plan}',coalesce(to_jsonb(v.file),'null'::jsonb))
   from jsonb_array_elements(base->'floors') f left join visible v on v.bucket='plans' and v.floor=f->>'id'
   where target is null or org.plans),
 'photos',array(select jsonb_build_object('file',file,'title',title,'room',room) from visible where bucket='photos' order by revision desc),
 'documents',array(select jsonb_build_object('file',file,'title',title,'id',id,'rooms',rooms,'category',category) from visible where bucket='documents' order by title)));
end $$;

create or replace function public.portal_data() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare target text;
begin
 if not public.is_admin() then
   if public.electro_access() is distinct from 'viewer' then raise insufficient_privilege; end if;
   select viewer_org into strict target from public.profiles where id=auth.uid();
 end if;
 return electro_private.snapshot(target);
end $$;

-- Только администратор. Все изменения пакета атомарны, ревизия защищает от перезаписи чужой правки.
create function public.publications(action text default 'list',payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare m electro_private.materials; item jsonb; recipients text[]; dest text; who text;
 obj text; k text; b text:=payload->>'bucket'; base jsonb; title text; room_id text;
begin
 if not public.is_admin() then raise insufficient_privilege; end if;
 if action='preview' then return electro_private.snapshot(payload->>'org'); end if;
 if action='history' then
   return to_jsonb(array(select jsonb_build_object('file',path,'when',happened,'by',actor_name,'action',e.action,'audience',audience)
   from electro_private.material_events e where source=payload->>'source' order by seq desc));
 end if;
 if action not in ('list','upload','replace','restore','access','metadata') or action is null then raise invalid_parameter_value; end if;
 if action<>'list' then
   perform pg_advisory_xact_lock(190017);
   select name into strict who from public.profiles where id=auth.uid();
   select id into strict obj from public.objects order by created,id limit 1;
   if action in ('upload','replace') then
     dest:=payload->>'path';
     if dest !~ '^publications/[a-z0-9-]+[.](pdf|jpg|png|webp)$'
       or not exists(select from storage.objects where bucket_id=b and name=dest)
       or exists(select from electro_private.material_events where path=dest and bucket=b)
       or exists(select from electro_private.sources where original=dest and bucket=b) then raise invalid_parameter_value; end if;
   end if;
   if action='upload' then
     title:=btrim(payload->>'title'); room_id:=nullif(payload->>'room','');
     if length(title) not between 1 and 150 or (room_id is not null and not exists(
       select from public.rooms r join public.floors f on f.id=r.floor where r.id=room_id and f.object=obj)) then raise invalid_parameter_value; end if;
     insert into electro_private.extra_materials(object,bucket,path,title,room) values(obj,b,dest,title,room_id)
       returning 'extra:'||id into k;
     payload:=jsonb_build_object('items',jsonb_build_array(jsonb_build_object('source',k,'revision',0)));
   end if;
   if coalesce(jsonb_array_length(payload->'items'),0)=0 or (action<>'access' and jsonb_array_length(payload->'items')<>1) then raise invalid_parameter_value; end if;
   for item in select * from jsonb_array_elements(payload->'items') loop
     select * into strict m from electro_private.materials where source=item->>'source';
     if m.revision is distinct from (item->>'revision')::bigint then raise exception 'stale_revision'; end if;
     recipients:='{}';
     if action='access' then
       if jsonb_typeof(payload->'audience') is distinct from 'array' then raise invalid_parameter_value; end if;
       dest:=m.file;
       recipients:=array(select distinct value from jsonb_array_elements_text(payload->'audience') order by value);
       if exists(select from unnest(recipients) n where not exists(
         select from electro_private.organizations o where o.name=n and electro_private.allowed(o,m.bucket))) then raise invalid_parameter_value; end if;
     elsif action='metadata' then
       if m.bucket<>'documents' then raise invalid_parameter_value; end if;
       m.category:=btrim(payload->>'category');
       m.rooms:=array(select distinct value from jsonb_array_elements_text(payload->'rooms'));
       if coalesce(length(m.category),0) not between 1 and 80 or exists(select from unnest(m.rooms) n where not exists(
        select from public.rooms r join public.floors f on f.id=r.floor where r.id=n and f.object=obj)) then raise invalid_parameter_value; end if;
       dest:=m.file; recipients:=m.audience;
     elsif action='restore' then
       dest:=payload->>'path';
       if dest is distinct from m.original and not exists(select from electro_private.material_events where source=m.source and path=dest) then raise invalid_parameter_value; end if;
     elsif m.bucket is distinct from b then raise invalid_parameter_value;
     end if;
     if dest is null then raise invalid_parameter_value; end if;
     insert into electro_private.material_events(source,bucket,path,audience,actor,actor_name,action,category,rooms)
       values(m.source,m.bucket,dest,recipients,auth.uid(),who,action,m.category,m.rooms);
   end loop;
 end if;
 base:=electro_private.portal_data();
 return jsonb_build_object('rooms',base->'rooms','floors',base->'floors',
 'orgs',array(select to_jsonb(o) from electro_private.organizations o order by name),
 'files',array(select to_jsonb(v) from electro_private.materials v order by v.revision desc,v.title,v.source));
end $$;
revoke all on function electro_private.snapshot(text),electro_private.allowed(electro_private.organizations,text) from public,anon,authenticated;
revoke all on function public.publications(text,jsonb) from public,anon;
grant execute on function public.publications(text,jsonb) to authenticated;
-- Старые версии не должны исчезать при очистке документов через клиент.
create policy protect_publication_versions on storage.objects as restrictive for delete to authenticated
 using (bucket_id not in ('photos','documents','plans') or name not like 'publications/%');
revoke insert,delete on public.portal_photos from authenticated;
commit;
