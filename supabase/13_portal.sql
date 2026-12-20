-- Выполнить после 12, ДО создания трёх учётных записей.
begin;
-- Резервируем логины при создании. Метка сохраняется при смене email.
create or replace function public.mark_portal_user() returns trigger
language plpgsql set search_path='' as $$
declare org text;
begin
  org := case lower(new.email)
    when 'expluatation@brigada.local' then 'Эксплуатация'
    when 'soyuznio@brigada.local' then 'Союз НИО'
    when 'uk@brigada.local' then 'Управляющая компания' end;
  if org is not null then
    new.raw_app_meta_data := coalesce(new.raw_app_meta_data,'{}') || jsonb_build_object('electro_viewer',org);
  end if;
  return new;
end $$;
drop trigger if exists electro_viewer on auth.users;
create trigger electro_viewer before insert on auth.users for each row execute function public.mark_portal_user();
do $$ begin
  if exists(select from public.profiles p join auth.users u on u.id=p.id
    where lower(p.username) in ('expluatation','soyuznio','uk')
    and (p.is_admin or u.raw_app_meta_data->>'electro_viewer' is null)) then
    raise exception 'Reserved viewer login already occupied';
  end if;
end $$;

-- Только серверная метка. Отсутствующий пользователь не получает прав бригады.
create or replace function public.electro_access() returns text
language sql stable security definer set search_path='' as $$
  select case when raw_app_meta_data->>'electro_viewer' is null then 'crew' else 'viewer' end
  from auth.users where id=auth.uid()
$$;
revoke all on function public.electro_access() from public,anon;
grant execute on function public.electro_access() to authenticated;

do $$ declare t text;
begin
  foreach t in array array['objects','profiles','floors','rooms','tasks','photos','task_history',
    'cable_lines','ground_measurements','documents','site_photos','panels','panel_devices',
    'panel_loads','panel_snapshots','price_list'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('drop policy if exists crew_only on public.%I',t);
    execute format('create policy crew_only on public.%I as restrictive for all to authenticated
      using ((select public.electro_access()) = ''crew'') with check ((select public.electro_access()) = ''crew'')',t);
  end loop;
end $$;

create table if not exists public.portal_photos(file text primary key);
alter table public.portal_photos enable row level security;
revoke all on public.portal_photos from anon, authenticated;
grant select,insert,delete on public.portal_photos to authenticated;
drop policy if exists curate on public.portal_photos;
create policy curate on public.portal_photos for all to authenticated
  using ((select public.is_admin()) and (select public.electro_access())='crew')
  with check ((select public.is_admin()) and (select public.electro_access())='crew');

-- Как getProjectObject в приложении, берём первый объект.
create or replace function public.portal_file(bucket text,path text) returns boolean
language sql stable security definer set search_path='' as $$
  with obj as (select id from public.objects order by created,id limit 1)
  select case bucket
    when 'documents' then exists(select from public.documents d join obj on d.object=obj.id where d.file=path)
    when 'photos' then exists(select from public.portal_photos where file=path) and (
      exists(select from public.site_photos s join obj on obj.id=s.object where s.file=path)
      or exists(select from public.photos p join public.tasks t on t.id=p.task
        join public.floors f on f.id=t.floor join obj on obj.id=f.object where p.file=path))
    else false end
$$;
revoke all on function public.portal_file(text,text) from public,anon;
grant execute on function public.portal_file(text,text) to authenticated;
drop policy if exists portal_read on storage.objects;
create policy portal_read on storage.objects as restrictive for select to authenticated
  using ((select public.electro_access())='crew' or
    ((select public.electro_access())='viewer' and public.portal_file(bucket_id,name)));
drop policy if exists crew_insert on storage.objects;
create policy crew_insert on storage.objects as restrictive for insert to authenticated
  with check ((select public.electro_access())='crew');
drop policy if exists crew_update on storage.objects;
create policy crew_update on storage.objects as restrictive for update to authenticated
  using ((select public.electro_access())='crew') with check ((select public.electro_access())='crew');
drop policy if exists crew_delete on storage.objects;
create policy crew_delete on storage.objects as restrictive for delete to authenticated
  using ((select public.electro_access())='crew');

create or replace function public.portal_data() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if public.electro_access() is distinct from 'viewer' then raise insufficient_privilege; end if;
  return (
    with obj as (select id,name from public.objects order by created,id limit 1),
    floors as (select f.* from public.floors f join obj on obj.id=f.object),
    rooms as (select r.id,r.name,f.name as floor,f."order" as pos from public.rooms r join floors f on f.id=r.floor),
    works as (select t.id,t.title,t.system,t.status,t.room from public.tasks t
      join floors f on f.id=t.floor join rooms r on r.id=t.room where t.status <> 'not_started'),
    images as (
      select p.file,t.room,coalesce(w.title,'Фото работ') as title from public.photos p
      join public.tasks t on t.id=p.task join floors f on f.id=t.floor left join works w on w.id=t.id
      union all
      select s.file,s.room,'Скрытые работы' from public.site_photos s join obj on obj.id=s.object
    )
    select jsonb_build_object('name',obj.name,
      'rooms',array(select to_jsonb(r) from rooms r order by pos,floor,name),
      'works',array(select to_jsonb(w) from works w order by title),
      'photos',array(select to_jsonb(i) from images i join public.portal_photos using(file)),
      'documents',array(select jsonb_build_object('title',d.title,'file',d.file)
        from public.documents d where d.object=obj.id order by d.title))
    from obj
  );
end $$;
revoke all on function public.portal_data() from public,anon;
grant execute on function public.portal_data() to authenticated;
commit;
