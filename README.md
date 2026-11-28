# RESTART

**You can fall behind without losing your place.**

RESTART is a personal continuity workspace. Organise any kind of work, focus on it, save exactly where you stopped, and come back without starting over. A website, a job search, a household, a course: each keeps its own place. No streaks, no guilt, no AI, and nothing changes without your permission.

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

Organise, Focus, Save your place, Return, Recover.

| Screen | Purpose |
| --- | --- |
| **Today** | Continue where you left off, up to three priorities you choose, your plan, and a catch-up prompt only when relevant. |
| **Workspaces** | A workspace has a name, colour, tasks, optional sections, deadlines, notes, focus sessions, checkpoints and history. A learning workspace adds topics, understanding and review. |
| **Focus** | Start a session on a task, topic, workspace or nothing. Custom length, pause, resume, park thoughts, save your place. Tasks are never completed automatically. |
| **Planner** | Weekly blocks with conflict detection, inside the working times you set. |
| **Mind reset** | Ten minutes, four boxes: Tasks, Choices, Ideas, Release. Released text is never stored. |
| Secondary | Saved places, Parked thoughts, Catch-up, Progress, Settings. |

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data model, migration, persistence, and production requirements.

## Limitations

Data lives in one browser on one device. There is no account, sync, reminder or calendar import, by design for now. See the production requirements in the architecture notes.
