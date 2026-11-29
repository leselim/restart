# RESTART

**You can fall behind without losing your place.**

RESTART is a personal recovery, planning and momentum app for anyone who has responsibilities, loses focus or falls behind. Make sense of what is outstanding, focus on what matters next, save exactly where you stopped, and come back without starting over. A product launch, a client project, a job search, a household, an exam: each keeps its own place. No streaks, no guilt, no AI, and nothing changes without your permission.

![Today](docs/screenshots/today-desktop.png)

## Try it

- **No install:** open `preview/index.html` in any modern browser. It is one self-contained file and works from disk.
- **Develop locally** (Node 20 or newer):

```bash
npm install
npm run dev            # http://localhost:5173
npm run build          # production build in dist/
npm run build:preview  # regenerate preview/index.html
npm test               # unit tests
npm run test:e2e       # browser journeys (needs playwright and chromium)
npm run typecheck
```

On first open choose **Explore with sample data** to see several kinds of workspace side by side.

## The loop

Capture, Clarify, Decide, Act, Review. RESTART is not a place to store things: everything you put in is meant to leave with an outcome.

1. **Capture** is instant and never asks questions: quick capture, a thought parked mid-session, or a mind reset.
2. **Clarify and decide** happen later, in one go, with the Sort flow. Each thought becomes a task, a first step, a decision, a later date, or is let go.
3. **Act** is Today: one suggested next step with the reasons, two alternatives, and "Not today".
4. **Review** is a short weekly look at what is waiting, plus Progress, which counts outcomes (commitments completed, decisions made, ideas explored, work picked up again, plans recovered) rather than hours or items captured.

| Screen | Purpose |
| --- | --- |
| **Today** | The next step with the reasons it was chosen, two alternatives, up to three priorities you choose, your plan, a note when the inbox needs sorting, and a catch-up prompt when more is due than there is time for. |
| **Workspaces** | A workspace has a name, colour, tasks, optional sections, deadlines, notes, focus sessions, checkpoints and history. Switching on "I'm learning something here" adds topics, understanding and review. |
| **Focus** | Start a session on a task, topic, workspace or nothing. Custom length, pause, resume, park thoughts, save your place. Tasks are never completed automatically. |
| **Planner** | Weekly blocks with conflict detection, inside the working times you set. |
| **Mind reset** | Ten minutes, four boxes: Tasks, Choices, Ideas, Release. It ends with a plan: what to start with, today fitted to your free time (added to the calendar only when you approve), what can wait, decisions with a decide-by day, ideas with a later look. Released text is never stored. |
| Secondary | Saved places, Parked thoughts (with Sort), Catch-up, Progress, Settings. |

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data model, migration, persistence, and production requirements.

## Limitations

Data lives in one browser on one device. There is no account, sync, reminder or calendar import, by design for now. See the production requirements in the architecture notes.
