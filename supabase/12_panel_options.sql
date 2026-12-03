-- Щиты: настройки и вводные устройства, флаги потребителей, снимки щита, цены для спецификации.
-- Как применить: SQL Editor → New query → вставить весь файл → Run. Повторный запуск безопасен.

-- --- 1. Настройки щита ---
alter table public.panels add column if not exists voltage integer not null default 230; -- 220 или 230 В
alter table public.panels drop constraint if exists panels_voltage_check;
alter table public.panels add constraint panels_voltage_check check (voltage in (220, 230));
alter table public.panels add column if not exists input_rating numeric; -- номинал ввода для расчётов, А
-- Вводные устройства, группировка линий и шаблон расчёта (см. frontend/src/lib/panelOptions.ts).
alter table public.panels add column if not exists options jsonb;

-- --- 2. Потребители: отдельное УЗО, свой номинал и уставка, неотключаемая группа, контактор ---
alter table public.panel_loads add column if not exists own_rcd boolean not null default false;
alter table public.panel_loads add column if not exists rating numeric; -- свой номинал автомата, А
alter table public.panel_loads add column if not exists leak_ma numeric; -- своя уставка УЗО, мА (10 или 30)
alter table public.panel_loads add column if not exists essential boolean not null default false;
alter table public.panel_loads add column if not exists contactor boolean not null default false;

-- --- 3. Снимки щита: сохранённые варианты для сравнения и возврата ---
create table if not exists public.panel_snapshots (
  id text primary key default public.new_id(),
  panel text not null references public.panels (id) on delete cascade,
  name text not null check (name <> ''),
  data jsonb not null, -- { panel, devices, loads } на момент снимка
  created_by uuid references public.profiles (id) on delete set null,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);
create index if not exists panel_snapshots_updated on public.panel_snapshots (updated);
drop trigger if exists set_timestamps on public.panel_snapshots;
create trigger set_timestamps before insert or update on public.panel_snapshots
  for each row execute function public.set_timestamps();

alter table public.panel_snapshots enable row level security;
drop policy if exists "read for crew" on public.panel_snapshots;
create policy "read for crew" on public.panel_snapshots for select to authenticated using (true);
drop policy if exists "create for crew" on public.panel_snapshots;
create policy "create for crew" on public.panel_snapshots for insert to authenticated with check (true);
drop policy if exists "delete for crew" on public.panel_snapshots;
create policy "delete for crew" on public.panel_snapshots for delete to authenticated using (true);

-- --- 4. Цены для спецификации: ориентир «от» и «до» по категориям аппаратов ---
-- Меняет администратор (в приложении: Щиты → Цены). Стартовые цены — грубый ориентир, поправьте под свой рынок.
create table if not exists public.price_list (
  id text primary key, -- ключ категории, например breaker-1p
  title text not null,
  price_min numeric not null default 0,
  price_max numeric not null default 0,
  sort integer not null default 0,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);
create index if not exists price_list_updated on public.price_list (updated);
drop trigger if exists set_timestamps on public.price_list;
create trigger set_timestamps before insert or update on public.price_list
  for each row execute function public.set_timestamps();

alter table public.price_list enable row level security;
drop policy if exists "read for crew" on public.price_list;
create policy "read for crew" on public.price_list for select to authenticated using (true);
drop policy if exists "create for admin" on public.price_list;
create policy "create for admin" on public.price_list for insert to authenticated with check ((select public.is_admin()));
drop policy if exists "update for admin" on public.price_list;
create policy "update for admin" on public.price_list for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "delete for admin" on public.price_list;
create policy "delete for admin" on public.price_list for delete to authenticated using ((select public.is_admin()));

insert into public.price_list (id, title, price_min, price_max, sort) values
  ('breaker-1p', 'Автоматы однополюсные', 200, 800, 1),
  ('breaker-2p', 'Автоматы двухполюсные', 500, 1800, 2),
  ('breaker-3p', 'Автоматы трёхполюсные', 700, 2600, 3),
  ('breaker-4p', 'Автоматы четырёхполюсные', 1000, 3500, 4),
  ('rcbo-1p', 'Дифавтоматы однофазные', 1300, 5000, 5),
  ('rcbo-3p', 'Дифавтоматы трёхфазные', 4000, 14000, 6),
  ('rcd-2p', 'УЗО однофазные', 1400, 5500, 7),
  ('rcd-4p', 'УЗО трёхфазные', 3000, 11000, 8),
  ('rcd-fire', 'УЗО противопожарные', 3000, 12000, 9),
  ('spd', 'УЗИП', 2000, 9000, 10),
  ('afdd', 'УЗДП (УЗИс)', 6000, 18000, 11),
  ('relay-1', 'Реле напряжения однофазные', 1500, 5000, 12),
  ('relay-3', 'Реле напряжения трёхфазные', 3000, 9000, 13),
  ('meter-1', 'Счётчики однофазные', 2000, 7000, 14),
  ('meter-3', 'Счётчики трёхфазные', 5000, 18000, 15),
  ('contactor', 'Контакторы модульные', 1500, 6000, 16),
  ('switch', 'Выключатели нагрузки', 800, 3500, 17),
  ('ats', 'Реверсивные переключатели', 1500, 6000, 18),
  ('crossblock', 'Кросс-модули', 600, 2500, 19),
  ('socket', 'Розетки на DIN-рейку', 500, 2000, 20),
  ('other', 'Прочие аппараты', 500, 3000, 21),
  ('enclosure-module', 'Корпус щита, за 1 модуль', 120, 600, 22)
on conflict (id) do nothing;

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
                   'site_photos', 'panels', 'panel_devices', 'panel_loads',
                   'panel_snapshots', 'price_list') then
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
