-- Потребители щита: нагрузки по помещениям, из которых собирается щит.
-- Как применить: SQL Editor → New query → вставить весь файл → Run. Повторный запуск безопасен.

create table if not exists public.panel_loads (
  id text primary key default public.new_id(),
  panel text not null references public.panels (id) on delete cascade,
  device text references public.panel_devices (id) on delete set null, -- автомат, к которому подключён
  room text references public.rooms (id) on delete set null,
  kind text not null default 'other', -- тип из каталога: lighting, sockets, stove, boiler…
  name text not null check (name <> ''),
  power_kw numeric not null default 0 check (power_kw >= 0),
  phases integer not null default 1 check (phases in (1, 3)),
  wet boolean not null default false, -- влажная зона: защита 10 мА
  length_m numeric, -- длина линии, м
  sort numeric not null default 0,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);
create index if not exists panel_loads_updated on public.panel_loads (updated);
create index if not exists panel_loads_panel on public.panel_loads (panel);
drop trigger if exists set_timestamps on public.panel_loads;
create trigger set_timestamps before insert or update on public.panel_loads
  for each row execute function public.set_timestamps();

-- Права как у аппаратов щита: все монтажники читают, добавляют, меняют и удаляют.
alter table public.panel_loads enable row level security;
drop policy if exists "read for crew" on public.panel_loads;
create policy "read for crew" on public.panel_loads for select to authenticated using (true);
drop policy if exists "create for crew" on public.panel_loads;
create policy "create for crew" on public.panel_loads for insert to authenticated with check (true);
drop policy if exists "update for crew" on public.panel_loads;
create policy "update for crew" on public.panel_loads for update to authenticated using (true) with check (true);
drop policy if exists "delete for crew" on public.panel_loads;
create policy "delete for crew" on public.panel_loads for delete to authenticated using (true);

-- --- Отправка действий: новая таблица ---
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
begin
  for request in select * from jsonb_array_elements(requests) loop
    tbl := request ->> 'table';
    if tbl not in ('floors', 'rooms', 'tasks', 'photos', 'task_history', 'cable_lines', 'ground_measurements', 'documents',
                   'site_photos', 'panels', 'panel_devices', 'panel_loads') then
      raise exception 'table % is not allowed', tbl using errcode = '42501';
    end if;
    -- Служебные поля ставит сервер.
    body := coalesce(request -> 'body', '{}'::jsonb) - 'id' - 'created' - 'updated';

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
