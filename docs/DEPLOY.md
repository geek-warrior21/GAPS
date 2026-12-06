# Deploying Gaps (pilot, ₹0)

Session 10. The pilot runs on what is already paid for or free:

- **App:** Hostinger Business, Node.js web app (Node 22). Hostinger puts the process to sleep when
  it is idle; the first request wakes it.
- **Database:** a managed PostgreSQL 16 or 17. Either Supabase free or Azure Database for
  PostgreSQL Flexible Server B1MS (free for 12 months).
- **Backups:** encrypted dumps made on the founder's Mac.
- **Monitoring:** Healthchecks.io free.

Agents never push, merge or deploy. Every step below is for the founder (or whoever deploys), done
by hand. `APP_DOMAIN` stands for the real domain throughout. Menu names in hPanel, Supabase and
Azure change from time to time: follow the intent of the step if a label differs.

Settings live in two places, and never in git:

| Where                                    | What                                                    | Template                      |
| ---------------------------------------- | ------------------------------------------------------- | ----------------------------- |
| hPanel → the Node.js app → Environment   | everything the server reads                             | `.env.production.example`     |
| `~/.gaps/ops.env` on the Mac (chmod 600) | what the ops scripts read (database, backups, TOTP key) | `scripts/ops/ops.env.example` |

Every `pnpm ops:*` script reads `~/.gaps/ops.env` (or `--env-file <path>`), says which database it is
about to touch, and never prints a secret.

---

## Step 0. Domain

1. Choose the address learners will type, e.g. `learn.<your-domain>.in`. A subdomain of a domain
   already on Hostinger is simplest.
2. In hPanel, point it at the Node.js app (step 5 creates the app; hPanel offers the domain there).
3. Turn on the free SSL certificate for it and **force HTTPS**. The server refuses to start with
   an `APP_BASE_URL` that is not `https://` (except on loopback).
4. Write the final address down: it becomes `APP_BASE_URL=https://APP_DOMAIN` and the Google
   redirect URI (step 6).

The site is invite-only and tells search engines not to index it (`noindex`, `robots.txt`
disallows all).

## Step 1. Database host: Supabase or Azure

Pick one. Both work with the same code; `pnpm ops:db-check` proves a host before anything else.

|                   | **Supabase free**                                    | **Azure B1MS (free 12 months)**                      |
| ----------------- | ---------------------------------------------------- | ---------------------------------------------------- |
| Region            | Mumbai (`ap-south-1`)                                | Central India                                        |
| Size limit        | 500 MB → `DB_SIZE_LIMIT_MB=500`                      | 32 GB → `DB_SIZE_LIMIT_MB=32768`                     |
| Cost after        | ₹0 while within free limits                          | billed after 12 months (set a reminder; see step 10) |
| Connection        | session pooler, port 5432 (the direct host is IPv6)  | direct, port 5432                                    |
| `DB_TIMEOUTS_VIA` | `role`                                               | `startup`                                            |
| Pauses            | after ~7 days with no queries (the tick prevents it) | no                                                   |
| Their backups     | none you can download on free (ours cover it)        | 7 days point-in-time (ours still run)                |

The estimate for the pilot is about 10 MB empty, plus roughly 1.5 KB per answered item and 0.5 KB
per model call. Retention prunes old jobs, sign-in sessions, model-call logs and step timings
nightly. A pilot of a few hundred learners stays well under 500 MB for months. The console
(`/console/intel`, "Database size") turns amber at 70% and red at 85%.

**Supabase:**

1. New project, region Mumbai, a strong database password (store it in the password manager).
2. Project settings → Database → Connection string → **Session pooler**. Copy the URI. The user
   looks like `postgres.<project-ref>`. That is `DATABASE_URL`.
3. Leave the Data API on or off; Gaps does not use it. Migration `0026` revokes every grant the
   `anon` and `authenticated` roles have, so the public API key can read nothing.

**Azure:**

1. Create an Azure free account. Database for PostgreSQL → **Flexible server** → Burstable
   **B1MS**, 32 GB, PostgreSQL 17, region Central India, high availability off.
2. Authentication: PostgreSQL only; an admin user and a strong password.
3. Networking: public access. Add the Hostinger server's outgoing IP (hPanel shows it; ask Hostinger
   support if not) and your Mac's IP as firewall rules. Do not allow all of Azure.
4. Server parameters → `azure.extensions`: allow `PG_TRGM`.
5. `DATABASE_URL=postgres://<admin>:<password>@<server>.postgres.database.azure.com:5432/postgres`

**Then, on the Mac:**

```bash
mkdir -p ~/.gaps && cp scripts/ops/ops.env.example ~/.gaps/ops.env && chmod 600 ~/.gaps/ops.env
# fill DATABASE_URL, DB_SSL=require, DB_TIMEOUTS_VIA (table above); TOTP_SECRET_KEY comes in step 9
pnpm ops:db-check
```

`ops:db-check` checks TLS, that lock and statement timeouts are set and actually fire, the
learner-lock behaviour, `pg_trgm`, the migration count, Data API grants and size. If it cannot
connect through Supabase's pooler with `startup`, it says to use `DB_TIMEOUTS_VIA=role`.

## Step 2. Backups

The host's own backups are not enough on Supabase free, and are not ours to restore anywhere else.
Gaps makes its own: `pg_dump` with the matching client version (through Docker), encrypted on the
Mac with a public key, so a stolen dump is unreadable without the private key.

1. Install Docker Desktop on the Mac (the backup runs `pg_dump` in a container that matches the
   server's PostgreSQL version).
2. Keys:

   ```bash
   pnpm ops:backup:keygen --dir ~/.gaps
   ```

   This writes `backup-public.pem` (stays on the Mac) and `backup-private.pem`. Move the **private**
   key off the Mac: into the password manager and onto a USB stick kept somewhere else. Delete it
   from the Mac. Only a restore needs it. Lose it and every backup is unreadable.

3. In `~/.gaps/ops.env`, set `BACKUP_PUBLIC_KEY`, `BACKUP_DIR` (e.g. `~/GapsBackups`) and a second
   copy:
   - `BACKUP_SFTP_TARGET`: Hostinger's SFTP (hPanel → Advanced → SSH access, key login), outside
     `public_html`; or
   - `BACKUP_SECOND_DIR`: another disk or a synced folder.
4. Run one by hand: `pnpm ops:backup`. It prints the file name
   (`gaps-YYYYMMDD-HHMMSS-pgN.dump.enc`), its size and where the second copy went, and keeps
   `BACKUP_KEEP_DAYS` (14) days.
5. Schedule it: `pnpm ops:backup:schedule --dry-run` shows the launchd job; without `--dry-run` it
   installs it (daily by default). It runs only while the Mac is awake; a missed day runs at the
   next wake. Healthchecks (step 3) tells you when backups stop.
6. Prove a restore works (before launch, then monthly; step 8):

   ```bash
   BACKUP_PRIVATE_KEY=/Volumes/<usb>/backup-private.pem pnpm ops:restore-check
   ```

   It restores the newest backup into a throwaway local PostgreSQL of the same version and checks
   the migration count, the row counts and a replay audit of learners' beliefs. It prints `PASS`.

## Step 3. Healthchecks

On healthchecks.io (free), create two checks and copy their ping URLs:

| Check       | Period    | Grace    | Setting                                       |
| ----------- | --------- | -------- | --------------------------------------------- |
| Gaps tick   | 5 minutes | 15 min   | `HEALTHCHECK_TICK_URL` in hPanel              |
| Gaps backup | 1 day     | 12 hours | `HEALTHCHECK_BACKUP_URL` in `~/.gaps/ops.env` |

The tick check also tells you the site is down: a tick that cannot reach the app or the database
never pings. Add your email (and the phone app if wanted) as the alert channel.

## Step 4. Build

Hostinger never builds the monorepo. GitHub Actions (`.github/workflows/hostinger-bundle.yml`) does,
on every push to `main` or by hand (Actions → Hostinger bundle → Run workflow):

1. Install, secret scan, typecheck, lint.
2. `pnpm --filter @gaps/web build` (Next standalone) on Linux x64 with Node 22, like Hostinger.
3. `pnpm ops:bundle --out hostinger-bundle`: `server.js`, the app and only the packages it needs
   (about 58 MB). Then a secret scan of the bundle.
4. Commits it to the orphan branch **`hostinger-deploy`**. Each commit is one bundle;
   `BUNDLE.json` names the source commit. Rolling back is redeploying an earlier commit of that
   branch.

Do not deploy a bundle built on the Mac: it carries macOS copies of native modules (the image
library), which do not run on Hostinger's Linux.

## Step 5. hPanel: the Node.js app

1. hPanel → Websites → add a **Node.js** web app for `APP_DOMAIN`.
2. Source: **GitHub**, the Gaps repository, branch **`hostinger-deploy`**. Framework: **Other**.
   Node **22**. Entry file **`server.js`**. No build command; no install command is needed (the
   bundle has its `node_modules`).
3. Environment variables: copy `.env.production.example` in, then fill it:
   - `APP_BASE_URL=https://APP_DOMAIN`.
   - `DATABASE_URL`, `DB_SSL=require`, `DB_TIMEOUTS_VIA` and `DB_SIZE_LIMIT_MB` from step 1.
   - The three secrets from step 9 (`SESSION_SECRET`, `TOTP_SECRET_KEY`, `OPS_TICK_TOKEN`).
   - `HEALTHCHECK_TICK_URL` from step 3.
   - `GOOGLE_*` from step 6, or empty.
   - Leave AI settings as they are (`LLM_PROVIDER=disabled`).
4. Deploy. On start the server checks its settings: a missing, short or placeholder secret, a
   non-https `APP_BASE_URL` or a bad `DATABASE_URL` stops it at once. The log shows
   `Gaps will not start: <SETTING> missing` naming the setting, never its value.
5. Open `https://APP_DOMAIN/api/v1/health`. Expect `{"status":"ok","db":"ok","llm":"disabled",...}`.
   The database is still empty at this point: do step 7 next.

## Step 6. Google sign-in (optional)

Without it, learners sign up with email and password. To add it:

1. Google Cloud Console → a project → OAuth consent screen: External, app name Gaps, support email,
   the domain `APP_DOMAIN`. Scopes: `openid`, `email`, `profile` only. Publish it ("In production";
   these scopes need no Google review).
2. Credentials → OAuth client ID → **Web application**.
   - Authorized JavaScript origin: `https://APP_DOMAIN`
   - Authorized redirect URI: `https://APP_DOMAIN/api/v1/auth/google/callback`
3. Put the client ID and secret in hPanel (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) and redeploy.
   Google sign-up obeys the invite rule too: a new Google account needs an invite code first.

## Step 7. First run: migrate, first staff, invites, cron, smoke

On the Mac, with `~/.gaps/ops.env` pointing at production:

1. **Migrate** (also on every later release whose notes say it has migrations):

   ```bash
   pnpm ops:migrate
   ```

   It takes a backup first when the database has tables, applies migrations, applies the host's
   settings, and syncs the curated lessons (upserts only, nothing deleted). It prints e.g.
   `curated content synced (2 courses, 16 concepts, 42 templates)`. The demo seed never runs in
   production.

2. **First staff account:**

   ```bash
   pnpm ops:first-staff --email <you@…> --name "<Your name>"
   ```

   It asks for the password with a hidden prompt (at least 12 characters), so it never lands in
   shell history. Then sign in at
   `https://APP_DOMAIN/staff-login`. The first sign-in shows a key and a QR link: add it to an
   authenticator app and enter the 6-digit code. From then on every staff sign-in needs a code.

   **Create two staff admins, one for each founder**, each with their own phone, so one lost phone
   never locks Gaps out: run `ops:first-staff` again for the second founder.

   **Lost phone:** the other staff admin opens `/console/staff` and chooses "Reset authenticator".
   The person is signed out, and their next sign-in with their password shows a new key to add
   (nobody can reset their own). When no staff admin can sign in, run it from the Mac:

   ```bash
   pnpm ops:staff-reset-totp --email <their address>
   ```

   Every reset is in the audit log. Neither path ever shows a secret.

   **Someone leaves:** in `/console/staff`, "Disable account" signs them out at once and blocks
   sign-in; their account and history stay, and "Re-enable account" undoes it. Nobody can disable
   themselves or the last active staff admin. Every change is in the audit log.

3. **Invites:** `/console/invites` → new invite: a label (e.g. "Pilot wave 1"), how many uses, and
   how many days it is valid. The code is shown **once**: copy it, or the link
   `https://APP_DOMAIN/signup?invite=<code>`. Revoke an invite there at any time; accounts already
   made stay. A class code with joining on also lets its learners sign up.
4. **Review the content:** `/console/review` lists every curated lesson, question template and
   question by course and concept. Each entry shows what a learner sees, the correct answer and
   what the answer checker says about it (templates show 5 samples). **Approve** it, or choose
   **Needs changes** with a note. Production serves only approved content, so until this is done
   learners see "Practice for this topic is not available yet". An approval is stored in the
   database against a hash of the content: `ops:migrate` re-syncing content keeps it, and content
   that changes in a release goes back to draft for another look. `ops:smoke` prints how many
   concepts have practice.

   **Where reviews live:** the `content_reviews` row (reviewer, time, content hash) is the review
   record; nothing is written back to the content files. Database backups carry it,
   `ops:restore-check` confirms the rows came back (at least as many as `ops:backup` logged), and a
   move to another database host (step 10) keeps it.

5. **Cron (the tick):** hPanel → Advanced → **Cron jobs**, every 5 minutes:

   ```bash
   curl -fsS -m 60 -X POST -H "Authorization: Bearer <OPS_TICK_TOKEN>" https://APP_DOMAIN/api/ops/tick > /dev/null
   ```

   The tick runs background jobs, ends idle sessions, carries out due account erasures, applies
   retention and warns about database size. It answers 401 without the right token, and the token
   only works in the header (never in the URL, so it stays out of access logs). The cron line holds
   the token: only hPanel users can read it.

6. **Smoke check:**

   ```bash
   pnpm ops:smoke https://APP_DOMAIN
   ```

   It checks https, `health` (`db=ok`), that `/login` renders, `noindex` and `robots.txt`, and that the
   tick refuses a call without the token. All lines must say `PASS`. A `NOTE` line says how many
   curated concepts have practice learners can be served (0 until content is approved).

7. Make one invite for yourself and sign up as a learner. Finish one lesson. Check
   `/console/intel`: the "Database size" and "Step speed" tiles fill in, and "last tick" is recent.

## Step 8. Everyday operations

| When              | What                                                                                                                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Each release      | Merge to `main`. Actions builds `hostinger-deploy`. Redeploy in hPanel. If the release has migrations, run `pnpm ops:migrate` **before** redeploying. Then `pnpm ops:smoke https://APP_DOMAIN`. |
| Daily (automatic) | Backup on the Mac; tick every 5 minutes; Healthchecks emails if either stops.                                                                                                                   |
| Weekly            | `/console/intel`: database size (amber 70%, red 85%), step speed (p95 budget 800 ms), last tick, AI spend (zero while AI is off).                                                               |
| Monthly           | `pnpm ops:restore-check` with the private key from the USB stick. Expect `PASS`.                                                                                                                |
| A learner asks    | Account deletion is in the learner's profile (cool-down, then the tick erases it).                                                                                                              |
| Database red      | Lower `LLM_CALLS_RETENTION_DAYS` / `JOBS_RETENTION_DAYS`, or plan step 10.                                                                                                                      |
| Rolling back      | hPanel → redeploy an earlier commit of `hostinger-deploy`. A rollback across a migration also needs the database restored from the backup `ops:migrate` made.                                   |
| Something broken  | hPanel → the app's logs (JSON lines; `event` names what happened; no secrets or learner text). `pnpm ops:db-check` for the database.                                                            |

## Step 9. Key day

One sitting, before launch, on the Mac, with the password manager open. Generate every secret
fresh; never reuse one from development, from another setting, or from an example file.

| Secret                          | Make it                   | Goes to                        | Keep a copy offline?            | If it leaks / is lost                                                                                                                                       |
| ------------------------------- | ------------------------- | ------------------------------ | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SESSION_SECRET`                | `openssl rand -base64 48` | hPanel                         | no                              | Replace and redeploy. Only Google sign-ins in progress fail.                                                                                                |
| `OPS_TICK_TOKEN`                | `openssl rand -hex 32`    | hPanel and the cron line       | no                              | Replace in both.                                                                                                                                            |
| `TOTP_SECRET_KEY`               | `openssl rand -base64 32` | hPanel and `~/.gaps/ops.env`   | **yes, with the other secrets** | Lost or leaked: make a new key, set it in both places, redeploy, then `pnpm ops:staff-reset-totp --all`; every staff admin re-enrols at their next sign-in. |
| Database password               | the host's console        | `DATABASE_URL` (both places)   | yes                             | Reset on the host; update both places.                                                                                                                      |
| Backup private key              | `pnpm ops:backup:keygen`  | USB stick + password manager   | **yes, only offline**           | Lost: backups unreadable; make a new pair. Leaked: new pair, delete old backups.                                                                            |
| Google client secret            | Google Cloud Console      | hPanel                         | no                              | Reset in Google; update hPanel.                                                                                                                             |
| Staff passwords + authenticator | each staff member         | their password manager / phone | —                               | Lost phone: the other founder resets it in `/console/staff`, or `pnpm ops:staff-reset-totp --email` from the Mac.                                           |

Rules: paste secrets only into hPanel and `~/.gaps/ops.env`; never into chat, email, a ticket or
git. `pnpm check:secrets` runs in CI on the repository and on every bundle.

## Step 10. Moving host

Moving the database (Supabase ↔ Azure, or off Azure before its free year ends):

1. Create the new database (step 1). `pnpm ops:db-check` against it, using a second env file:
   `--env-file ~/.gaps/ops.new.env`.
2. Announce a short pause. In hPanel, stop the app (or remove the cron line) so nothing writes.
3. `pnpm ops:backup` against the old database. Restore it into the new one, by section:
   - decrypt the dump with the private key;
   - restore pre-data, then `CREATE EXTENSION IF NOT EXISTS pg_trgm`;
   - restore data, then post-data.
     `scripts/ops/restore-check.ts` shows the exact `pg_restore` commands it uses.
4. `pnpm ops:migrate --env-file ~/.gaps/ops.new.env`. This applies the new host's settings, such
   as the Supabase role revokes or the role timeouts. Then `pnpm ops:db-check` once more.
5. Change `DATABASE_URL`, `DB_TIMEOUTS_VIA` and `DB_SIZE_LIMIT_MB` in hPanel. Start the app and
   restore the cron. Run `pnpm ops:smoke`. Point `~/.gaps/ops.env` at the new database.
6. Keep the old database read-only for a week, then delete it.

Moving the app off Hostinger: the bundle is a plain Node 22 server (`node server.js`, `PORT` from
the environment). Any host that runs Node 22 with the same environment variables can run it.
Point the domain at it and keep a cron that posts to `/api/ops/tick` every 5 minutes.

---

## What the founder must provide

Create or decide (nothing here can be done by an agent):

1. **Domain:** the exact address (`APP_DOMAIN`), on Hostinger DNS, with SSL forced.
2. **Database host:** Supabase free or Azure B1MS. The account, a project in Mumbai/Central India,
   and its connection string.
3. **Hostinger:** the Node.js app on the Business plan, connected to the GitHub repository's
   `hostinger-deploy` branch. For Azure, also the server's outgoing IP.
4. **GitHub:** allow Actions to write to the repository (Settings → Actions → Workflow permissions:
   read and write), so the bundle branch can be published. Then push `main`.
5. **Key day (step 9):** the three secrets, the backup key pair, offline copies (password manager +
   USB stick).
6. **Mac:** Docker Desktop, `~/.gaps/ops.env`, the launchd backup job, and a second backup place
   (Hostinger SFTP or another disk).
7. **Healthchecks.io:** an account and two checks, with alerts to your email.
8. **Google sign-in (optional):** the OAuth client (step 6).
9. **Decisions:** see "Decisions made" below; nothing else is open for the first launch.
10. **Content review:** the curated lessons and questions are AI-drafted and start as drafts.
    Production serves only reviewed content (non-negotiable 10). The founders review them in
    `/console/review` (step 7) before learners arrive. **Until then there is nothing to practise.**

## Decisions made

| Decision             | Choice                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First staff          | Both founders, each a staff admin with their own authenticator (step 7.2).                                                                                       |
| First invites        | Adults (18+) the founders know personally. One invite per wave in `/console/invites`, with a label, a use count to match and a short expiry.                     |
| `LEARNER_AGE_POLICY` | `open` (decision A1). Invite-only sign-up (`SIGNUP_MODE=invite`) decides who gets in, so the first wave is adults by invitation rather than by an age rule.      |
| Database host        | The founder's choice: Supabase free or Azure B1MS. This guide covers both (step 1); moving later is step 10. On Azure, set a reminder before the free year ends. |
| Content review (B6)  | The founders review the curated content in `/console/review` before the first invites go out (step 7.4).                                                         |
