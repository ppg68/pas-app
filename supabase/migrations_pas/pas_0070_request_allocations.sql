-- PAS 0070: an IR can be charged to more than one project.
--
-- requests.project_code / budget_line stay the MAIN project (first row): everything that reads them (contracts, invoices,
-- CUP, folders, emails) keeps working. When the IR is split, requests.allocations holds ALL the rows, main one included:
--   [{"project_code": "238E", "budget_line": "01.02", "share": 70, "note": "from March"},
--    {"project_code": "217E", "budget_line": "01.02", "share": 30, "note": "January-February"}]
-- The shares add up to 100. An empty array = the whole IR on the main project.
-- Apply with psql / SQL Editor (NOT `supabase db push`). Run after pas_0069.

alter table pas.requests add column if not exists allocations jsonb not null default '[]'::jsonb;

notify pgrst, 'reload schema';
