-- Щиты: редактор щита с аппаратами на DIN-рейках, деревом питания и кабелями из журнала.
-- Как применить: SQL Editor → New query → вставить весь файл → Run. Повторный запуск безопасен.

-- --- 1. Щит ---
create table if not exists public.panels (
  id text primary key default public.new_id(),
  object text not null references public.objects (id) on delete cascade,
  name text not null check (name <> ''), -- например «ЩР-1.1»
  floor text references public.floors (id) on delete set null,
  room text references public.rooms (id) on delete set null,
  phases integer not null default 3 check (phases in (1, 3)), -- ввод
  rail_rows integer not null default 2 check (rail_rows between 1 and 20), -- рядов DIN-реек
  rail_modules integer not null default 12 check (rail_modules between 4 and 72), -- модулей в ряду
  demand_factor numeric not null default 0.8 check (demand_factor > 0 and demand_factor <= 1), -- коэффициент спроса
  comment text,
  created_by uuid references public.profiles (id) on delete set null,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);
create index if not exists panels_updated on public.panels (updated);
drop trigger if exists set_timestamps on public.panels;
create trigger set_timestamps before insert or update on public.panels
  for each row execute function public.set_timestamps();

-- --- 2. Аппарат в щите ---
-- Любой аппарат: автомат, УЗО, контактор, счётчик, блок питания, клеммы или свой.
-- Место: ряд и порядок в ряду. Питание: parent, аппарат, от которого он питается.
create table if not exists public.panel_devices (
  id text primary key default public.new_id(),
  panel text not null references public.panels (id) on delete cascade,
  parent text references public.panel_devices (id) on delete set null,
  kind text not null, -- breaker, rcbo, rcd, switch, contactor, relay, spd, meter, psu, terminal, blank, custom
  label text, -- позиционное обозначение, например «QF3»
  name text, -- назначение, например «Розетки пом. 12»
  model text, -- описание для закупки, если своё
  poles integer not null default 1 check (poles between 1 and 4),
  width numeric not null default 1 check (width > 0 and width <= 72), -- ширина в модулях
  rating numeric, -- номинал, А
  curve text, -- характеристика B, C, D
  leak_ma numeric, -- ток утечки, мА (УЗО, дифавтомат)
  power_kw numeric, -- мощность нагрузки, кВт
  load_phases integer not null default 1 check (load_phases in (1, 3)),
  load_kind text, -- lighting, sockets, power, other: для подбора
  phase text check (phase is null or phase in ('L1', 'L2', 'L3')),
  length_m numeric, -- длина линии, м (для падения напряжения)
  cable_line text references public.cable_lines (id) on delete set null, -- отходящий кабель
  rail_row integer not null default 0, -- ряд, с нуля сверху
  sort numeric not null default 0, -- порядок в ряду слева направо
  assembled_at timestamptz, -- собрано и подключено на объекте
  assembled_by uuid references public.profiles (id) on delete set null,
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  check (parent is null or parent <> id)
);
create index if not exists panel_devices_updated on public.panel_devices (updated);
create index if not exists panel_devices_panel on public.panel_devices (panel);
drop trigger if exists set_timestamps on public.panel_devices;
create trigger set_timestamps before insert or update on public.panel_devices
  for each row execute function public.set_timestamps();

-- --- Права ---
-- Щиты и аппараты составляют и правят все монтажники. Аппарат можно удалить (редактор),
-- щит целиком удаляет только администратор.
alter table public.panels enable row level security;
alter table public.panel_devices enable row level security;

drop policy if exists "read for crew" on public.panels;
create policy "read for crew" on public.panels for select to authenticated using (true);
drop policy if exists "create for crew" on public.panels;
create policy "create for crew" on public.panels for insert to authenticated with check (true);
drop policy if exists "update for crew" on public.panels;
create policy "update for crew" on public.panels for update to authenticated using (true) with check (true);
drop policy if exists "delete for admin" on public.panels;
create policy "delete for admin" on public.panels for delete to authenticated using ((select public.is_admin()));

drop policy if exists "read for crew" on public.panel_devices;
create policy "read for crew" on public.panel_devices for select to authenticated using (true);
drop policy if exists "create for crew" on public.panel_devices;
create policy "create for crew" on public.panel_devices for insert to authenticated with check (true);
drop policy if exists "update for crew" on public.panel_devices;
create policy "update for crew" on public.panel_devices for update to authenticated using (true) with check (true);
drop policy if exists "delete for crew" on public.panel_devices;
create policy "delete for crew" on public.panel_devices for delete to authenticated using (true);

-- --- 3. Кабельный журнал: новые линии из щита ---
-- Монтажник может добавить линию, когда назначает кабель аппарату. Проектные поля
-- существующих линий по-прежнему меняет только администратор.
drop policy if exists "create for crew" on public.cable_lines;
create policy "create for crew" on public.cable_lines for insert to authenticated with check (true);
grant insert (id, object, system, marking, from_point, to_point, floor, room, cable_brand, cores, design_length, sort)
  on public.cable_lines to authenticated;

-- --- Отправка действий: новые таблицы ---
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
                   'site_photos', 'panels', 'panel_devices') then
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
