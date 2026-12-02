-- Campos adicionais da ficha comercial; nulos para imóveis existentes.
alter table public.properties
  add column if not exists orientation text[] default null,
  add column if not exists conservation text,
  add column if not exists rented boolean,
  add column if not exists has_tenant boolean,
  add column if not exists floor_label text,
  add column if not exists block_label text,
  add column if not exists lot_label text,
  add column if not exists door_label text,
  add column if not exists urbanization_name text,
  add column if not exists bank_owned boolean,
  add column if not exists wheelchair_access boolean,
  add column if not exists ramp_access boolean,
  add column if not exists heating_type text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'properties_heating_type_check' and conrelid = 'public.properties'::regclass) then
    alter table public.properties add constraint properties_heating_type_check
      check (heating_type is null or heating_type in ('individual','central','unavailable'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'properties_tenant_requires_rented_check' and conrelid = 'public.properties'::regclass) then
    alter table public.properties add constraint properties_tenant_requires_rented_check
      check (has_tenant is null or rented is true or has_tenant is false);
  end if;
end $$;
