-- FirstFold: opportunity research and founder context
--
-- Why this migration exists
-- 1. research_runs.kind gains 'opportunities': evidence-backed research for
--    demand, switching, potential customers and distribution channels. It
--    reuses the existing run table, lease functions and public-data cache;
--    the old 'prospects' runs stay readable.
-- 2. analyses.founder_context (nullable): corrections and preferences the
--    founder gives (target audience, competitors, exclusions, capabilities
--    the product lacks). Validated by the server on read and write.
--
-- Safe to apply to a live database:
-- * Additive only. The kind check is replaced by a strict superset, so every
--   existing row still satisfies it. The new column is nullable with no
--   default, so existing rows are untouched.
-- * Access model unchanged: RLS on, no policies, no anon/authenticated
--   privileges; only the server (service_role) reads and writes, always after
--   an owner-checked analysis read.
-- * No data is dropped or rewritten.
--
-- Not applied by the implementation. Apply locally first (supabase db push
-- or the SQL editor), then to production when ready.

alter table public.research_runs drop constraint if exists research_runs_kind_check;
alter table public.research_runs add constraint research_runs_kind_check
  check (kind in ('prospects', 'market', 'opportunities'));

alter table public.analyses add column if not exists founder_context jsonb
  check (founder_context is null or (jsonb_typeof(founder_context) = 'object' and pg_column_size(founder_context) < 20000));

comment on column public.analyses.founder_context is
  'Founder-provided corrections and preferences that steer research. Null until the founder adds any.';
