# hachana-debator

A live operations website for a bracket-style debate tournament. It has three views:

| Page | Who uses it | What it does |
|---|---|---|
| `/admin` | The person running the event (password protected) | **Run event** (default): a guided flow per debate: Choose → Prepare (topic, sides, coin flip) → Live (timer, stages) → Scoring (judge progress, pick or override the winner) → Result (reveal on screen, bracket animation, next debate). The projector follows the flow automatically and has a manual override with a live preview. An **Undo** button reverts recent actions. **Settings**: event & branding, teams, seeding & bracket, topics, stages & timer, scoring parameters & winner rule, judges, data (export / import / reset). |
| `/judge/<secret>` | Judges, on their phones | Type a name once, then automatically see the current debate. Score one team at a time with big number buttons, review a summary, and send. Scores can be updated until the admin closes scoring. A slim bar shows the stage and time left, and the screen stays awake. |
| `/screen` | Audience projector (16:9) | Scenes: holding/logo, bracket (with draw & advance animations), live debate (stage name, speaking team, clock, stage progress, buzzer), and the winner announcement. |

The UI is Hebrew (RTL). All text is in `src/lib/strings.ts`, so another language can be added later.

## Judge link security

Each event has its own random judge URL (`/judge/<12-char secret>`). It's shown, with a QR code, only on the admin page.
- **Settings → Judges → New judge link** invalidates the old link immediately.
- **Settings → Data → New event** also creates a fresh link (and clears judges and results).

## Running locally (also the offline backup on event day)

```bash
npm install
ADMIN_PASSWORD=your-password npm run local
```

This builds and serves on port 3000, on all network interfaces. Phones on the same Wi-Fi can open `http://<laptop-ip>:3000/judge/...`; the admin page shows the exact judge link and QR code.
Without Redis configured, data is saved to `.data/event.json`, so a restart doesn't lose anything.

For development: `npm run dev`. Tests: `npm test`.

## Deploying to Vercel

1. Import this repository in Vercel (framework: Next.js, no extra settings).
2. In the Vercel project: **Storage → Create / Connect → Upstash (Redis)** on the free plan. This sets `KV_REST_API_URL` / `KV_REST_API_TOKEN` automatically.
3. In **Settings → Environment Variables** add `ADMIN_PASSWORD`.
4. Redeploy. Open `/admin`, log in, and set everything up.

> Vercel functions keep no memory between requests, so **Redis is required on Vercel**. The admin page shows a warning if it's missing.

### How "real time" works

There are no WebSockets, so it runs fine on Vercel's serverless functions:
- Each screen polls about once a second (judges every 1.5s). A poll costs a single Redis read when nothing changed.
- The timer is computed on each device from a shared server timestamp, so it counts smoothly and stays in sync without constant traffic.

Rough usage: a 5-hour event with one projector, one admin and about 5 judges uses around 150k Redis commands. That's within Upstash's free tier (500k per month).

## Flow on event day

1. **Settings**: teams, seeding (manual or 🎲 random draw, optionally animated on the projector), topics (per debate or a pool), stages, scoring parameters.
2. Show the judges the QR code from the control panel. They type their names.
3. Pick the debate (or press "next in line"). Draw a topic and flip a coin for sides if you like.
4. **Start debate**: the projector switches to the live debate and judge scoring opens. Run the timer stage by stage.
5. **End debate** → watch the scores arrive live → **close scoring** → confirm the winner. You can override the computed winner; ties are flagged.
6. **Reveal winner**: animation on the projector. Then **advance in bracket**: the winner animates into the next round.
7. After the event: **Settings → Data → export scores (CSV/Excel)** and **export event (JSON)**. Import the JSON later with "settings only" to reuse the setup as a template.

## Configuration reference

| Env var | Purpose |
|---|---|
| `ADMIN_PASSWORD` | Admin password (defaults to `admin`; the admin page warns until you set it) |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`) | Upstash Redis |
| `DEBATE_PREFIX` | Optional Redis key prefix (to run several events on one database) |
| `DATA_DIR` | Optional folder for the local file store (default `.data`) |

## Code map

- `src/lib/bracket.ts` – bracket engine (any team count with byes, third-place match, rollback)
- `src/lib/actions.ts` – every admin action as a pure state transition
- `src/lib/scoring.ts`, `src/lib/timer.ts` – winner rules and timer math
- `src/lib/store.ts` – Redis and local-file storage
- `src/app/api/*` – `state` (public), `judge/[token]`, `admin` (+ login, export, import)
- `src/components/{admin,judge,screen}` – the three views
