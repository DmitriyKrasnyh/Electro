-- После 20. Доступ конкретного сотрудника к объекту дополняет публикации для организации.
begin;
create table electro_private.project_members (
 project text references public.objects(id) on delete cascade,
 manager uuid references public.profiles(id) on delete cascade,
 primary key(project,manager)
);
alter table electro_private.project_members enable row level security;
revoke all on electro_private.project_members from public,anon,authenticated;
insert into electro_private.project_members(project,manager)
 select o.id,p.id from (select id from public.objects order by created,id limit 1) o
 cross join public.profiles p where p.viewer_org is not null;

create function public.project_admin(action text default 'list',payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare obj text:=payload->>'project'; who uuid; title text; new_project public.objects;
begin
 if not public.is_admin() then raise insufficient_privilege; end if;
 if action='create' then
   title:=btrim(payload->>'name');
   if title is null or length(title) not between 1 and 150 or length(payload->>'address')>250 then raise invalid_parameter_value; end if;
   perform pg_advisory_xact_lock(210001);
   if exists(select from public.objects where lower(btrim(name))=lower(title)) then raise unique_violation; end if;
   insert into public.objects(name,address) values(title,btrim(coalesce(payload->>'address',''))) returning * into new_project;
   obj:=new_project.id;
 elsif action='set' then
   who:=(payload->>'manager')::uuid;
   if not exists(select from public.profiles where id=who and viewer_org is not null)
    or not exists(select from public.objects where id=obj)
    or jsonb_typeof(payload->'enabled') is distinct from 'boolean' then raise invalid_parameter_value; end if;
   if (payload->>'enabled')::boolean then
     insert into electro_private.project_members values(obj,who) on conflict do nothing;
   else
     delete from electro_private.project_members where project=obj and manager=who;
   end if;
 elsif action is distinct from 'list' then raise invalid_parameter_value;
 end if;
 return jsonb_build_object('created',to_jsonb(new_project),'managers',array(
   select jsonb_build_object('id',p.id,'name',p.name,'username',p.username,'org',p.viewer_org,'suspended',p.suspended,
   'projects',array(select project from electro_private.project_members where manager=p.id))
   from public.profiles p where viewer_org is not null order by p.name,p.username));
end $$;
revoke all on function public.project_admin(text,jsonb) from public,anon;
grant execute on function public.project_admin(text,jsonb) to authenticated;

create or replace view electro_private.sources as
with obj as (select id from public.objects),
floors as (select f.* from public.floors f join obj on obj.id=f.object)
select 'doc:'||d.id||':'||d.file as source,'documents'::text as bucket,d.id,d.file as original,d.title,
 null::text as floor,null::text as room,null::text as system,coalesce(l.category,'Общие') as category,coalesce(l.rooms,'{}') as rooms,d.object as project
 from public.documents d join obj on d.object=obj.id left join public.portal_library l on l.document=d.id
union all select 'floor:'||id||':'||coalesce(plan,''),'plans',id,nullif(plan,''),name,id,null,null,null,'{}',object from floors
union all select 'task:'||p.id||':'||p.file,'photos',p.id,p.file,t.title,t.floor,t.room,t.system,null,'{}',f.object
 from public.photos p join public.tasks t on t.id=p.task join floors f on f.id=t.floor
union all select 'site:'||p.id||':'||p.file,'photos',p.id,p.file,'Скрытые работы',p.floor,p.room,p.system,null,'{}',p.object
 from public.site_photos p join obj on p.object=obj.id
union all select 'extra:'||e.id,e.bucket,e.id::text,e.path,e.title,r.floor,e.room,null,'Общие','{}',e.object
 from electro_private.extra_materials e join obj on obj.id=e.object left join public.rooms r on r.id=e.room;

create or replace view electro_private.materials as
select s.source,s.bucket,s.id,s.original,s.title,s.floor,s.room,s.system,
 coalesce(e.category,s.category) category,coalesce(e.rooms,s.rooms) rooms,
 coalesce(e.path,s.original) file,coalesce(e.audience,'{}') audience,coalesce(e.seq,0) revision,s.project
from electro_private.sources s left join lateral
 (select * from electro_private.material_events where source=s.source order by seq desc limit 1) e on true;

create or replace function public.portal_file(bucket text,path text) returns boolean
language sql stable security definer set search_path='' as $$
 select public.electro_access()='viewer' and exists(
 select from electro_private.materials m join public.profiles p on p.id=auth.uid()
 join electro_private.organizations o on p.viewer_org=o.name
 join electro_private.project_members pm on pm.manager=p.id and pm.project=m.project
 where m.bucket=$1 and m.file=$2 and o.name=any(m.audience) and electro_private.allowed(o,m.bucket))
$$;


create function electro_private.project_base(project_id text) returns jsonb
language sql stable set search_path='' as $$
 with floors as (select * from public.floors where object=project_id),
 rooms as (select r.id,r.name,r.plan_x as x,r.plan_y as y,f.id as level,f.name as floor,f."order" as pos
 from public.rooms r join floors f on f.id=r.floor)
 select jsonb_build_object('id',o.id,'name',o.name,'address',o.address,
 'floors',array(select jsonb_build_object('id',id,'name',name,'plan',plan) from floors order by "order",name),
 'rooms',array(select to_jsonb(r) from rooms r order by pos,floor,name),
 'works',array(select jsonb_build_object('id',t.id,'title',t.title,'system',t.system,'room',t.room)
    from public.tasks t join rooms r on r.id=t.room and r.level=t.floor where t.status<>'not_started' order by t.title))
 from public.objects o where o.id=project_id
$$;
revoke all on function electro_private.project_base(text) from public,anon,authenticated;

create or replace function electro_private.project_snapshot(target text, requested text, room_id text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare base jsonb; org electro_private.organizations; projects jsonb; chosen text;
begin
 if not public.is_admin() and (public.electro_access() is distinct from 'viewer' or target is distinct from
   (select viewer_org from public.profiles where id=auth.uid())) then raise insufficient_privilege; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',o.name) order by o.created,o.id),'[]') into projects
 from public.objects o where
 (public.is_admin() and target is null) or exists(
 select from electro_private.project_members pm join public.profiles p on p.id=pm.manager
 where pm.project=o.id and p.viewer_org=target and (p.id=auth.uid() or (public.is_admin() and not p.suspended)));
 if requested is null and room_id is not null then
   select f.object into requested from public.rooms r join public.floors f on f.id=r.floor where r.id=room_id;
 end if;
 select j->>'id' into chosen from jsonb_array_elements(projects) j where j->>'id'=requested;
 chosen:=coalesce(chosen,projects->0->>'id');
 base:=coalesce(electro_private.project_base(chosen),jsonb_build_object('name','Проекты','rooms','[]'::jsonb,
 'works','[]'::jsonb,'floors','[]'::jsonb))||jsonb_build_object('projects',projects);
 if target is not null then
   select * into strict org from electro_private.organizations where name=target and enabled;
   base:=base||jsonb_build_object('organization',org.name,'permissions',to_jsonb(org));
 elsif not public.is_admin() then raise insufficient_privilege;
 end if;
 return (with visible as (
   select m.* from electro_private.materials m where m.project=chosen and m.file is not null and exists(
   select from electro_private.organizations o where (target is null or o.name=target)
   and o.name=any(m.audience) and electro_private.allowed(o,m.bucket)))
 select base||jsonb_build_object(
 'floors',array(select jsonb_set(f,'{plan}',coalesce(to_jsonb(v.file),'null'::jsonb))
   from jsonb_array_elements(base->'floors') f left join visible v on v.bucket='plans' and v.floor=f->>'id'
   where target is null or org.plans),
 'photos',array(select jsonb_build_object('file',file,'title',title,'room',room,'floor',floor,
   'taken_on',case when file=original then
    (case when source like 'task:%' then (select p.taken_at from public.photos p where p.id=v.id and p.file=v.file)
          when source like 'site:%' then (select p.taken_at from public.site_photos p where p.id=v.id and p.file=v.file)
     end at time zone 'Europe/Moscow')::date
   end) from visible v where bucket='photos' order by revision desc),
 'documents',array(select jsonb_build_object('file',file,'title',title,'id',id,'rooms',rooms,'category',category) from visible where bucket='documents' order by title)));
end $$;

revoke all on function electro_private.project_snapshot(text,text,text) from public,anon,authenticated;
create function public.project_portal(project_id text,room_id text default null) returns jsonb
language sql stable security definer set search_path='' as $$
 select electro_private.project_snapshot(case when public.is_admin() then null else
 (select viewer_org from public.profiles where id=auth.uid()) end,project_id,room_id)
$$;
revoke all on function public.project_portal(text,text) from public,anon;
grant execute on function public.project_portal(text,text) to authenticated;
create or replace function public.portal_data() returns jsonb
language sql stable security definer set search_path='' as $$
 select public.project_portal(null,null)
$$;
create or replace function public.publications(action text default 'list',payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare m electro_private.materials; item jsonb; recipients text[]; dest text; who text;
 obj text; k text; b text:=payload->>'bucket'; base jsonb; title text; room_id text;
begin
 if not public.is_admin() then raise insufficient_privilege; end if;
 if action='preview' then return electro_private.project_snapshot(payload->>'org',payload->>'project'); end if;
 select id into strict obj from public.objects where payload->>'project' is null or id=payload->>'project' order by created,id limit 1;
 if action='history' then
   return to_jsonb(array(select jsonb_build_object('file',path,'when',happened,'by',actor_name,'action',e.action,'audience',audience)
   from electro_private.material_events e where source=payload->>'source' order by seq desc));
 end if;
 if action not in ('list','upload','replace','restore','access','metadata') or action is null then raise invalid_parameter_value; end if;
 if action<>'list' then
   perform pg_advisory_xact_lock(190017);
   select name into strict who from public.profiles where id=auth.uid();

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
     select * into strict m from electro_private.materials where project=obj and source=item->>'source';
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
 base:=electro_private.project_base(obj);
 return jsonb_build_object('rooms',base->'rooms','floors',base->'floors',
 'orgs',array(select to_jsonb(o) from electro_private.organizations o order by name),
 'files',array(select to_jsonb(v) from electro_private.materials v where v.project=obj order by v.revision desc,v.title,v.source));
end $$;

-- Устаревшие внутренние функции выбирали первый объект без учёта пользователя.
drop function electro_private.snapshot(text);
drop function electro_private.portal_data();
commit;
