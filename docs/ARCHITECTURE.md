# Architecture

## Stack
React 19, TypeScript, esbuild, a hash router, and plain CSS tokens. Persistence goes through a `Repository` over localStorage. Every record is validated with Zod when loaded or imported.

## Data model (schema version 3)
- **Workspace**: `kind` is `general` (the default) or `learning`, which the person switches on with "I'm learning something here". The stored values are unchanged so existing data and exports keep working. Has title, description, goal, deadline, notes, colour.
- **Section**: optional grouping inside a workspace. A general workspace needs none. A learning workspace starts with one.
- **Task**: may belong to a workspace, a section, a topic, or nothing. `priorityDate` marks today's priorities (at most three per day, enforced in `setPriority`).
- **Thought**: a parked item. Version 3 adds `workspaceId`, `reviewOn` (hidden from the sort list until then), `decideBy` (for choices), `outcome` (`task`, `explore`, `decided`, `archived`, `done`), `decision`, `resolvedAt` and `updatedAt`. All are optional for old data. Sorting goes through the pure `sortThought`, which returns the new state and an exact undo.
- **Topic**: learning workspaces only, with status and understanding.
- **Checkpoint**: points at a topic, task, workspace, or none. All five text fields are optional. Saved by `finishSession` or by `saveCheckpoint` without a timed session. History is kept when a task or topic is deleted (links are cleared).
- **FocusSession / ActiveSession**: workspace, topic and task are all nullable. The timer is timestamp-based.

Missed sessions are derived from the schedule and the clock, never stored.

## Recommendations
`nextAction` in `logic/insights.ts` applies two hard rules (a session in progress, then a planned block that is running or starts within 90 minutes) and scores everything else from facts the person gave: due dates, importance, their own priorities, workspace deadlines, effort against free time today, saved next steps, what other topics depend on it, and how long it has waited. Reasons are produced from the same numbers, so they are always true. It returns the best action with up to two alternatives and accepts a list of keys the person set aside for today. No AI, no network, fully testable.

`workload` compares estimated work due in the next seven days with free time inside availability. `weeklyOutcomes` derives outcome counts from timestamps already stored. `buildResetPlan` proposes today's blocks from a mind reset and changes nothing until the person approves.

## Migration
`src/lib/data/migrate.ts` holds versioned steps. v1 to v2 turns courses into learning workspaces, modules into sections, renames `understood`/`confusing` to `completed`/`unresolved`, and keeps all checkpoints and sessions. Before the upgraded copy is written, the original is saved untouched under `restart.premigration.v{n}`. The store shows a one-time notice.

v2 to v3 gives every thought the new optional fields and maps old statuses to outcomes (`scheduled` to `task`, `done` to `done`, `archived` to `archived`).

## Recovery
Unreadable JSON is copied to a backup key and a fresh workspace starts. Records that fail validation are dropped individually and reported, with a backup of the raw data.

## Production requirements (not built)
- Accounts and sync need a server and a conflict strategy.
- Reminders and notifications, and calendar import.
- Manual screen reader and keyboard testing beyond the automated checks.
- A shorter, optional onboarding built around workspaces.
- Error reporting and analytics, if wanted, with a privacy review.
