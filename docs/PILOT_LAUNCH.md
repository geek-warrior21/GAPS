# Launch Runbook (Open All-Ages Live Site)

Follow these steps in order to turn the demo deployment into the live open-access site.

## 1. Update hPanel environment variables

In Hostinger hPanel → Node.js Web App → Environment Variables, set these exact values before redeploying:

- `NODE_ENV=production`
- `SEED_DEMO=false`
- `DB_SSL=require`
- `DB_POOL_MAX=10`
- `DB_TIMEOUTS_VIA=role` (Supabase session pooler; `pnpm ops:migrate` sets role timeouts)
- `SIGNUP_MODE=open` (invites still work for anyone who has one)
- `LEARNER_AGE_POLICY=open` (all ages; under-13s get reviewed catalog only)
- Leave `PILOT_MIN_AGE` unset/empty (no minimum age on sign-up)
- `SCHOOL_FEATURES_ENABLED=false`
- `CONTENT_SERVE_DRAFTS=false`
- `METHOD_V1_ENABLED=true`
- Generate fresh 32+ byte secrets locally (`openssl rand -base64 48` for `SESSION_SECRET`, `openssl rand -base64 32` for `TOTP_SECRET_KEY`, `openssl rand -hex 32` for `OPS_TICK_TOKEN`) and paste them into hPanel. Rotating `SESSION_SECRET` invalidates all prior sessions.
- `APP_BASE_URL=https://<your-live-domain>`
- `PRIVACY_CONTACT_EMAIL=<your-privacy-email>`
- `PILOT_PARENT_ACK=true`
- `PRIVACY_VERSION=launch-2026-12`
- `TERMS_VERSION=launch-2026-12`
- `GATE_MIN_LESSONS=300`
- Error tracking defaults (optional):
  - `ERRORS_MAX_PER_MINUTE=120`
  - `ERRORS_RETENTION_DAYS=30`
  - `ERRORS_DEGRADED_PER_HOUR=50`
- Auth rate limits (per IP limits accommodate school Wi-Fi and shared mobile NAT; per-account limits stay tight):
  - `RATE_LIMIT_SIGNUP_IP_MAX=200`
  - `RATE_LIMIT_SIGNUP_IP_WINDOW_MINUTES=60`
  - `RATE_LIMIT_SIGNUP_ACCOUNT_MAX=5`
  - `RATE_LIMIT_SIGNUP_ACCOUNT_WINDOW_MINUTES=60`
  - `RATE_LIMIT_SIGNIN_IP_MAX=300`
  - `RATE_LIMIT_SIGNIN_IP_WINDOW_MINUTES=15`
  - `RATE_LIMIT_SIGNIN_ACCOUNT_MAX=10`
  - `RATE_LIMIT_SIGNIN_ACCOUNT_WINDOW_MINUTES=15`
- Keep `LLM_PROVIDER=disabled`. Ensure there is **no** `ISOQUANT_API_KEY` or `OPENAI_API_KEY`, **no** `LIBRARY_GENERATION_ENABLED`, and **no** `PROVIDER_TERMS_*` set.
- Ensure `COOKIE_INSECURE` and `LAN_DEMO_HTTP` are **never** present in hPanel.

## 2. What the push deploys

- All reviewed core courses (`Fractions`, `Electric Circuits`), `/privacy`, `/terms`, parent acknowledgment, per-IP and per-account rate limits, in-app feedback, `/console/feedback`, `/console/pilot` (including daily sign-ups & under-13/13+ counts), and PWA installability (`manifest`, `sw.js`, `/offline`).
- The 5 demo library topics (`Physical and Chemical Changes`, `Heat`, `Motion and Time`, `Our Solar System`, `Money Basics: Budgets and Saving`) remain marked unapproved (`needs_changes`) and **stay hidden in production** (`CONTENT_SERVE_DRAFTS=false`) unless a founder explicitly reviews and approves them first.
- All school features (teacher pages, class codes, class join, school shelves) remain off under `SCHOOL_FEATURES_ENABLED=false`.

## 3. Pre-deploy database migration and content sync (run BEFORE Deploy)

Migrations (`0037_learner_feedback`, `0038_pilot_metrics_cache`, `0039_pwa_events`, `0040_error_tracking`) and catalog content sync do **not** run automatically at app start. Run them from your laptop **before** clicking Deploy in hPanel, passing `DATABASE_URL` only for these commands:

```sh
# 1. Read-only health/status check (confirms TLS, role timeouts, pending migrations):
DATABASE_URL="postgres://..." DB_SSL=require DB_TIMEOUTS_VIA=role pnpm ops:db-check

# 2. Backup + apply SQL migrations + sync curated content (packages/content) and catalog (content/catalog/plan.csv & topics/*.json):
DATABASE_URL="postgres://..." DB_SSL=require DB_TIMEOUTS_VIA=role pnpm ops:migrate

# 3. Re-check that zero pending migrations remain:
DATABASE_URL="postgres://..." DB_SSL=require DB_TIMEOUTS_VIA=role pnpm ops:db-check
```

When approved Class 6–10 library v2 topic files are later exported to `content/catalog/topics/` and committed, push/deploy and re-run `pnpm ops:migrate` from your laptop with the Supabase `DATABASE_URL` to load new/updated topic files (unchanged hashes are skipped automatically).

## 4. Push and deploy steps

1. Ensure `gem/work` / `demo` matches the release commit you want deployed and passes checks locally.
2. Push `demo` to GitHub (`git push origin demo`) to trigger `.github/workflows/hostinger-bundle.yml`.
3. Wait for the `Hostinger bundle` GitHub Action to turn green and update the `hostinger-deploy` branch.
4. In Hostinger hPanel, click **Deploy** (redeploy from `hostinger-deploy`, entry file `apps/web/server.js`) and confirm `/api/v1/health` returns `200` with `db: "ok"`.

## 5. Prepare the Supabase database (`pnpm pilot:prepare`)

Run this **once** from your laptop with `DATABASE_URL` pointing **only for this single command** at the Supabase database (never leave `SEED_DEMO=true` set):

```sh
# 1. Inspect host and row counts first (dry check without --confirm):
DATABASE_URL="postgres://..." pnpm pilot:prepare

# 2. Type --confirm and the exact host printed above:
DATABASE_URL="postgres://..." pnpm pilot:prepare --confirm --host <printed-db-host>
```

Make sure at least one real founder staff account already exists (or create one via `DATABASE_URL="postgres://..." pnpm ops:first-staff`) before deleting the seeded `admin@demo.gaps` account.

`pnpm pilot:prepare` removes **only** `DEMO7A`, the demo teacher (`teacher@demo.gaps`), the demo staff seed (`admin@demo.gaps`), the seeded demo students (`stu_01J0...01`–`08` and dev-only busy seed `stu_01J0...09` / `dev.busy@gaps.local`) and their attempts/sessions, and demo invites. It never touches courses, chapters, concepts, catalog topics, content reviews, real founder staff accounts, or any learner who signed up for real.

## 6. Phone smoke check on the live site

Open the live `APP_BASE_URL` on a phone and walk through:

1. Open `/privacy` and `/terms` and verify the under-13 rule, contact email, and links.
2. Start on the signed-out `/` landing page, tap **Start learning** to open `/signup`, register a new 14-year-old learner account (confirming under-18 parent acknowledgment checkbox is required), complete `/welcome` (level + pick 1–3 worlds), and answer your first lesson item.
3. Open `/home` and verify the learner dashboard renders at phone width: **Progress per world** cards, **This week and time** strip + counts, **Reviews due today** (showing caught-up or start review) & **Today's quest**, and **Milestones**.
4. Also sign up as a 12-year-old learner (confirming parent acknowledgment checkbox is required, sign-up succeeds with `PILOT_MIN_AGE` unset, and **no** AI options appear anywhere in `/welcome`, `/profile`, or `/worlds`).
5. Submit a 1–5 feedback rating on `/profile` or session end and confirm it appears in `/console/feedback`.
6. Confirm the PWA install card appears after the finished session (or via `/profile`) and `/offline` renders when offline.
7. Sign in as staff, open `/console/errors`, press **Send a test error**, and confirm both the server and client test errors appear.

## 7. Optional: invite batches in `/console/invites`

1. Sign in as staff and open `/console/invites` if you want invite codes to bring specific learners or cohorts in directly.
2. Create an invite batch and download the CSV of invite codes.
3. Monitor daily sign-ups, under-13/13+ split, weekly actives, and `method-1.0` indicators in `/console/pilot`.

## 8. Rollback

If an issue is discovered after deploy:

1. Find the previous known-good commit on `hostinger-deploy` (`git log origin/hostinger-deploy --oneline -5`).
2. Reset or deploy that previous `hostinger-deploy` commit in Hostinger hPanel (without modifying `main`/`gem/work` code history), or revert the offending commit on `demo` and re-run `Hostinger bundle`.
3. Verify `/api/v1/health` returns `200` with `db: "ok"`.
