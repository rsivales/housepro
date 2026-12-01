-- Documentos do agente geridos pelo broker (contrato de angariador, dados do
-- agente, outros). Ficheiro guardado em storage privado; a linha só regista
-- o caminho e metadados. Acesso decidido em app code (admin client +
-- authorizedAgency), à semelhança de agent_commission_policies.
create table public.agent_documents (
 id uuid primary key default gen_random_uuid(),
 agent_id uuid not null references public.profiles(id) on delete cascade,
 agency_id uuid not null references public.agencies(id) on delete restrict,
 kind text not null check(kind in ('contrato_angariador','dados_agente','outro')),
 file_path text not null,
 file_name text not null,
 uploaded_by uuid not null references public.profiles(id),
 created_at timestamptz not null default now()
);
create index agent_documents_agent_idx on public.agent_documents(agent_id,created_at desc);
create index agent_documents_agency_idx on public.agent_documents(agency_id);
alter table public.agent_documents enable row level security;
revoke all on public.agent_documents from public,anon,authenticated;
grant all on public.agent_documents to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('agent-documents','agent-documents',false,8388608,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;
