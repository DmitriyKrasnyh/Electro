-- Только дата съёмки опубликованного оригинала. Замена не наследует дату исходного файла.
create or replace function electro_private.snapshot(target text) returns jsonb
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
 'photos',array(select jsonb_build_object('file',file,'title',title,'room',room,'floor',floor,
   'taken_on',case when file=original then
    (case when source like 'task:%' then (select p.taken_at from public.photos p where p.id=v.id and p.file=v.file)
          when source like 'site:%' then (select p.taken_at from public.site_photos p where p.id=v.id and p.file=v.file)
     end at time zone 'Europe/Moscow')::date
   end) from visible v where bucket='photos' order by revision desc),
 'documents',array(select jsonb_build_object('file',file,'title',title,'id',id,'rooms',rooms,'category',category) from visible where bucket='documents' order by title)));
end $$;
