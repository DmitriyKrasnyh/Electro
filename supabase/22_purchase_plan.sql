-- Сотрудник может добавить новый товар только вместе с заявкой.
begin;
create function public.add_purchase_plan(lines jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
  line record;
  product public.materials;
begin
  if public.electro_access() is distinct from 'crew' then raise insufficient_privilege; end if;
  if lines is null or jsonb_array_length(lines) not between 1 and 100 then raise invalid_parameter_value; end if;
  -- Сериализуем поиск и создание, включая варианты регистра одного названия.
  lock table public.materials in share row exclusive mode;
  for line in
    select id, btrim(name) as name, btrim(unit) as unit, quantity
    from jsonb_to_recordset(lines) as x(id uuid, name text, unit text, quantity numeric(14,3))
  loop
    if line.quantity = 'NaN'::numeric then raise invalid_parameter_value; end if;
    select * into product from public.materials m
      where lower(btrim(m.name))=lower(line.name)
      order by (m.name=line.name) desc, m.id limit 1;
    if not found then
      insert into public.materials(name,unit) values(line.name,line.unit) returning * into product;
    elsif lower(btrim(product.unit)) is distinct from lower(line.unit) then
      raise exception 'unit_mismatch';
    end if;
    -- При повторе запроса после обрыва связи не увеличиваем количество.
    insert into public.requisitions(id,material,quantity) values(line.id,product.id,line.quantity)
      on conflict (id) do nothing;
    if not found and not exists (
      select from public.requisitions r where r.id=line.id and r.author=auth.uid()
        and r.material=product.id and r.quantity=line.quantity
    ) then raise invalid_parameter_value; end if;
  end loop;
end $$;
revoke all on function public.add_purchase_plan(jsonb) from public, anon;
grant execute on function public.add_purchase_plan(jsonb) to authenticated;
commit;
