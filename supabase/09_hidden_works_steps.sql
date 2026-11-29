-- Фото скрытых работ (провода до закрытия стен и потолков) и этапы работы внутри задачи.
-- Как применить: SQL Editor → New query → вставить весь файл → Run. Повторный запуск безопасен.

-- --- 1. Этапы работы внутри задачи ---
-- Список этапов по порядку: [{ "text": "...", "done": true, "done_at": "...", "done_by": "<uuid>" }].
-- Пусто (null): у задачи нет этапов. Как и чек-лист, весь список считается одним полем.
alter table public.tasks add column if not exists steps jsonb;

-- --- 2. Фото скрытых работ ---
-- Не привязаны к задаче: снимают помещение, пока провода ещё видны.
-- Файлы лежат в том же хранилище photos, что и фото задач.
create table if not exists public.site_photos (
  id text primary key default public.new_id(),
  object text not null references public.objects (id) on delete cascade,
  floor text references public.floors (id) on delete set null,
  room text references public.rooms (id) on delete set null,
  system text check (system in ('skud', 'video', 'emergency_light', 'scs', 'electric', 'panels', 'grounding')),
  file text not null, -- путь к файлу в хранилище photos
  comment text,
  author uuid references public.profiles (id) on delete set null,
  taken_at timestamptz,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);
create index if not exists site_photos_updated on public.site_photos (updated);
drop trigger if exists set_timestamps on public.site_photos;
create trigger set_timestamps before insert or update on public.site_photos
  for each row execute function public.set_timestamps();

-- Права как у фото задач: читают и добавляют все, менять нельзя, удаляет администратор.
alter table public.site_photos enable row level security;
drop policy if exists "read for crew" on public.site_photos;
create policy "read for crew" on public.site_photos for select to authenticated using (true);
drop policy if exists "create for crew" on public.site_photos;
create policy "create for crew" on public.site_photos for insert to authenticated with check (true);
drop policy if exists "delete for admin" on public.site_photos;
create policy "delete for admin" on public.site_photos for delete to authenticated using ((select public.is_admin()));

-- --- Отправка действий: новая таблица site_photos ---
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
    if tbl not in ('floors', 'rooms', 'tasks', 'photos', 'task_history', 'cable_lines', 'ground_measurements', 'documents', 'site_photos') then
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
