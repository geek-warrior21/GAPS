# Pilot Launch Runbook (50–100 Learners Aged 13+)

Follow these steps in order to turn the demo deployment into the invite-only individual-learner pilot.

## 1. Update hPanel environment variables

In Hostinger hPanel → Node.js Web App → Environment Variables, set these exact values before redeploying:

- `NODE_ENV=production`
- `SEED_DEMO=false`
- `SIGNUP_MODE=invite`
- `SCHOOL_FEATURES_ENABLED=false`
- `CONTENT_SERVE_DRAFTS=false`
- Generate a fresh `SESSION_SECRET` locally (`openssl rand -hex 32`) and paste it into hPanel. Rotating `SESSION_SECRET` invalidates all prior sessions.
- `APP_BASE_URL=https://<your-live-pilot-domain>`
- `PRIVACY_CONTACT_EMAIL=<your-pilot-privacy-email>`
- `PILOT_MIN_AGE=13`
- `PILOT_PARENT_ACK=true`
- `PRIVACY_VERSION=pilot-2026-12`
- `TERMS_VERSION=pilot-2026-12`
- `GATE_MIN_LESSONS=300`
- Keep `LLM_PROVIDER=disabled`. Ensure there is **no** `ISOQUANT_API_KEY` or `OPENAI_API_KEY`, **no** `LIBRARY_GENERATION_ENABLED`, and **no** `PROVIDER_TERMS_*` set.
- Ensure `COOKIE_INSECURE` and `LAN_DEMO_HTTP` are **never** present in hPanel.

## 2. What the push deploys

- All reviewed core courses (`Fractions`, `Electric Circuits`), `/privacy`, `/terms`, parent acknowledgment, in-app feedback, `/console/feedback`, `/console/pilot`, and PWA installability (`manifest`, `sw.js`, `/offline`).
- The 5 demo library topics (`Physical and Chemical Changes`, `Heat`, `Motion and Time`, `Our Solar System`, `Money Basics: Budgets and Saving`) remain marked unapproved (`needs_changes`) and **stay hidden in production** (`CONTENT_SERVE_DRAFTS=false`) unless a founder explicitly reviews and approves them first.
- All school features (teacher pages, class codes, class join, school shelves) remain off under `SCHOOL_FEATURES_ENABLED=false`.

## 3. Push and deploy steps

1. Ensure `gem/work` / `demo` matches the release commit you want deployed and passes checks locally.
2. Push `demo` to GitHub (`git push origin demo`) to trigger `.github/workflows/hostinger-bundle.yml`.
3. Wait for the `Hostinger bundle` GitHub Action to turn green and update the `hostinger-deploy` branch.
4. In Hostinger hPanel, click **Deploy** (redeploy from `hostinger-deploy`, entry file `apps/web/server.js`) and confirm `/api/v1/health` returns `200` with `db: "ok"`.

## 4. Prepare the Supabase database (`pnpm pilot:prepare`)

Run this **once** from your laptop with `DATABASE_URL` pointing **only for this single command** at the Supabase database (never leave `SEED_DEMO=true` set):

```sh
# 1. Inspect host and row counts first (dry check without --confirm):
DATABASE_URL="postgres://..." pnpm pilot:prepare

# 2. Type --confirm and the exact host printed above:
DATABASE_URL="postgres://..." pnpm pilot:prepare --confirm --host <printed-db-host>
```

Make sure at least one real founder staff account already exists (or create one via `DATABASE_URL="postgres://..." pnpm ops:first-staff`) before deleting the seeded `admin@demo.gaps` account.

`pnpm pilot:prepare` removes **only** `DEMO7A`, the demo teacher (`teacher@demo.gaps`), the demo staff seed (`admin@demo.gaps`), the seeded demo students (`stu_01J0...01`–`08`) and their attempts/sessions, and demo invites. It never touches courses, chapters, concepts, catalog topics, content reviews, real founder staff accounts, or any pilot learners.

## 5. Phone smoke check on the live site

Open the live `APP_BASE_URL` on a phone and walk through:

1. Open `/privacy` and `/terms` and verify the links and contact email.
2. Open `/signup` with a test invite code, sign up as a 14-year-old, confirm the parent acknowledgment checkbox is required, complete `/welcome`, and finish 1 lesson.
3. Submit a 1–5 feedback rating on `/profile` or session end and confirm it appears in `/console/feedback`.
4. Confirm the PWA install card appears after the finished session (or via `/profile`) and offline fallback renders when offline.

## 6. Create the first invite batch and download CSV

1. Sign in as staff and open `/console/invites`.
2. Create the first pilot invite batch (for example 50–100 single-use codes with 30-day expiry).
3. Download the CSV of invite codes to distribute to learners.
4. Monitor sign-ups, weekly actives, and `method-1.0` indicators in `/console/pilot`.

## 7. Rollback

If an issue is discovered after deploy:

1. Find the previous known-good commit on `hostinger-deploy` (`git log origin/hostinger-deploy --oneline -5`).
2. Reset or deploy that previous `hostinger-deploy` commit in Hostinger hPanel (without modifying `main`/`gem/work` code history), or revert the offending commit on `demo` and re-run `Hostinger bundle`.
3. Verify `/api/v1/health` returns `200` with `db: "ok"`.
