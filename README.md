# RESTART

**You can fall behind without losing your place.**

RESTART is a study companion for people who start with good intentions and then life happens. It remembers exactly where you stopped in every course, keeps stray thoughts out of your way mid-session, and rebuilds a realistic plan when sessions slip — without streaks, guilt or AI.

![Overview](docs/screenshots/overview-desktop.png)

## Try it

- **No install:** open `preview/index.html` in any modern browser. It is a single self-contained file (fonts and code inlined) and works straight from disk or from GitHub Pages.
- **Develop locally:**

```bash
npm install
npm run dev          # http://localhost:5173 with live reload
npm run build        # production build in dist/
npm run build:preview  # regenerate preview/index.html
npm test             # unit tests (scheduling, catch-up, timing, persistence)
npm run test:e2e     # browser journeys (needs: pip install playwright && playwright install chromium)
npm run typecheck
```

Node 20 or newer. On first open, choose **Explore with sample data** to see a lived-in workspace, or **Set up my workspace** for a two-minute onboarding.

## What it does

| Area | What works |
| --- | --- |
| **Onboarding** | Name, study goals, weekly availability, session length, courses with topics (paste a list; `Topic \| where you are` records a starting position). Every step is skippable and editable later. |
| **Overview** | Where you left off (checkpoint, resume position, last-session recap, and *why* this is the suggested next step), study-time chart, per-course progress, what needs attention (today’s sessions, missed sessions, due tasks, reviews, deadlines), and a route into catch-up or quick capture. |
| **My learning** | Create, edit, archive and delete courses; modules; topics with status, self-rated understanding, notes, “in my own words”, links, prerequisites and estimates. Reorder with buttons (no drag required). Search and status filters. |
| **Study session** | Choose course/topic/task/objective, optional focus timer, pause/resume, autosaving notes, concept tracking (understood / partly / needs work), inline thought parking. Survives refresh and closed tabs; detects a session left running and offers to trim it to your last activity. |
| **Checkpoints** | Five-question checkpoint on finish (covered, understood, still unclear, where to resume, next action). The form autosaves. Unclear answers suggest *Needs review* and can create a follow-up task — RESTART never marks a topic complete for you. Full history per topic with edit, resolve and reopen. |
| **Where I left off** | Each course’s current place side by side, open questions, and complete checkpoint history. |
| **Catch-up** | Collects missed sessions and due study tasks, ranks them with visible reasons, lets you keep / split / defer / drop each, plans only into real free time (your availability minus what’s planned and minus the past), explains what doesn’t fit with concrete trade-offs, and changes nothing until you approve. |
| **Planner** | Week and day views, availability bands, free-slot suggestions, planned vs completed vs missed, deadlines and due tasks on the calendar, move/defer/drop/complete, conflict detection that never silently overwrites, and “fill free time from my availability”. |
| **Thought parking lot** | Capture in two seconds (`N` anywhere, or the session panel), inbox by type, convert to a task and optionally onto the planner, complete, archive, restore. |
| **Progress** | Weekly activity (planned vs studied per day, sessions, checkpoints) kept deliberately separate from understanding (per-course ratings, topics needing review, open questions). Weekly reflections with history. |
| **Settings & data** | Profile, availability, session length, focus timer, week start, reduced motion; export/import JSON backups (validated), remove or reset sample data, clear everything. |

## How the rules work

Everything is deterministic and explained in the interface.

- **Next action** (overview): an open session → a session planned for today → your latest unresolved checkpoint → a topic marked *Needs review* → catch-up if two or more sessions slipped → the next topic in course order whose prerequisites are done.
- **Missed** is never stored. A planned session whose end time has passed is *derived* as missed, so nothing is rewritten behind your back.
- **Catch-up ranking**: overdue first → nearest due date (task due date, or the course’s next deadline) → importance → how many topics it unlocks → when it was first planned. Prerequisites are then moved ahead of the topics that depend on them.
- **Catch-up placement**: only inside free time, with an optional “less than usual” daily cap. Items due within the window must land before their due date or are reported as not fitting, with the reason and a suggested trade-off. Split items are spaced across days. Originals are kept and marked *rescheduled*, *deferred* or *dropped*.
- **Timer**: elapsed time is computed from timestamps (start, pauses, end), never by counting ticks, so it stays right when the tab sleeps or reloads.

## Brand and design system

**Direction:** an art-directed personal workspace — a white page sitting in a dark frame on a pale drafting-blue desk, with soft pastel “index card” surfaces. The layout follows the supplied reference: dark icon rail with a cream logo tile, bold page title with round search/capture buttons and a profile pill, a light-blue chart card, three pastel cards, a clean data table and a black editorial card with a stacked-paper edge.

- **Logo:** typographic only. The mark is a heavy lowercase **r** with a small square held at the end of its arm — the square is your saved place. The wordmark sets **re** in quiet grey and **start** in full ink: starting again, without ornament.
- **Type:** Inter Display (headings, numbers) and Inter (interface) for precise, neutral reading at small sizes; Instrument Serif Italic used only for a single circled word in editorial moments (“fall *behind*”). Tabular figures for every number and timer.
- **Colour:** ink `#141416` on white; frame `#19191b`; desk `#e9f0f9`. Course tints — lavender `#e5def4`, mint `#d9eed9`, butter `#f5eed2`, sky `#dde9fa`, rose `#f6e0dc`. One accent, **Resume Blue** `#bcd6f6`, used for “pick up where you left off” moments. Status colours always pair with text and a dot, never colour alone.
- **Tokens:** all colour, type, spacing (4 px base), radius, elevation and motion values live in `src/styles/tokens.css` as CSS custom properties.
- **Motion:** 120–200 ms ease-out for dialogs, menus, ticks and chart markers; respects `prefers-reduced-motion` and an in-app “Reduce motion” setting.
- **Icons:** one family — Lucide (via `react-icons/lu`) — imported only through `src/components/icons.ts`.

## Accessibility

Semantic landmarks and heading order, a skip link, visible focus rings, labelled form controls with inline validation, native `<dialog>` modals (focus trapping, Escape to close, focus return), keyboard-operable menus (arrow keys, Home/End, Escape), radio-group segmented controls, `aria-live` announcements for saves and toasts, a keyboard- and screen-reader-readable chart (arrow keys plus a hidden data table), button-based reordering instead of drag-and-drop, and touch targets sized for mobile. Contrast for body and muted text meets WCAG AA on white and on every tint.

## Architecture

```
src/
  main.tsx, App.tsx          entry, providers, routes, error boundaries
  lib/
    types.ts                 typed data model (courses, modules, topics, checkpoints, sessions,
                             active session, tasks, thoughts, schedule, deadlines, reflections)
    dates.ts                 local-date helpers ('yyyy-MM-dd' in local time; DST-safe)
    router.tsx               small hash router (works from disk, static hosts, GitHub Pages)
    store.tsx                external store + React bindings; persists on every change; cross-tab sync
    forms.ts                 Zod-backed form state
    data/
      schema.ts              Zod schemas, per-record validation, migration, referential clean-up
      repository.ts          persistence boundary (localStorage today, swappable for an API)
      mutations.ts           pure state transitions used by the UI
      sample.ts              realistic sample workspace, dated relative to today, removable
    logic/
      schedule.ts            availability, free time, conflicts, missed sessions, study order
      catchup.ts             backlog, ranking, placement, trade-offs, apply
      session.ts             timestamp-based timing, pause/resume, unattended detection
      insights.ts            next action, attention list, progress and weekly summaries
  components/                shell, UI primitives (dialog, menu, toast, confirm, fields…), forms, chart
  pages/                     one file per screen
  styles/                    tokens, base, layout, components, pages
tests/                       node:test unit tests for the logic and data layers
e2e/run_e2e.py               Playwright journeys against the preview build
```

UI components never touch storage directly: they call pure functions in `data/mutations.ts` through `store.update`, and the `Repository` handles persistence. Moving to a backend means implementing another `Repository`.

## Data and privacy

Everything is stored in this browser’s `localStorage` under `restart.workspace`. There is no account, no server and no sync between devices. Unreadable data is never silently discarded: a copy is kept under `restart.recovered.<timestamp>` and the readable parts are loaded. Export a JSON backup from Settings to move between browsers.

## Testing performed

- **34 unit tests** (`npm test`) covering conflicts, free time, missed detection, study order, catch-up ranking, prerequisite ordering, insufficient time, conflicting deadlines, splitting, applying plans, timer maths, refresh recovery, checkpoint idempotency, review suggestions, course switching, reordering, cycle prevention, thought conversion, corrupt data recovery, migration, import validation and sample-data removal. They pass in Johannesburg, Los Angeles and Auckland time zones.
- **20 end-to-end checks** (`npm run test:e2e`) in Chromium covering all six critical journeys, schedule conflicts, form validation, reordering, sample-data removal, and every screen at desktop (1440), tablet (820) and mobile (390) widths with no horizontal scrolling and no console errors.

## Known limitations

- Data lives in one browser on one device; no accounts, sync or reminders/notifications.
- One light theme only (by design for this release).
- The planner shows sessions as an agenda per day rather than an hour grid, and rescheduling is done with a dialog rather than dragging.
- Recurring availability drives planning, but individual planned sessions do not repeat automatically — use **Fill free time from my availability** each week.
- Built with esbuild instead of Vite, and plain CSS custom properties instead of Tailwind, because the build environment had no package-registry access; the dependencies listed in `package.json` are exactly the ones used and tested.

## Next improvements

1. Optional sync (a remote `Repository`) with sign-in, so a laptop and phone share one place.
2. Gentle reminders before planned sessions, using the Notifications API and an installable PWA.
3. Spaced review: resurface “Needs review” topics on a schedule derived from understanding ratings.
4. An hour-grid week view with keyboard-accessible drag to reschedule.
5. A dark theme built from the same tokens.

## Licences

Inter and Instrument Serif are used under the SIL Open Font License 1.1 (`src/assets/fonts/OFL.txt`).
