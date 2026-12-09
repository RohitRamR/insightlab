-- Mosaic InsightLab — Supabase / Postgres schema.
-- Mirrors the local SQLite schema in lib/db.ts (same table and column names) so the data
-- layer can be swapped without changing page code. Adds workspace membership, roles,
-- row-level security and a pgvector column for semantic evidence search.

create extension if not exists vector;
create extension if not exists pgcrypto;

-- ---------- tenancy and roles ----------
create table workspaces (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create type workspace_role as enum ('admin', 'researcher', 'analyst', 'viewer');

create table workspace_members (
  workspace_id text not null references workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role workspace_role not null default 'viewer',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create or replace function is_member(ws text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from workspace_members m where m.workspace_id = ws and m.user_id = auth.uid());
$$;
create or replace function can_edit(ws text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from workspace_members m where m.workspace_id = ws and m.user_id = auth.uid() and m.role in ('admin', 'researcher', 'analyst'));
$$;
create or replace function is_admin(ws text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from workspace_members m where m.workspace_id = ws and m.user_id = auth.uid() and m.role = 'admin');
$$;

-- ---------- core entities ----------
create table projects (
  id text primary key default gen_random_uuid()::text,
  workspace_id text not null references workspaces(id) on delete cascade,
  name text not null, research_question text, objective text,
  status text not null default 'active' check (status in ('active', 'archived')),
  date_from date, date_to date, is_sample boolean not null default false,
  created_at timestamptz not null default now()
);

create table brands (
  id text primary key default gen_random_uuid()::text,
  workspace_id text not null references workspaces(id) on delete cascade,
  name text not null, description text, category text, target_segments text,
  archived boolean not null default false, is_sample boolean not null default false,
  created_at timestamptz not null default now()
);

create table products (
  id text primary key default gen_random_uuid()::text,
  brand_id text not null references brands(id) on delete cascade,
  name text not null, category text, variant text, url text,
  archived boolean not null default false, is_sample boolean not null default false,
  created_at timestamptz not null default now()
);

create table project_products (
  project_id text not null references projects(id) on delete cascade,
  product_id text not null references products(id) on delete cascade,
  primary key (project_id, product_id)
);

create table competitors (
  id text primary key default gen_random_uuid()::text,
  workspace_id text not null references workspaces(id) on delete cascade,
  name text not null, website text, category text, notes text,
  brand_id text references brands(id) on delete set null,
  is_sample boolean not null default false, created_at timestamptz not null default now()
);

create table competitor_products (
  id text primary key default gen_random_uuid()::text,
  competitor_id text not null references competitors(id) on delete cascade,
  name text not null, category text,
  price numeric, price_source text, research_date date,
  positioning text, claims text,
  compared_product_id text references products(id) on delete set null,
  is_sample boolean not null default false, created_at timestamptz not null default now(),
  constraint price_needs_source check (price is null or price_source is not null)
);

-- ---------- evidence ----------
create table feedback_sources (
  id text primary key default gen_random_uuid()::text,
  workspace_id text not null references workspaces(id) on delete cascade,
  source_name text not null, source_type text not null,
  permission_status text not null default 'unverified' check (permission_status in ('permitted', 'unverified', 'restricted', 'not_permitted')),
  terms_reference text, usage_restrictions text, retention_days integer,
  allow_ai_processing boolean not null default true,
  last_import_at timestamptz, is_sample boolean not null default false,
  created_at timestamptz not null default now()
);

create table imports (
  id text primary key default gen_random_uuid()::text,
  project_id text not null references projects(id) on delete cascade,
  source_id text references feedback_sources(id) on delete set null,
  file_name text, file_hash text,
  total_rows integer, imported integer, duplicates integer, invalid integer, needs_review integer,
  rejected_json jsonb, created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table feedback_records (
  id text primary key default gen_random_uuid()::text,
  project_id text not null references projects(id) on delete cascade,
  product_id text references products(id) on delete set null,
  competitor_product_id text references competitor_products(id) on delete set null,
  source_id text references feedback_sources(id) on delete set null,
  import_id text references imports(id) on delete set null,
  original_text text not null, normalized_text text not null, content_hash text not null,
  rating numeric check (rating is null or (rating >= 0 and rating <= 5)),
  feedback_date date,
  source_url text, external_id text, exclusion_reason text check (exclusion_reason is null or exclusion_reason in ('off_topic', 'non_english')),
  evidence_type text not null default 'public' check (evidence_type in ('public', 'direct', 'internal', 'survey')),
  customer_segment text,
  customer_ref text, -- pseudonymised (hashed) customer identifier only; never names or contact details
  verified_purchase boolean,
  verification_status text not null default 'unverified',
  is_irrelevant boolean not null default false,
  is_sample boolean not null default false,
  embedding vector(1024),
  created_at timestamptz not null default now()
);
create index idx_fr_project on feedback_records(project_id);
create index idx_fr_hash on feedback_records(project_id, content_hash);
create index idx_fr_embedding on feedback_records using hnsw (embedding vector_cosine_ops);

create table interviews (
  id text primary key default gen_random_uuid()::text,
  project_id text not null references projects(id) on delete cascade,
  reference_code text not null, interview_date date,
  consent_status text not null default 'pending' check (consent_status in ('given', 'pending', 'declined', 'withdrawn')),
  product_id text references products(id) on delete set null,
  relationship text, interviewer text, method text, customer_segment text, notes text,
  transcript_name text, created_at timestamptz not null default now()
);

create table interview_responses (
  id text primary key default gen_random_uuid()::text,
  interview_id text not null references interviews(id) on delete cascade,
  question text not null, response text not null, sort integer not null default 0,
  embedding vector(1024),
  created_at timestamptz not null default now()
);

-- ---------- analysis ----------
create table analysis_runs (
  id text primary key default gen_random_uuid()::text,
  project_id text not null references projects(id) on delete cascade,
  status text not null check (status in ('queued', 'processing', 'completed', 'needs_review', 'failed')),
  provider text not null, model_version text, prompt_version text,
  started_at timestamptz, finished_at timestamptz, error text, stats_json jsonb,
  created_at timestamptz not null default now()
);

create table feedback_analyses (
  id text primary key default gen_random_uuid()::text,
  run_id text references analysis_runs(id) on delete set null,
  feedback_id text references feedback_records(id) on delete cascade,
  interview_response_id text references interview_responses(id) on delete cascade,
  sentiment text not null check (sentiment in ('positive', 'negative', 'neutral', 'mixed')),
  aspects_json jsonb not null, statements_json jsonb not null, needs_json jsonb not null,
  is_assumption boolean not null default false, severity integer,
  provider text not null, model_version text,
  analyst_corrected boolean not null default false, analyst_note text,
  created_at timestamptz not null default now(),
  check (feedback_id is not null or interview_response_id is not null)
);
create unique index idx_fa_fb on feedback_analyses(feedback_id) where feedback_id is not null;
create unique index idx_fa_ir on feedback_analyses(interview_response_id) where interview_response_id is not null;

create table problem_clusters (
  id text primary key default gen_random_uuid()::text,
  project_id text not null references projects(id) on delete cascade,
  run_id text, key text not null, manual boolean not null default false,
  title text not null, description text, topic text, customer_need text,
  frequency integer not null default 0, distinct_customers integer not null default 0,
  distinct_interviews integer not null default 0, severity integer not null default 0,
  severity_override integer, evidence_strength integer not null default 0,
  trend_json jsonb, emerging boolean not null default false, explanation text,
  status text not null default 'needs_review',
  analyst_notes text, updated_at timestamptz, created_at timestamptz not null default now()
);
create unique index idx_pc_key on problem_clusters(project_id, key);

create table cluster_merges (
  project_id text not null references projects(id) on delete cascade,
  from_key text not null, to_key text not null,
  primary key (project_id, from_key)
);

create table personas (
  id text primary key default gen_random_uuid()::text,
  project_id text not null references projects(id) on delete cascade,
  key text not null, title text not null, description text, data_json jsonb not null,
  record_count integer not null default 0, evidence_strength integer not null default 0,
  status text not null default 'hypothesis', analyst_notes text,
  created_at timestamptz not null default now()
);
create unique index idx_persona_key on personas(project_id, key);

create table evidence_links (
  id text primary key default gen_random_uuid()::text,
  cluster_id text references problem_clusters(id) on delete cascade,
  persona_id text references personas(id) on delete cascade,
  feedback_id text references feedback_records(id) on delete cascade,
  interview_response_id text references interview_responses(id) on delete cascade,
  excerpt text, reason text, pinned boolean not null default false,
  created_at timestamptz not null default now(),
  check (feedback_id is not null or interview_response_id is not null)
);
create index idx_el_cluster on evidence_links(cluster_id);
create index idx_el_persona on evidence_links(persona_id);

-- ---------- opportunities, solutions, reports ----------
create table opportunities (
  id text primary key default gen_random_uuid()::text,
  project_id text not null references projects(id) on delete cascade,
  cluster_id text not null references problem_clusters(id) on delete restrict,
  title text not null, category text not null, customer_need text, target_segment text,
  potential_solution text,
  f integer not null check (f between 0 and 100), s integer not null check (s between 0 and 100),
  i integer not null check (i between 0 and 100), m integer not null check (m between 0 and 100),
  c integer not null check (c between 0 and 100),
  score numeric not null, score_notes text, estimated_impact text, difficulty text, validation_experiment text,
  status text not null default 'discovered' check (status in ('discovered', 'validation_needed', 'testing', 'validated', 'rejected')),
  owner text, created_at timestamptz not null default now(), updated_at timestamptz
);

create table opportunity_events (
  id text primary key default gen_random_uuid()::text,
  opportunity_id text not null references opportunities(id) on delete cascade,
  event text not null, note text, actor_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table recommendations (
  id text primary key default gen_random_uuid()::text,
  opportunity_id text not null references opportunities(id) on delete cascade,
  kind text not null, title text not null, body_json jsonb not null, evidence_ids_json jsonb not null,
  provider text not null, status text not null default 'proposed' check (status in ('proposed', 'accepted', 'rejected')),
  created_at timestamptz not null default now()
);

create table reports (
  id text primary key default gen_random_uuid()::text,
  project_id text not null references projects(id) on delete cascade,
  report_type text not null, title text not null, snapshot_json jsonb not null,
  data_cutoff date not null, contains_sample boolean not null default false,
  created_by uuid references auth.users(id), created_at timestamptz not null default now()
);

create table connectors (
  id text primary key default gen_random_uuid()::text,
  project_id text not null references projects(id) on delete cascade,
  type text not null check (type in ('reddit', 'youtube', 'appstore', 'feed')), name text not null, config_json jsonb not null,
  product_id text references products(id) on delete set null,
  competitor_product_id text references competitor_products(id) on delete set null,
  source_id text references feedback_sources(id) on delete set null,
  schedule_hours integer not null default 24, auto_analyse boolean not null default true, enabled boolean not null default true,
  running boolean not null default false, last_run_at timestamptz, last_status text, last_error text, last_stats_json jsonb,
  created_at timestamptz not null default now()
);
create index idx_fr_external on feedback_records(project_id, external_id);

create table settings (
  workspace_id text not null references workspaces(id) on delete cascade,
  key text not null, value jsonb not null,
  primary key (workspace_id, key)
);

create table audit_logs (
  id text primary key default gen_random_uuid()::text,
  workspace_id text references workspaces(id) on delete cascade,
  actor_id uuid references auth.users(id),
  action text not null, entity text, entity_id text, detail text,
  created_at timestamptz not null default now()
);

-- ---------- row-level security ----------
-- Helper: workspace of a project.
create or replace function project_ws(pid text) returns text
language sql stable security definer set search_path = public as $$ select workspace_id from projects where id = pid $$;

alter table workspaces enable row level security;
alter table workspace_members enable row level security;
alter table projects enable row level security;
alter table brands enable row level security;
alter table products enable row level security;
alter table project_products enable row level security;
alter table competitors enable row level security;
alter table competitor_products enable row level security;
alter table feedback_sources enable row level security;
alter table imports enable row level security;
alter table feedback_records enable row level security;
alter table interviews enable row level security;
alter table interview_responses enable row level security;
alter table analysis_runs enable row level security;
alter table feedback_analyses enable row level security;
alter table problem_clusters enable row level security;
alter table cluster_merges enable row level security;
alter table personas enable row level security;
alter table evidence_links enable row level security;
alter table opportunities enable row level security;
alter table opportunity_events enable row level security;
alter table recommendations enable row level security;
alter table reports enable row level security;
alter table settings enable row level security;
alter table connectors enable row level security;
alter table audit_logs enable row level security;

create policy ws_read on workspaces for select using (is_member(id));
create policy ws_admin on workspaces for update using (is_admin(id));
create policy members_read on workspace_members for select using (is_member(workspace_id));
create policy members_admin on workspace_members for all using (is_admin(workspace_id)) with check (is_admin(workspace_id));

-- Workspace-scoped tables.
create policy read on projects for select using (is_member(workspace_id));
create policy write on projects for all using (can_edit(workspace_id)) with check (can_edit(workspace_id));
create policy read on brands for select using (is_member(workspace_id));
create policy write on brands for all using (can_edit(workspace_id)) with check (can_edit(workspace_id));
create policy read on competitors for select using (is_member(workspace_id));
create policy write on competitors for all using (can_edit(workspace_id)) with check (can_edit(workspace_id));
create policy read on feedback_sources for select using (is_member(workspace_id));
create policy write on feedback_sources for all using (is_admin(workspace_id)) with check (is_admin(workspace_id));
create policy read on settings for select using (is_member(workspace_id));
create policy write on settings for all using (is_admin(workspace_id)) with check (is_admin(workspace_id));
create policy read on audit_logs for select using (is_admin(workspace_id));
create policy audit_insert on audit_logs for insert with check (is_member(workspace_id));

-- Child tables of brands / competitors.
create policy read on products for select using (is_member((select workspace_id from brands b where b.id = brand_id)));
create policy write on products for all using (can_edit((select workspace_id from brands b where b.id = brand_id))) with check (can_edit((select workspace_id from brands b where b.id = brand_id)));
create policy read on competitor_products for select using (is_member((select workspace_id from competitors c where c.id = competitor_id)));
create policy write on competitor_products for all using (can_edit((select workspace_id from competitors c where c.id = competitor_id))) with check (can_edit((select workspace_id from competitors c where c.id = competitor_id)));

-- Project-scoped tables.
do $$
declare t text;
begin
  foreach t in array array['project_products', 'connectors', 'imports', 'feedback_records', 'interviews', 'analysis_runs', 'problem_clusters', 'cluster_merges', 'personas', 'opportunities', 'reports']
  loop
    execute format('create policy read on %I for select using (is_member(project_ws(project_id)))', t);
    execute format('create policy write on %I for all using (can_edit(project_ws(project_id))) with check (can_edit(project_ws(project_id)))', t);
  end loop;
end $$;

-- Grandchild tables.
create policy read on interview_responses for select using (is_member(project_ws((select project_id from interviews i where i.id = interview_id))));
create policy write on interview_responses for all using (can_edit(project_ws((select project_id from interviews i where i.id = interview_id)))) with check (can_edit(project_ws((select project_id from interviews i where i.id = interview_id))));
create policy read on opportunity_events for select using (is_member(project_ws((select project_id from opportunities o where o.id = opportunity_id))));
create policy write on opportunity_events for all using (can_edit(project_ws((select project_id from opportunities o where o.id = opportunity_id)))) with check (can_edit(project_ws((select project_id from opportunities o where o.id = opportunity_id))));
create policy read on recommendations for select using (is_member(project_ws((select project_id from opportunities o where o.id = opportunity_id))));
create policy write on recommendations for all using (can_edit(project_ws((select project_id from opportunities o where o.id = opportunity_id)))) with check (can_edit(project_ws((select project_id from opportunities o where o.id = opportunity_id))));
create policy read on feedback_analyses for select using (is_member(project_ws(coalesce(
  (select project_id from feedback_records f where f.id = feedback_id),
  (select i.project_id from interview_responses r join interviews i on i.id = r.interview_id where r.id = interview_response_id)))));
create policy write on feedback_analyses for all using (can_edit(project_ws(coalesce(
  (select project_id from feedback_records f where f.id = feedback_id),
  (select i.project_id from interview_responses r join interviews i on i.id = r.interview_id where r.id = interview_response_id)))));
create policy read on evidence_links for select using (is_member(project_ws(coalesce(
  (select project_id from problem_clusters c where c.id = cluster_id),
  (select project_id from personas p where p.id = persona_id)))));
create policy write on evidence_links for all using (can_edit(project_ws(coalesce(
  (select project_id from problem_clusters c where c.id = cluster_id),
  (select project_id from personas p where p.id = persona_id)))));

-- Semantic evidence search (embeddings populated by a server-side job).
create or replace function match_feedback(pid text, query vector(1024), k integer default 20)
returns table (id text, original_text text, similarity real)
language sql stable as $$
  select f.id, f.original_text, (1 - (f.embedding <=> query))::real
  from feedback_records f
  where f.project_id = pid and f.embedding is not null and f.is_irrelevant = false
  order by f.embedding <=> query limit k;
$$;
