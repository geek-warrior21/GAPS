# Gaps 15 Dec 2026 School Demo Script

## Tomorrow morning (laptop)

- **Start (localhost):** `cd ~/Desktop/GAPS-Gem-wt && NODE_ENV=production HOSTNAME=127.0.0.1 PORT=3000 APP_BASE_URL=http://127.0.0.1:3000 DB_SSL=disable LLM_PROVIDER=disabled SIGNUP_MODE=invite CONTENT_SERVE_DRAFTS=false SEED_DEMO=true SESSION_SECRET="$(openssl rand -base64 48)" TOTP_SECRET_KEY="$(openssl rand -base64 32)" OPS_TICK_TOKEN="$(openssl rand -hex 32)" GOOGLE_CLIENT_ID="" GOOGLE_CLIENT_SECRET="" pnpm exec node apps/web/.next/standalone/apps/web/server.js` _(for phone over Wi-Fi, see Section 5 LAN fallback)_
- **Demo accounts:** see `SEED_DEMO=true pnpm demo:reset` output (class code `DEMO7A`, teacher `teacher@demo.gaps`)
- **Reset between runs:** `cd ~/Desktop/GAPS-Gem-wt && SEED_DEMO=true pnpm demo:reset`

This demo runs with **`LLM_PROVIDER=disabled`** (rules mode only — zero model calls) on Hostinger Business + Supabase free (Mumbai), with `SIGNUP_MODE=invite` and demo accounts only (`DEMO7A`). Wipe or rotate the demo instance after the demo.

---

## 1. Push & build the Hostinger bundle (founder steps)

From `/Users/gyan/Desktop/GAPS-Gem-wt` (after Part 1 review approvals are committed and branch `demo` is updated):

```bash
git push -u origin demo
```

Then in GitHub:

1. Open **Actions → Hostinger bundle → Run workflow**.
2. Choose **Branch: `demo`** and click **Run workflow**.
3. Wait for it to publish the Linux x64 standalone bundle to the orphan branch **`hostinger-deploy`** (takes ~2–3 minutes; never deploy a macOS-built bundle).

---

## 2. Hostinger hPanel settings (Business plan, Node.js web app)

Hostinger does not build the pnpm monorepo directly; it runs the CI-built standalone bundle from `hostinger-deploy`.

| Setting                    | Value                                                |
| -------------------------- | ---------------------------------------------------- |
| Source                     | GitHub → Gaps repository                             |
| Branch                     | `hostinger-deploy`                                   |
| Framework                  | **Other**                                            |
| Root directory             | `/` (default repo root of `hostinger-deploy`)        |
| Node version               | **22** (22.x)                                        |
| Install command            | _(leave empty — bundle includes `node_modules`)_     |
| Build command              | _(leave empty — pre-built in GitHub Actions)_        |
| Entry file / Start command | `server.js` (single process; no cluster mode or PM2) |
| SSL                        | Free SSL enabled + **Force HTTPS**                   |

### Environment variables to set in hPanel (from `.env.demo.example`)

Set these by name in **hPanel → Node.js → Environment variables**:

- `NODE_ENV=production`
- `APP_BASE_URL=https://<your-demo-domain>` _(replace placeholder with your real Hostinger HTTPS domain)_
- `DATABASE_URL` _(Supabase → Project Settings → Database → **Session pooler**, port `5432`, user `postgres.<project-ref>`, with `sslmode=require`)_
- `DB_SSL=require`
- `DB_POOL_MAX=10`
- `DB_CONNECT_TIMEOUT_SECONDS=10`
- `DB_TIMEOUTS_VIA=role`
- `DB_LOCK_TIMEOUT_MS=5000`
- `DB_STATEMENT_TIMEOUT_MS=30000`
- `DB_POOL_ACQUIRE_TIMEOUT_MS=5000`
- `DB_SIZE_LIMIT_MB=500`
- `SESSION_SECRET` _(generate: `openssl rand -base64 48`)_
- `TOTP_SECRET_KEY` _(generate: `openssl rand -base64 32`)_
- `TOTP_SECRET_KEY_VERSION=k1`
- `OPS_TICK_TOKEN` _(generate: `openssl rand -hex 32`)_
- `SIGNUP_MODE=invite`
- `LEARNER_AGE_POLICY=open`
- `CONTENT_SERVE_DRAFTS=false`
- `SEED_DEMO=true` _(demo instance only; never set on a real pilot)_
- `GOOGLE_CLIENT_ID=` _(leave blank — Google sign-in button hides cleanly)_
- `GOOGLE_CLIENT_SECRET=` _(leave blank)_
- `SESSION_IDLE_TIMEOUT_MINUTES=120`
- `WORKER_MODE=inprocess`
- `WORKER_INTERVAL_SECONDS=60`
- `INTEL_WORKER_CONCURRENCY=2`
- `LLM_PROVIDER=disabled`
- `AI_ZDR_CONFIRMED=false`
- `INTEL_MODE_DEV=off`
- `INDIVIDUAL_LEARNER_AI=false`

Optional 5-minute cron in **hPanel → Advanced → Cron jobs** (keeps Supabase awake and settles idle sessions):

```bash
curl -fsS -X POST -H "Authorization: Bearer <OPS_TICK_TOKEN>" https://<your-demo-domain>/api/ops/tick >/dev/null
```

After deploying, verify `https://<your-demo-domain>/api/v1/health` returns `{"status":"ok","db":"ok","llm":"disabled",...}`.

---

## 3. Resetting the demo between rehearsals

Keep your Supabase demo settings in `/Users/gyan/Desktop/GAPS-Gem-wt/.env.demo.local` (gitignored). Before each rehearsal or live demo:

```bash
pnpm db:migrate
SEED_DEMO=true pnpm demo:reset
```

`pnpm demo:reset` is idempotent: it removes any previous rehearsal's `DEMO7A` class assignments, re-seeds the demo school and `DEMO7A` only (Ravi, Meera, Asha, Kabir), syncs the premade library topics, and refreshes `docs/DEMO_ACCOUNTS.local.md` (gitignored). It refuses to run unless `SEED_DEMO=true`.

---

## 4. 10-minute teacher demo click path

Accounts are in `docs/DEMO_ACCOUNTS.local.md` (class join code: `DEMO7A`).

### Minute 0–2: Teacher dashboard (school stays visible; learner privacy holds)

1. Open `/staff-login` and sign in as **`teacher@demo.gaps`** (`TeacherDemo2026!`).
2. Open class **7A (`DEMO7A`)**.
   - **Say:** _"Every teacher sees their class's school-subject progress in one place — here you can see Ravi working through Class 7 Heat and Meera finished with Physical and Chemical Changes."_
3. Click **Meera** to open her student page.
   - **Say:** _"Meera has also been exploring Our Solar System on her own after school. Notice it is nowhere on the teacher dashboard or her teacher profile — school work stays visible and anchored, while a child's own beyond-school exploration stays private."_

### Minute 2–3: Teacher assigns a Class 7 Science world

4. Go back to class **7A (`DEMO7A`)**.
5. Under **Assigned worlds**, select **Motion and Time (Class 7)** and click **Assign a world**.
   - **Say:** _"When a teacher starts a new chapter in class, one click assigns that world to every student in 7A."_

### Minute 3–7: Student experience — Ravi (rules mode, hints, misconceptions, zero AI)

6. Open a fresh tab (or sign out) → `/login` → **Class code** tab:
   - Class code: **`DEMO7A`**, username: **`ravi`**, PIN: **`222222`**.
   - _(Point out the simple PIN sign-in for school classrooms — no email or Google account required.)_
7. On **Home**, point out **Ravi's Worlds** (`Fractions`, `Heat`, and the newly assigned `Motion and Time`) and his **Daily Quest**.
   - **Say:** _"Ravi lands straight into his Worlds and today's Daily Quest — no clutter, no rankings, no streak punishment."_
8. Open **Heat** → click **Continue** (or **Start**).
   - Step through the explanation/worked example to a question.
   - Click **Hint** to show the 3-rung hint ladder.
   - Pick a distractor to show gentle `"Not yet"` misconception feedback (never `"Wrong"` or `"Failed"`).
   - Answer correctly and advance to show progress moving.
   - **Say:** _"Notice AI is completely turned off on this server. Every explanation, 3-step hint ladder, misconception check, and grading rule runs deterministically — fast, safe, and free to run."_

### Minute 7–9: Cold-start student — Asha (beyond-school learning)

9. Sign out → `/login` → **Class code** `DEMO7A`, username **`asha`**, PIN **`111111`**.
10. Open **Explore / Add a world** (`/worlds/new`) → under **Suggested for Class 7**, pick **Our Solar System** and start a lesson to reach the first question.
    - **Say:** _"A brand-new student can explore beyond-school topics from a reviewed library too — it counts on her own map without cluttering or leaking into the teacher's school syllabus view."_

### Minute 9–10: Back to the teacher dashboard

11. Sign back in as **`teacher@demo.gaps`** and open **Ravi** under class **7A**.
    - **Say:** _"Ravi's session and updated progress appear immediately for the teacher."_

---

## 5. Laptop fallback (if Hostinger has an issue on demo morning)

Run the exact same production build on your Mac against the **same Supabase database**, and open it from your phone on the same Wi-Fi:

1. Find your Mac's local Wi-Fi IP:

   ```bash
   ipconfig getifaddr en0
   ```

   _(Suppose it prints `192.168.1.42`.)_

2. In `/Users/gyan/Desktop/GAPS-Gem-wt`, load `.env.demo.local` and start the production standalone server bound to `0.0.0.0:3000`:

   ```bash
   # Laptop over Wi-Fi only — never set LAN_DEMO_HTTP or COOKIE_INSECURE on Hostinger or any HTTPS host.
   set -a && source .env.demo.local && set +a
   NODE_ENV=production \
   HOSTNAME=0.0.0.0 \
   PORT=3000 \
   APP_BASE_URL=http://192.168.1.42:3000 \
   SEED_DEMO=true \
   LAN_DEMO_HTTP=true \
   COOKIE_INSECURE=true \
   LLM_PROVIDER=disabled \
   SIGNUP_MODE=invite \
   CONTENT_SERVE_DRAFTS=false \
   GOOGLE_CLIENT_ID="" \
   GOOGLE_CLIENT_SECRET="" \
   pnpm exec node apps/web/.next/standalone/apps/web/server.js
   ```

   _(Note: `APP_BASE_URL=http://192.168.1.42:3000` with `SEED_DEMO=true`, `LAN_DEMO_HTTP=true`, and `COOKIE_INSECURE=true` is strictly for **laptop over Wi-Fi only** — startup refuses `COOKIE_INSECURE=true` on any `https://` URL, on Hostinger, or without `LAN_DEMO_HTTP=true`. On the phone, connect to the same Wi-Fi and open `http://192.168.1.42:3000/login` and `http://192.168.1.42:3000/staff-login`. If macOS Firewall prompts, allow Node to accept incoming connections.)_

---

## 6. After the demo

### Taking the demo instance down

1. Stop or delete the demo Node.js app in Hostinger hPanel (and remove its 5-minute cron job if set).
2. Rotate the Supabase demo database password and delete or pause the throwaway demo project, then delete local `.env.demo.local`.
3. Once all fixes are on `gem/work` / `main`, the remote `demo` and `hostinger-deploy` branches can be deleted or left for the next bundle build.

### Standing the same kit up again for the pilot

1. Provision a **new** managed PostgreSQL database (Supabase Mumbai or Azure B1MS) with a fresh password.
2. Generate **fresh** secrets (`SESSION_SECRET`, `TOTP_SECRET_KEY`, `OPS_TICK_TOKEN`) — never reuse demo secrets.
3. Configure hPanel from `.env.production.example` with `NODE_ENV=production`, `SIGNUP_MODE=invite`, `CONTENT_SERVE_DRAFTS=false`, `SEED_DEMO=false` (default), `LLM_PROVIDER=disabled`, and no `COOKIE_INSECURE` or `LAN_DEMO_HTTP`.
4. Run `pnpm ops:migrate`, create founder staff accounts with `pnpm ops:first-staff`, approve reviewed content in `/console/review`, and verify with `pnpm ops:smoke`.
