-- Até agora a associação de um contacto a um imóvel (import CSV/Excel com
-- "Associar a um imóvel") só ficava registada como uma linha na cronologia
-- (contact_activities.property_ref) — invisível na lista/ficha do contacto e
-- sem efeito na qualificação. Guarda-se agora no próprio contacto, para
-- mostrar uma etiqueta com a referência (com link para o imóvel) e para
-- poder pré-preencher a qualificação do comprador a partir do imóvel.
alter table public.contacts add column origin_property_id uuid references public.properties(id) on delete set null;
alter table public.contacts add column origin_property_ref text;
create index contacts_origin_property_id_idx on public.contacts(origin_property_id) where origin_property_id is not null;

-- Preenchimento retroativo: contactos já associados a um imóvel (import
-- anterior) só ficaram com a entrada na cronologia — liga-os agora ao imóvel
-- e completa zona/tipologia/orçamento em falta, sem nunca substituir dados
-- já preenchidos.
with origem as (
  select distinct on (ca.contact_id) ca.contact_id, p.id as property_id, p.reference, p.municipality, p.typology, p.price
  from public.contact_activities ca
  join public.properties p on p.reference = ca.property_ref
  where ca.property_ref is not null
  order by ca.contact_id, ca.created_at asc
)
update public.contacts c set
  origin_property_id = origem.property_id,
  origin_property_ref = origem.reference,
  zone = coalesce(nullif(c.zone, ''), origem.municipality),
  buyer_profile = case
    when c.type in ('comprador', 'investidor') then
      coalesce(c.buyer_profile, '{}'::jsonb)
      || case when c.buyer_profile ? 'typologies' then '{}'::jsonb else jsonb_build_object('typologies', jsonb_build_array(origem.typology)) end
      || case when c.buyer_profile ? 'budgetMax' or origem.price is null or origem.price <= 0 then '{}'::jsonb else jsonb_build_object('budgetMax', origem.price) end
    else c.buyer_profile
  end
from origem
where c.id = origem.contact_id and c.origin_property_id is null;
