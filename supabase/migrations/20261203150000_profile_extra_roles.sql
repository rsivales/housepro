-- Papéis adicionais por perfil (profiles.extra_roles).
--
-- Até aqui cada perfil tinha um único papel (role_key), escolhido num select.
-- Isso criava situações absurdas: o Super Admin não tem automaticamente o
-- acesso de "Diretor de agência (broker)" (esse acesso é calculado a partir
-- do papel, não da hierarquia), por isso o Super Admin ficava sem ver a área
-- de gestão da agência a não ser que também fosse marcado como "diretor" —
-- o que exigia trocar o papel principal e perder o resto.
--
-- `extra_roles` guarda papéis adicionais ATIVOS, além do papel principal
-- (role_key). As capacidades/acesso passam a ser a UNIÃO de todos os papéis
-- ativos (ver src/lib/data/roles.ts -> agentRoleKeys). Aditivo e compatível:
-- por omissão fica vazio e o comportamento não muda para ninguém.
alter table public.profiles
  add column if not exists extra_roles text[] not null default '{}';

comment on column public.profiles.extra_roles is
  'Papéis adicionais ativos neste perfil, além de role_key. O acesso é a união de role_key + extra_roles.';
