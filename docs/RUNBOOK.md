# Gaps runbook

Operational notes for running Gaps. Agents never push, merge or deploy; these steps are for the
founder or whoever deploys.

## Deploy

### Database extensions

- Migration `0019` runs `CREATE EXTENSION IF NOT EXISTS pg_trgm` (catalog search and the guardrail
  recommendations use trigram matching). The production Postgres role that runs `pnpm db:migrate`
  must be allowed to create the `pg_trgm` extension. If it is not, an admin runs
  `CREATE EXTENSION IF NOT EXISTS pg_trgm;` on the production database before migrating.
