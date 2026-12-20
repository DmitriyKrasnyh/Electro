-- После 17. Внешний кабинет и предпросмотр не получают сведения о сдаче.
begin;
create or replace function electro_private.portal_data() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if public.electro_access() is distinct from 'viewer' and not (public.is_admin() and public.electro_access()='crew') then raise insufficient_privilege; end if;
  return (
    with obj as (select id,name from public.objects order by created,id limit 1),
    floors as (select f.* from public.floors f join obj on obj.id=f.object),
    rooms as (select r.id,r.name,r.plan_x as x,r.plan_y as y,f.id as level,
      f.name as floor,f."order" as pos from public.rooms r join floors f on f.id=r.floor),
    works as (select t.id,t.title,t.system,t.room from public.tasks t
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
revoke all on function electro_private.portal_data() from public,anon,authenticated;
commit;
