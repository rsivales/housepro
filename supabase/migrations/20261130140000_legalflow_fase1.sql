-- LegalFlow — Fase 1: processo jurídico real (deixa de ser só protótipo em
-- memória) e participantes por processo, incluindo o advogado por acesso
-- externo (token), em vez de um único advogado fixo da equipa.
begin;

create table if not exists public.legal_processes (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  ref text not null,
  doc_type text not null default 'cpcv'
    check (doc_type in ('cpcv','arrendamento','procuracao','consulta','outro')),
  status text not null default 'normal'
    check (status in ('normal','pendencias','bloqueado','concluido')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (deal_id)
);

create table if not exists public.legal_process_parties (
  id uuid primary key default gen_random_uuid(),
  process_id uuid not null references public.legal_processes(id) on delete cascade,
  role text not null check (role in ('advogado','coordenacao','consultor','vendedor','comprador')),
  name text not null,
  email text,
  -- Nº da Ordem — só preenchido para advogados/solicitadores; acesso pleno
  -- ao processo fica bloqueado sem ele (regra validada na aplicação).
  nr_ordem text,
  -- Acesso externo por token (mesmo padrão do portal do proprietário) — só
  -- usado por partes fora do login interno da equipa (tipicamente advogado).
  access_token text unique,
  created_at timestamptz not null default now()
);

create index if not exists legal_process_parties_process_id_idx
  on public.legal_process_parties(process_id);
create index if not exists legal_process_parties_token_idx
  on public.legal_process_parties(access_token) where access_token is not null;

commit;
