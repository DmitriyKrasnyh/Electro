-- Только рабочие таблицы. Файлы Storage выгружаются отдельно в ZIP.
begin;
create extension if not exists pg_cron;
create table electro_private.snapshots(
 id uuid primary key default gen_random_uuid(), created timestamptz not null default clock_timestamp(),
 reason text not null, data jsonb not null
);
revoke all on electro_private.snapshots from public,anon,authenticated;
create function electro_private.tables_for_backup() returns text[]
language sql immutable set search_path='' as $$
 select array['objects','floors','rooms','tasks','task_history','photos','site_photos','documents',
 'ground_measurements','cable_lines','panels','panel_devices','panel_loads','panel_snapshots',
 'price_list','plan_features','portal_library','portal_photos']
$$;
create function electro_private.capture(reason text) returns uuid
language plpgsql set search_path='' as $$
declare t text; result jsonb:='{}'; rows_data jsonb; sid uuid;
begin
 foreach t in array electro_private.tables_for_backup() loop
  execute format('select coalesce(jsonb_agg(to_jsonb(r)),''[]'') from public.%I r',t) into rows_data;
  result:=result||jsonb_build_object(t,rows_data);
 end loop;
 insert into electro_private.snapshots(reason,data) values(reason,result) returning id into sid;
 delete from electro_private.snapshots where id in (
   select id from electro_private.snapshots s where s.reason='daily' order by created desc offset 14);
 return sid;
end $$;
create function public.project_backups(action text default 'list',source_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t text; pk text; assignments text; payload jsonb; rescue uuid;
begin
 if not public.is_admin() then raise insufficient_privilege; end if;
 if action='save' then perform electro_private.capture('manual');
 elsif action='export' or action='restore' then
   select data into strict payload from electro_private.snapshots where id=source_id;
   if action='export' then return payload; end if;
   -- Источник только из закрытой таблицы, без данных и имён колонок из запроса.
   foreach t in array electro_private.tables_for_backup() loop
     execute format('lock table public.%I in share row exclusive mode',t);
   end loop;
   rescue:=electro_private.capture('before_restore');
   foreach t in array electro_private.tables_for_backup() loop
     if jsonb_typeof(payload->t) is distinct from 'array' then raise invalid_parameter_value; end if;
     pk:=case t when 'portal_library' then 'document' when 'portal_photos' then 'file' else 'id' end;
     select string_agg(format('%I=excluded.%I',attname,attname),',') into assignments
       from pg_catalog.pg_attribute where attrelid=format('public.%I',t)::regclass
       and attnum>0 and not attisdropped and attname not in (pk,'created','updated');
     execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I,$1)
       on conflict (%I) do %s',t,t,pk,coalesce('update set '||assignments,'nothing')) using payload->t;
   end loop;
 elsif action<>'list' then raise invalid_parameter_value;
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'created',created,'reason',reason,
 'tasks',jsonb_array_length(data->'tasks'),'photos',jsonb_array_length(data->'photos')+jsonb_array_length(data->'site_photos'))
 order by created desc),'[]') from electro_private.snapshots);
end $$;
revoke all on function electro_private.capture(text),electro_private.tables_for_backup(),public.project_backups(text,uuid) from public,anon,authenticated;
grant execute on function public.project_backups(text,uuid) to authenticated;
select cron.schedule('electro-daily','0 0 * * *',$job$select electro_private.capture('daily')$job$);
select electro_private.capture('initial');
commit;
