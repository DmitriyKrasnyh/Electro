-- Однократная миграция после 16_backups.sql
begin;
create table public.materials (
 id uuid primary key default gen_random_uuid(), name text unique not null check(length(btrim(name)) between 1 and 150),
 unit text not null check(length(btrim(unit)) between 1 and 20),
 minimum numeric(14,3) not null default 0 check(minimum>=0), supplier text not null default ''
);
create table public.movements (
 id uuid primary key, material uuid not null references public.materials,
 amount numeric(14,3) not null check(amount<>0 and amount<>'NaN'::numeric),
 room text references public.rooms on delete set null, note text not null default '',
 author uuid references public.profiles on delete set null default auth.uid(), created timestamptz not null default now()
);
create index on public.movements(material);
create table public.requisitions (
 id uuid primary key default gen_random_uuid(), material uuid not null references public.materials,
 quantity numeric(14,3) not null check(quantity>0), state text not null default 'open' check(state in ('open','ordered','received','cancelled')),
 author uuid references public.profiles on delete set null default auth.uid(), created timestamptz not null default now()
);
create table public.work_rates (
 id text primary key references public.tasks on delete cascade, unit text not null check(length(btrim(unit)) between 1 and 20),
 planned numeric(12,3) not null check(planned>0), rate numeric(12,2) not null check(rate>=0)
);
create table public.work_entries (
 id uuid primary key default gen_random_uuid(), task text references public.work_rates on delete cascade not null,
 quantity numeric(12,3) not null check(quantity>0), rate numeric(12,2) not null check(rate>=0),
 worker uuid references public.profiles on delete set null, day date not null, note text not null default ''
);
create index on public.work_entries(task);
create table public.task_dates (
 id text primary key references public.tasks on delete cascade,
 start_on date not null, finish_on date not null check(finish_on>=start_on)
);
create table public.plan_scales (
 id text primary key references public.floors on delete cascade, plan text not null, metres numeric not null check(metres>0)
);
alter table public.plan_features add column color text not null default '#ea580c' check(color ~ '^#[0-9a-fA-F]{6}$'),
 add column thickness integer not null default 4 check(thickness between 1 and 12),
 add column extra numeric(10,2) not null default 0 check(extra>=0),
 add column version integer not null default 1;
grant update(title,points,ref,color,thickness,extra,version) on public.plan_features to authenticated;
create policy feature_change on public.plan_features for update to authenticated using
 ((select public.electro_access())='crew' and (author=auth.uid() or public.is_admin()));
create table public.plan_editions (
 id uuid primary key default gen_random_uuid(),floor text references public.floors on delete cascade not null,
 plan text not null, title text not null, features jsonb not null, created timestamptz default now() not null
);
do $$ declare t text;
begin
 foreach t in array array['materials','movements','requisitions','work_rates','work_entries','task_dates','plan_scales','plan_editions'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  if t not in ('work_rates','work_entries') then
    execute format('create policy crew_read on public.%I for select to authenticated using ((select public.electro_access())=''crew'')',t);
  end if;
  execute format('create policy admin_manage on public.%I for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))',t);
 end loop;
end $$;
grant insert,update on public.materials,public.work_rates,public.task_dates,public.plan_scales to authenticated;
grant insert,delete on public.work_entries to authenticated;
grant insert on public.plan_editions to authenticated;
grant insert(material,quantity) on public.requisitions to authenticated;
create policy request_stock on public.requisitions for insert to authenticated with check
 ((select public.electro_access())='crew' and author=auth.uid() and state='open');

-- Не даём двум сотрудникам списать один остаток. Повтор с тем же ID не списывает второй раз.
create function public.move_material(key_id uuid,item uuid,delta numeric,place text default null,memo text default '') returns void
language plpgsql security definer set search_path='' as $$
begin
 if public.electro_access() is distinct from 'crew' then raise insufficient_privilege; end if;
 perform 1 from public.materials where id=item for update;
 if not found then raise no_data_found; end if;
 if exists(select from public.movements where id=key_id) then return; end if;
 if round(delta,3)+coalesce((select sum(amount) from public.movements where material=item),0)<0 then
   raise exception 'insufficient_stock'; end if;
 insert into public.movements(id,material,amount,room,note) values(key_id,item,delta,place,memo);
end $$;
create function public.process_request(request_id uuid,next_state text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.requisitions;
begin
 if not public.is_admin() then raise insufficient_privilege; end if;
 select * into strict r from public.requisitions where id=request_id for update;
 if r.state in ('received','cancelled') or next_state not in ('ordered','received','cancelled') then raise invalid_parameter_value; end if;
 if next_state='received' then
   perform public.move_material(gen_random_uuid(),r.material,r.quantity,null,'Поставка по заявке '||left(r.id::text,8));
 end if;
 update public.requisitions set state=next_state where id=request_id;
end $$;
revoke all on function public.move_material(uuid,uuid,numeric,text,text),public.process_request(uuid,text) from public,anon;
grant execute on function public.move_material(uuid,uuid,numeric,text,text),public.process_request(uuid,text) to authenticated;
create index if not exists history_field_clock on public.task_history(task,field,changed_at desc);
create or replace function public.apply_changes(requests jsonb) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  request jsonb;
  tbl text;
  body jsonb;
  columns text;
  assignments text;
  affected integer;
  edit_time timestamptz; conflict_key text;
begin
  for request in select * from jsonb_array_elements(requests) loop
    tbl := request ->> 'table';
    if tbl not in ('floors', 'rooms', 'tasks', 'photos', 'task_history', 'cable_lines', 'ground_measurements', 'documents',
                   'site_photos', 'panels', 'panel_devices', 'panel_loads',
                   'panel_snapshots', 'price_list') then
      raise exception 'table % is not allowed', tbl using errcode = '42501';
    end if;
    -- Служебные поля ставит сервер.
    body := coalesce(request -> 'body', '{}'::jsonb) - 'id' - 'created' - 'updated';

    if tbl='tasks' and request->>'method'='update' then
      -- Блокировка до чтения истории. Повторная проверка нужна даже после предварительной сверки на телефоне.
      perform 1 from public.tasks where id=request->>'id' for update;
      select max((h->'body'->>'changed_at')::timestamptz) into edit_time from jsonb_array_elements(requests) h
        where h->>'table'='task_history' and h->'body'->>'task'=request->>'id';
      if edit_time is not null then
        for conflict_key in select distinct field from public.task_history where task=request->>'id' and changed_at>edit_time loop
          if conflict_key='plan_point' then body:=body-'plan_x'-'plan_y'; else body:=body-conflict_key; end if;
          body:=body-'updated_by'-'client_updated_at';
        end loop;
      end if;
    end if;
    if request ->> 'method' = 'create' then
      body := body || jsonb_build_object('id', request ->> 'id');
      select string_agg(format('%I', key), ', ') into columns from jsonb_object_keys(body) as key;
      execute format(
        'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)',
        tbl, columns, columns, tbl
      ) using body;
    elsif request ->> 'method' = 'update' then
      select string_agg(format('%I = r.%I', key, key), ', ') into assignments from jsonb_object_keys(body) as key;
      if assignments is null then
        continue;
      end if;
      execute format(
        'update public.%I as t set %s from jsonb_populate_record(null::public.%I, $1) as r where t.id = $2',
        tbl, assignments, tbl
      ) using body, request ->> 'id';
      get diagnostics affected = row_count;
      if affected = 0 then
        -- Код P0002 приложение понимает как «запись уже удалена».
        raise exception 'record %/% not found', tbl, request ->> 'id' using errcode = 'P0002';
      end if;
    elsif request ->> 'method' = 'delete' then
      execute format('delete from public.%I where id = $1', tbl) using request ->> 'id';
      get diagnostics affected = row_count;
      -- Запись есть, но не удалилась: правила не разрешают удалять.
      if affected = 0 then
        execute format('select 1 from public.%I where id = $1', tbl) using request ->> 'id';
        get diagnostics affected = row_count;
        if affected > 0 then
          raise exception 'delete from % is not allowed', tbl using errcode = '42501';
        end if;
      end if;
    else
      raise exception 'unknown method %', request ->> 'method' using errcode = '22023';
    end if;
  end loop;
end;
$$;

revoke execute on function public.apply_changes(jsonb) from public, anon;
grant execute on function public.apply_changes(jsonb) to authenticated;

create or replace function electro_private.tables_for_backup() returns text[]
language sql immutable set search_path='' as $$
 select array['objects','floors','rooms','tasks','task_history','photos','site_photos','documents',
 'ground_measurements','cable_lines','panels','panel_devices','panel_loads','panel_snapshots',
 'price_list','plan_features','portal_library','portal_photos','materials','movements','requisitions','work_rates','work_entries','task_dates','plan_scales','plan_editions']
$$;
create or replace function public.project_backups(action text default 'list',source_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t text; pk text; assignments text; payload jsonb; rescue uuid; rows_data jsonb;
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
     if not payload ? t then continue; end if;
     if jsonb_typeof(payload->t) is distinct from 'array' then raise invalid_parameter_value; end if;
     pk:=case t when 'portal_library' then 'document' when 'portal_photos' then 'file' else 'id' end;
     select string_agg(format('%I=excluded.%I',attname,attname),',') into assignments
       from pg_catalog.pg_attribute where attrelid=format('public.%I',t)::regclass
       and attnum>0 and not attisdropped and attname not in (pk,'created','updated');
     if t='plan_features' then
       select coalesce(jsonb_agg('{"color":"#ea580c","thickness":4,"extra":0,"version":1}'::jsonb||v),'[]')
        into rows_data from jsonb_array_elements(payload->t) v;
     else rows_data:=payload->t; end if;
     execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I,$1)
       on conflict (%I) do %s',t,t,pk,coalesce('update set '||assignments,'nothing')) using rows_data;
   end loop;
 elsif action<>'list' then raise invalid_parameter_value;
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'created',created,'reason',reason,
 'tasks',jsonb_array_length(data->'tasks'),'photos',jsonb_array_length(data->'photos')+jsonb_array_length(data->'site_photos'))
 order by created desc),'[]') from electro_private.snapshots);
end $$;

commit;
