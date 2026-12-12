-- FirstFold: website assessment
--
-- Why: the analysis now reviews the homepage as a first-time visitor sees it
-- (first impression, health check, strengths, prioritised fixes and messaging
-- suggestions). It is produced by the same model call as the product profile
-- but is a separate document with its own schema, so it gets its own column
-- rather than being folded into `profile`.
--
-- Safe to apply to a live database:
-- * Additive only. The column is nullable with no default, so existing rows
--   are untouched and analyses made before this change keep rendering (the
--   app shows them without the website review).
-- * No new table, function or grant: the column inherits product_profiles'
--   RLS (enabled, no policies) and service_role-only privileges.
-- * The app tolerates the column being absent when reading, so the deploy
--   order doesn't matter for existing analyses. New analyses need it: until
--   it exists, saving a product profile fails with a clear server log.

alter table public.product_profiles
  add column if not exists website_assessment jsonb
    check (website_assessment is null or jsonb_typeof(website_assessment) = 'object');

comment on column public.product_profiles.website_assessment is
  'Homepage review (schema version 2+): first impression, health check, strengths, prioritised fixes, messaging suggestions. Null for older analyses.';
