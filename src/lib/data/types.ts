export type Operation = "venda" | "arrendamento";

/** Categoria do imóvel — texto livre entre um conjunto alargado (ver TIPOS em
 *  lib/imovel/model). Mantido como alias de string para não ser frágil. */
export type PropertyType = string;

export type PropertyStatus =
  | "novo"
  | "destaque"
  | "reduzido"
  | "oportunidade"
  | "reservado"
  | "cpcv"
  | "vendido"
  | "arrendado";

export type EnergyRating =
  | "A+"
  | "A"
  | "B"
  | "B-"
  | "C"
  | "D"
  | "E"
  | "F"
  | "G"
  | "NC";

/** Comunicado/notícia local publicado pela própria agência (conquistas, etc.). */
export interface AgencyNewsItem {
  id: string;
  title: string;
  body: string;
  date: string;
  category?: "Comunidade" | "Mercado local" | "Recrutamento" | "Tecnologia" | "Projetos" | "Agência";
  image?: string;
}

/** Prémio/distinção da agência (mostrado na ficha pública). */
export interface AgencyPrize {
  title: string;
  year?: string;
}

/** Documentos legais obrigatórios carregados (comprovativo AMI, etc.). */
export type AgencyDocKind = "ami_comprovativo" | "certidao_permanente" | "registo_comercial" | "seguro_rc";

export interface Agency {
  id: string;
  name: string;
  /** Public montra slug, e.g. "algarve". */
  slug: string;
  region: string;
  /** Código numérico da agência (2 dígitos) para as referências legíveis. */
  code?: number;
  referenceCityCode?: number;
  /** Oculta a agência do site público (back office continua a vê-la). */
  suspended?: boolean;
  /** Serviços prestados pela agência, mostrados na ficha pública. */
  services?: string[];
  /** O broker decide o que aparece na montra pública da agência. */
  showActive?: boolean;
  showSold?: boolean;
  showReserved?: boolean;
  /** Notícias locais / comunicados da agência (conquistas, eventos, etc.). */
  news?: AgencyNewsItem[];
  /** Apresentação pública (texto livre). */
  description?: string;
  photos?: string[];
  prizes?: AgencyPrize[];
  /** Dados legais obrigatórios (licença AMI, NIPC, CAE, etc.). */
  amiLicense?: string;
  amiExpires?: string;
  nipc?: string;
  cae?: string;
  legalEmail?: string;
  docs?: Partial<Record<AgencyDocKind, string>>;
}

/** Papel hierárquico (governa permissões e aprovações). */
/** Papel hierárquico (governa permissões e aprovações).
 *  admin = administração global (marca, várias agências);
 *  diretor = diretor de agência / broker (gere uma agência);
 *  coordenador = coordenação de equipa dentro da agência;
 *  agente / agente_ami = consultor (com AMI próprio = independente). */
export type RoleKey =
  | "superadmin"
  | "admin"
  | "diretor"
  | "coordenador"
  | "marketing"
  | "recrutamento"
  | "apoio"
  | "agente"
  | "agente_ami"
  | "advogado"
  | "parceiro";

export interface Agent {
  id: string;
  name: string;
  role: string;
  /** Papel hierárquico para permissões/aprovações. */
  roleKey?: RoleKey;
  /** Papéis adicionais ativos, além de roleKey (ex.: Super Admin + Diretor de
   *  agência, para ter acesso de broker sem perder a supervisão global). As
   *  capacidades/acesso resultam da UNIÃO de todos os papéis ativos. */
  extraRoles?: RoleKey[];
  /** Consultor com AMI próprio (independente): publica sem aprovação da marca,
   *  assumindo responsabilidade e documentação própria. */
  ownAMI?: boolean;
  agency: string;
  /** Link to the Agency this consultant belongs to. */
  agencyId: string;
  /** Código numérico do agente (4 dígitos) para as referências legíveis. */
  code?: number;
  /** Alias/cargo escolhido pelo próprio para aparecer ao público (ex.:
   *  "Consultor imobiliário") em vez do papel interno (ex.: "Administração"),
   *  que nunca deve ser exposto fora da equipa. */
  publicTitle?: string;
  /** Full international phone for wa.me click-to-chat, digits only. */
  whatsapp: string;
  /** Email do consultor (para cópia de comunicações ao agente). */
  email?: string;
  /** Accent color token for the initials-avatar fallback. */
  accent: string;
  /** Headshot under /public/agents; falls back to initials when absent. */
  photo?: string;
  /** Banner da montra pública, publicado após aprovação editorial. */
  banner?: string;
}

/** Estado de aprovação de publicação. */
export type ApprovalStatus = "rascunho" | "pendente" | "aprovado" | "rejeitado";

export interface Property {
  id: string;
  /** Slug SEO opcional da ficha pública. */
  slug?: string;
  /** Public listing reference, e.g. "HP1101-01" (agência 1 · cidade 1 · agente 01 ·
   *  1.º imóvel) — gerada sempre pelo servidor, nunca editável. */
  reference: string;
  /** ID antigo (outra agência/plataforma), só para imóveis migrados — nunca
   *  público, só de consulta interna no backoffice. */
  legacyReference?: string;
  /** Previous references retained for existing public links. */
  referenceAliases?: string[];
  title: string;
  operation: Operation;
  /** Tipo de negócio detalhado (venda, permuta, trespasse, arrendamento ao ano,
   *  curta duração, timesharing, cedência…). `operation` é a versão coarse. */
  businessType?: string;
  acceptsExchange?: boolean;
  type: PropertyType;
  /** Typology: T0–T5, or null for land. */
  typology: string | null;
  price: number;
  /** Preço visível ao público (auto-oculto quando vendido/CPCV). */
  priceVisible?: boolean;
  /** Gross private area in m². */
  area: number;
  beds: number;
  baths: number;
  parish: string;
  municipality: string;
  /** Morada exata, apenas pública quando locationPrivacy é "exact". */
  streetName?: string;
  streetNumber?: string;
  postalCode?: string;
  /** Distrito — indexação em portais e organização por zona. */
  district?: string;
  /** Empreendimento novo (nova construção): categoria própria na montra e
   *  exportação com a flag de obra nova para os portais. */
  isDevelopment?: boolean;
  /** Nome do empreendimento (ex.: "Jardins do Tejo") quando aplicável. */
  developmentName?: string;
  /** Identificação interna da fração/lote no empreendimento. */
  unitLabel?: string;
  /** Fase da obra do empreendimento — informa o comprador do estado. */
  developmentStage?: "planta" | "construcao" | "pronto";
  /** Nº total de frações/lotes do empreendimento (informativo). */
  developmentUnits?: number;
  /** Empreendimento: gama de tipologias, preço "desde" e previsão de entrega. */
  developmentTypologies?: string;
  developmentPriceFrom?: number;
  developmentDelivery?: string;
  /** Encargos correntes (IMI, condomínio, etc.). */
  expenses?: { label: string; value: number; period: "mensal" | "anual" }[];
  /** Contactos do proprietário — PRIVADOS (nunca renderizados no público). */
  ownerName?: string;
  ownerPhone?: string;
  ownerEmail?: string;
  ownerNif?: string;
  /** Etiquetas (manuais + automáticas). */
  tags?: string[];
  /** Placa colocada / chaves na agência (operacional interno). */
  hasPlaca?: boolean;
  hasKeys?: boolean;
  /** Estado operacional: activo é o único público. */
  listingState?: "activo" | "pendente" | "inactivo";
  /** Fora de mercado: visível à agência, nunca ao público/portais. */
  offMarket?: boolean;
  /** Brochura pública autorizada do empreendimento. Nunca é inventada: só
   * aparece na montra quando o URL foi preenchido no backoffice. */
  developmentBrochureUrl?: string;
  /** Curadoria HousePro Signature — só fica visível após aprovação editorial. */
  isSignature?: boolean;
  signatureStatus?: "candidate" | "pending" | "approved" | "rejected";
  signatureOrder?: number;
  signatureHeroUrl?: string;
  signatureEditorialTitle?: string;
  signatureEditorialIntro?: string;
  signatureAttributes?: string[];
  signatureCollection?: string;
  signatureVisibility?: "public" | "private";
  signaturePriceVisible?: boolean;
  signatureFeatured?: boolean;
  energy: EnergyRating;
  status: PropertyStatus | null;
  /** Cover image path under /public/properties. */
  image: string;
  /** Optional gallery (real photos); cover first. */
  gallery?: string[];
  /** Metadados por foto. O original sem marca permite regenerar a versão pública. */
  galleryMeta?: {
    url: string;
    division?: string;
    originalUrl?: string;
    originalClean?: boolean;
    watermarkVersion?: string;
  }[];
  /** Link de vídeo (YouTube, Vimeo, etc.). */
  videoUrl?: string;
  /** Link do tour virtual 3D (Matterport, etc.). */
  tourUrl?: string;
  /** Plantas do imóvel (imagens). Ativa o separador "Plantas" quando existem. */
  plans?: string[];
  /** Pares antes/depois (virtual staging / obras) para o slider interativo. */
  beforeAfter?: { before: string; after: string; label?: string }[];
  /** Título editorial da página do imóvel (ex.: "Uma casa desenhada para o
   *  mar"). Editável no CMS; quando ausente usa-se um título neutro. */
  editorialTitle?: string;
  /** One-line teaser shown on the listing page. */
  shortDescription?: string;
  /** Full marketing description (paragraphs). */
  description?: string;
  /** Meta descrição SEO (separada da descrição curta pública). */
  seoDescription?: string;
  /** Palavras-chave SEO, separadas por vírgula. */
  keywords?: string;
  /** Área útil (privativa) em m². */
  areaUtil?: number;
  /** Área dependente (varandas, arrecadação…) em m². */
  areaDependente?: number;
  /** Área de terreno / lote em m² (moradias, terrenos). */
  landArea?: number;
  /** Tem garagem / lugar de estacionamento. */
  garage?: boolean;
  /** Tem elevador. */
  elevator?: boolean;
  /** Acessível / com rampa. */
  accessible?: boolean;
  orientation?: string[];
  conservation?: string;
  rented?: boolean;
  hasTenant?: boolean;
  floorLabel?: string;
  blockLabel?: string;
  lotLabel?: string;
  doorLabel?: string;
  urbanizationName?: string;
  bankOwned?: boolean;
  wheelchairAccess?: boolean;
  rampAccess?: boolean;
  heatingType?: "individual" | "central" | "unavailable";
  /** Vista (ex.: "Mar", "Serra", "Sem vista"). */
  view?: string;
  /** Equipamentos (ex.: "Ar condicionado", "Piscina"). */
  amenities?: string[];
  /** Notas sobre a zona/comunidade envolvente. */
  neighborhoodNotes?: string;
  /** Ano de construção. */
  constructionYear?: number;
  /** Coordenadas para marcador preciso no mapa; opcional. */
  lat?: number;
  lng?: number;
  /** Privacidade da localização: exata, aproximada, só localidade ou oculta.
   *  Quando ausente assume-se "approx" (não revela a morada exata). */
  locationPrivacy?: "exact" | "approx" | "locality" | "hidden";
  /** object-position da fotografia de capa no hero (ex.: "center 30%"). */
  imageFocus?: string;
  /** Base da comissão: percentagem do preço ou valor fixo. */
  commissionType?: "percent" | "fixed";
  /** Comissão em % do preço de venda (quando commissionType = "percent"). */
  commissionPct?: number;
  /** Comissão em € (quando commissionType = "fixed"). */
  commissionFixed?: number;
  /** Justificação interna quando a administração autoriza comissão abaixo do
   *  mínimo do escalão. A presença ativa a exceção. */
  commissionJustification?: string;
  /** Quem autorizou a exceção (admin/coordenação). */
  commissionApprovedBy?: string;
  /** Tipos de documento já carregados (para a nota de documentação). */
  documents?: string[];
  /** Documentos carregados: ficheiro/URL, tipo e validação — nunca públicos. */
  documentsMeta?: { name: string; kind: string; url: string; mime?: string; validated?: boolean }[];
  /** Licença de utilização averbada na certidão predial permanente — dispensa
   *  upload em separado desse documento obrigatório. */
  licenseEndorsed?: boolean;
  /** Tipo de vendedor — "empresa" exige certidão permanente de empresa. */
  sellerType?: "particular" | "empresa";
  /** Contrato de mediação (CMI): exclusivo vs aberto; renovável; datas. */
  cmiExclusive?: boolean;
  cmiRenewable?: boolean;
  cmiStart?: string;
  cmiMonths?: number;
  /** Validade do certificado energético (ISO date) — alerta de expiração. */
  energyCertExpiry?: string;
  /** Estado de aprovação de publicação. Oculto ao público até "aprovado".
   *  Imóveis de agentes com AMI próprio nascem "aprovado". */
  approval?: ApprovalStatus;
  /** Momento em que foi submetido a aprovação (para o SLA de 24/48h). */
  submittedAt?: string;
  /** Quem aprovou/rejeitou e porquê. */
  approvedBy?: string;
  rejectionReason?: string;
  /** Imóvel EXCLUSIVO/luxury com página dedicada — só quando os critérios de
   *  singularidade e valor comprovado estão cumpridos (ver exclusiveEligibility). */
  exclusive?: boolean;
  /** Frase-assinatura da página exclusiva (curta e editorial). */
  exclusiveTagline?: string;
  /** Narrativa/história do imóvel para a página exclusiva. */
  exclusiveStory?: string;
  /** Justificação da singularidade (o que o torna único). */
  singularityNote?: string;
  /** Angariador principal. */
  agentId: string;
  /** Perfil real do angariador (resolvido do Supabase quando disponível). */
  agent?: Agent;
  /** Co-angariadores (parceria no mesmo imóvel). O contacto/lead aparece a
   *  todos e a comissão é repartida. */
  coAgentIds?: string[];
  /** Repartição da comissão por agente (% que somam 100). Se ausente e houver
   *  co-angariadores, divide-se em partes iguais. */
  commissionSplit?: { agentId: string; pct: number }[];
  /** Engagement proxy 0–100 (visitas + leads + favoritos) for ranking. */
  interest?: number;
  /** ISO date the listing went live, for recency ranking. */
  listedAt?: string;
  /** ISO completion date for sold or rented listings; fixed when the status changes. */
  soldAt?: string;
  /** Actual CPCV signing date; sale speed ends here, not at the deed. */
  cpcvAt?: string;
}
