# CLAUDE.md

Guidance for Claude (and humans) working on this repo. Read `README.md` first for what the app does and how it's deployed.

## What this is
A live operations site for a single-elimination debate tournament. It has three views:
- `/admin`: control panel and settings, behind a password.
- `/judge/<secret token>`: phone scoring for judges.
- `/screen`: the audience projector, 16:9.

Stack: Next.js 15 (App Router) + React 19 + TypeScript, deployed on Vercel. Storage is Upstash Redis, falling back to a local JSON file. There is no UI framework or CSS library; all styling is in `src/app/globals.css`.

## Commands
```bash
npm install
npm run dev          # dev server (file store in .data/, admin password "admin" unless ADMIN_PASSWORD set)
npm test             # vitest unit tests (tests/*.test.ts) – bracket, scoring, timer, actions
npm run typecheck    # tsc --noEmit
npm run build        # production build (also type-checks)
npm run local        # build + serve on 0.0.0.0:3000 (event-day offline backup)
```
Before committing, always run `npm run typecheck && npm test && npm run build`.

## Architecture (the important parts)
- **One state document.** `EventState` (`src/lib/types.ts`) holds settings, teams, seeding, topics, match metadata, results and live state. Judges and ballots are stored **separately** (a Redis hash per match), so judge writes never race with admin writes.
- **The bracket is derived, never stored.** `buildBracket(state)` in `src/lib/bracket.ts` computes every match from `seeding` and `results`. Match ids are `r{round}m{index}`, plus `third` for the third-place match.
  - Byes, empty matches and rollbacks (`dependents()`) all fall out of this derivation.
  - Never persist participants per match.
- **All admin mutations go through `applyAction()`** in `src/lib/actions.ts`, a pure reducer over a cloned state.
  - Side effects on the judge and ballot stores are returned as `effects` and executed by `src/app/api/admin/route.ts`.
  - To add an admin feature: add a variant to the `AdminAction` union, a `case` in `applyAction`, a test in `tests/logic.test.ts`, then call `act({...})` from the UI.
- **The server is authoritative for results.** For `confirmWinner`, the route recomputes totals from the stored ballots with `summarize()`. Don't trust client totals.
- **No WebSockets.** Vercel serverless can't hold them, and the user explicitly accepted "near real-time". Sync works by polling:
  - A global `rev` counter is incremented on every write.
  - Clients poll with `?rev=N` and get `{unchanged:true}`, which costs one Redis read, unless something changed.
  - Polling and clock sync live in `usePoll` / `serverNow` in `src/lib/client.ts`.
  - The admin polls the full snapshot every second. Judges send a full (non-rev) poll every 15s as a heartbeat, which updates `lastSeen` without bumping `rev`.
- **The timer is not ticked by the server.** `live.timer = {running, startedAt, remainingMs}`; each client computes remaining time from the server clock (`timerRemaining` in `src/lib/timer.ts`). The buzzer is client-side: `useBuzzer` detects the moment the timer crosses zero.
- **One-shot animations** (coin flip, topic draw, random draw) are signalled through `live.flash`, and the bracket advance through `live.bracketAnim`. Both carry timestamps, and clients play them only within a short window. Actions that change scene or phase clear `flash` so overlays don't linger.
- **Judge link secrecy.** `state.judgeToken` must never reach the public or judge payloads; `toPublic()` in `src/lib/snapshot.ts` strips it. Every judge API call validates the token. `regenerateJudgeToken` and `newEvent` rotate it.
- **Undo.** Every state-changing admin action pushes the *previous* `EventState` onto an undo history list (Redis list `:history` + `:historyLabels`, max 25; `history` array in the file store), labelled via `actionLabel()` in `src/lib/history.ts`.
  - `{type:'undo'}` is handled in `src/app/api/admin/route.ts`: it pops and restores. It never replays `flash` or `bracketAnim`, and it keeps the current logo.
  - `NO_HISTORY` (timer start/pause/±) is skipped. `CLEARS_HISTORY` (resetResults, newEvent) and import wipe the history.
  - Undo restores `EventState` only. Judges and ballots are separate, so destructive ballot/judge operations are confirmed in the UI instead.
- **Secret topics.** `MatchMeta.secret` / `revealed`.
  - `toPublic()` blanks hidden topics, and removes them from `topicPool`, so they never reach the projector or the judges' payloads.
  - `revealTopic` marks the topic revealed and fires a `reveal` flash, which plays the question-mark → topic animation on the projector.
  - Drawing a topic from the pool also counts as revealing it. `newEvent` re-hides secret topics.
- **Sides decided in advance.** `MatchMeta.forSlot` ('A' | 'B') says which bracket slot argues FOR before the teams are known; 'A' is the winner of `srcA`, or the loser for the third-place match.
  - `sidesOf()` priority: a `forTeamId` that matches a current participant (set by swap or coin flip) → `forSlot` → team A.
  - Settings → Topics labels unknown slots with `slotName()` ("מנצחת רבע גמר · דיון 1").
- **Time's-up sound.** `settings.sound` selects one of the synthesized presets in `src/lib/sounds.ts` (`bell` is the default, then `beeps`, `gong`, `horn`, `chime`), or `custom` for an uploaded file. Volume comes from `settings.soundVolume`.
  - **Presets:** they run through a limiter. `TRIM` evens out loudness between presets and `OUTPUT_GAIN` keeps peaks under full scale. Re-measure with an OfflineAudioContext render if you change them.
  - **The user's taste:** the original square buzzer was too harsh and the soft chime too mild.
  - **Uploads:** files go to `POST /api/admin/sound` (600KB limit, fits Upstash's 1MB request limit) and are stored apart from the event state, under Redis `:sound:<hash>` or `sound-<id>.json` in `DATA_DIR`. They're served by `GET /api/sound/<id>`, which is immutable and cached; the client decodes and caches them.
  - **Export:** an event export doesn't include uploaded sound files, only their id.
  - **Testing on the projector:** the `testSound` action fires a `sound` flash that only the projector plays (`SoundTest` in `ScreenApp`).
- **Planned debate order.** `settings.matchOrder` is a list of match ids.
  - `plannedOrder()` / `nextPlayableMatch(bracket, matchOrder)` sort by it; a match is skipped until both its teams are known.
  - The admin can still pick any ready debate during the event.
- **Settings migrations.** `migrateState()` in `src/lib/store.ts` spreads `defaultSettings()` under the stored settings. A new setting therefore only needs a field in `Settings` plus a default in `src/lib/defaults.ts`, and old saved or imported events keep working.

## UI conventions
- **Design language.**
  - **Admin and judge pages:** calm, flat and dark. Use one accent colour (`--accent`, from settings; `--on-accent` comes from `onColor()`) and neutral surfaces (`--surface`, `--surface-2`, `--border`). Team colours appear as chips, swatches and selected states.
  - **The judge page uses team colours boldly** so it's always obvious which team is being scored: the active tab and the score card are filled or bordered in that team's colour.
  - **The audience screen is "bold colour slides".** Each scene is a full-bleed coloured slide with big Rubik type, slide-push transitions (`SlideStage`), and slowly drifting flat circle decorations.
    - Debate slide: tinted in the speaking team's colour.
    - Winner slide: the winner's colour.
    - Opening (holding) slide: the accent colour, laid out like a title slide (`.hz-*` in `globals.css`).
      - The event name builds in word by word, with a growing accent bar and stat chips (teams, debates, rounds).
      - Two "For / Against" speech bubbles float over slowly turning rings, with dot-grid textures behind.
      - A team-name ticker runs along the bottom.
      - It shows "next up", or the champion once the tournament is over.
    - Before a debate starts: a split "team vs team" slide.
    - Background colours go through `deepen()` (in `shared.tsx`) so white text stays readable.
  - **Don't use:** gradients, glows, emoji, confetti, or the Heebo font. The user rejected all of these. The font is **Rubik**.
  - Tokens live at the top of `globals.css`. Hover styles sit inside `@media (hover: hover)` so they don't stick on touch screens.
- **The admin "Run event" tab is a guided flow** (`src/components/admin/RunPanel.tsx`): Choose debate → Prepare → Live → Scoring → Result.
  - The step is *derived* from state by `stepOf()`, never stored.
  - Each step shows only its own controls, with one primary button that leads to the next step.
  - The side column shows the projector preview with a manual scene override, judge status, and a read-only mini bracket.
  - Keep new run-time controls inside the step where they're relevant. Don't add another always-visible panel.
  - The Undo button in the header always names what it reverts (Ctrl/Cmd+Z works outside inputs).
- **The projector follows the flow:** selectMatch → debate scene (the "team vs team" slide until it starts), startDebate → live debate, revealWinner → winner, advanceBracket → bracket. Manual override stays available.
- **Judge page** (`src/components/judge/JudgeApp.tsx`) is mobile-first and the most important page to keep simple.
  - A slim sticky status bar, then one team at a time via tabs, then big number buttons.
  - "Review & send" opens a bottom sheet with a summary before anything is sent.
  - The screen is kept awake during a debate (`useWakeLock`).
- **Audience debate slide:** the stage name is the headline, then the speaking team, then a medium clock card. The card turns yellow for a warning and red at time-up. Team pills and a slim stage-progress line sit at the bottom.
- **The UI is Hebrew and right-to-left** (`<html dir="rtl" lang="he">`).
  - **All user-facing text goes in `src/lib/strings.ts`** (the `t` object). Don't hard-code strings in components; this keeps the door open for an English version.
  - In RTL, flex/grid order runs right to left. The bracket's first round is on the right; `BracketView` flips its x-coordinates using `t.dir`.
  - Use `dir="ltr"` for things like clocks or URLs.
- **Long text on the projector** (topics, stage names) uses `<FitText>` from `shared.tsx`. It shrinks the font, from `max` down to `min` em, until the text fits a box with a CSS `max-height`. Use it for any new free-text field on the screen instead of letting text clip.
- **Admin on phones (≤700px):**
  - The header is no longer pinned to the top, and Undo becomes a floating button (`.undo-fab`).
  - Each step's main button spans the full width, and time-adjust buttons are a 4-column grid.
  - Settings tabs scroll sideways.
  - Check new admin UI at 390px wide.
- **Screen scaling uses container query units (`cqh`/`cqw`).** They resolve against the nearest **ancestor** with `container-type`, not the element itself.
  - `.screen`, `.screen-bracket` and `.admin-bracket` are the containers.
  - A bracket placed anywhere else needs a sized container parent, or it will render at viewport scale (huge).
- **Admin settings sections** use the `useDraft()` + `SaveBar` pattern (`SettingsPanel.tsx`). The section keeps a local draft that only adopts server changes while it has no unsaved edits. Reuse it for new sections.
- Components read admin data via `useAdmin()` → `{snap, bracket, act, apply, notify, judgeUrl, openJudges}`.

## Product decisions already made with the user (don't silently change)
- **Scoring:**
  - One panel of judges scores every debate. Judges type their name and get no PIN; the secret per-event link is the protection.
  - Judges can edit and re-send until the admin closes scoring. Drafts are kept in localStorage.
  - The parameter list and the score range are editable. Parameters have no weights.
- **Winner:**
  - The winner rule is configurable: `total` (default), `average` or `majority`.
  - Ties are decided by the admin, who can always override the computed winner.
- **Audience screen:**
  - Shows **only the winner**, never the scores.
  - Uses admin-switched scenes: holding, bracket, debate, winner.
- **Timer and stages:**
  - **One shared stage format** for all debates, editable.
  - The timer **stops at 0:00 with a buzzer and warning colours**. There's no overtime count-up and no chess-clock mode.
  - Admin timer controls: pause/resume, ±15s/±1min, restart stage, jump to stage.
- **Bracket:** any team count, with byes; an optional third-place match; seeding set by the admin, with a random-draw button.
- **Admin:** single admin, password via the `ADMIN_PASSWORD` env var.
- **Everything on the projector must also be visible on the admin control panel**, which has a live iframe preview. The projector may be replaced by a slideshow.

## Verifying UI changes
Playwright and Chromium are pre-installed in the cloud environment (`require('playwright')`).
1. Build, then start the server with an isolated data dir:
   ```bash
   ADMIN_PASSWORD=test123 DATA_DIR=/tmp/somedir npx next start -p 3100
   ```
2. Drive `/admin` (log in, or POST actions to `/api/admin` with the cookie), open several judge contexts at 390×844, and open `/screen` at 1600×900. Take screenshots.
   - Scope admin clicks to `.step button:has-text(...)`. The header Undo button's label repeats action names ("ביטול: סיום הדיון"), so an unscoped text selector can hit it.
3. Stop the server with `pkill -f next-server`. `next start` runs as a process named `next-server`, so `pkill -f "next start"` won't match it.

## Known gaps / ideas not yet built
- No audience voting.
- No per-parameter weights.
- No multi-room (parallel debates).
- No English dictionary yet.
- The Redis store has not been exercised against a live Upstash instance in CI; only the file store is tested end to end.
