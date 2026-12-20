-- После 13_portal.sql. Настройки библиотеки доступны только администратору.
begin;
create table if not exists public.portal_library(
  document text primary key references public.documents(id) on delete cascade,
  category text not null check(length(trim(category)) between 1 and 80),
  rooms text[] not null default '{}'
);
alter table public.portal_library enable row level security;
revoke all on public.portal_library from anon, authenticated;
grant select,insert,update on public.portal_library to authenticated;
drop policy if exists curate on public.portal_library;
create policy curate on public.portal_library to authenticated using
 ((select public.electro_access())='crew' and (select public.is_admin()))
 with check ((select public.electro_access())='crew' and (select public.is_admin()));

create or replace function public.portal_file(bucket text,path text) returns boolean
language sql stable security definer set search_path='' as $$
  with obj as (select id from public.objects order by created,id limit 1)
  select case bucket
    when 'plans' then exists(select from public.floors f join obj on f.object=obj.id where f.plan=path)
    when 'documents' then exists(select from public.documents d join obj on d.object=obj.id where d.file=path)
    when 'photos' then exists(select from public.portal_photos where file=path) and (
      exists(select from public.site_photos s join obj on obj.id=s.object where s.file=path)
      or exists(select from public.photos p join public.tasks t on t.id=p.task
        join public.floors f on f.id=t.floor join obj on obj.id=f.object where p.file=path))
    else false end
$$;
revoke all on function public.portal_file(text,text) from public,anon;
grant execute on function public.portal_file(text,text) to authenticated;
create or replace function public.portal_data() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if public.electro_access() is distinct from 'viewer' and not (public.is_admin() and public.electro_access()='crew') then raise insufficient_privilege; end if;
  return (
    with obj as (select id,name from public.objects order by created,id limit 1),
    floors as (select f.* from public.floors f join obj on obj.id=f.object),
    rooms as (select r.id,r.name,r.plan_x as x,r.plan_y as y,f.id as level,
      (select count(*) from public.tasks t join floors tf on tf.id=t.floor where t.room=r.id) as total,
      f.name as floor,f."order" as pos from public.rooms r join floors f on f.id=r.floor),
    works as (select t.id,t.title,t.system,t.status,t.room,t.blocked from public.tasks t
      join floors f on f.id=t.floor join rooms r on r.id=t.room where t.status <> 'not_started'),
    images as (
      select p.file,t.room,coalesce(w.title,'Фото работ') as title from public.photos p
      join public.tasks t on t.id=p.task join floors f on f.id=t.floor left join works w on w.id=t.id
      union all
      select s.file,s.room,'Скрытые работы' from public.site_photos s join obj on obj.id=s.object
    )
    select jsonb_build_object('name',obj.name,
      'floors',array(select jsonb_build_object('id',id,'name',name,'plan',plan) from floors order by "order",name),
      'rooms',array(select to_jsonb(r) from rooms r order by pos,floor,name),
      'works',array(select to_jsonb(w) from works w order by title),
      'photos',array(select to_jsonb(i) from images i join public.portal_photos using(file)),
      'documents',array(select jsonb_build_object('id',d.id,'title',d.title,'file',d.file,
        'category',coalesce(l.category,case lower(d.title) when 'эом' then 'Электроснабжение'
          when 'камеры' then 'Видеонаблюдение' when 'дизайн проект' then 'Дизайн' else 'Общие' end),
        'rooms',coalesce(l.rooms,'{}'))
        from public.documents d left join public.portal_library l on l.document=d.id where d.object=obj.id order by d.title))
    from obj
  );
end $$;
revoke all on function public.portal_data() from public,anon;
grant execute on function public.portal_data() to authenticated;
commit;
