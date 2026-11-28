# Architecture

## Stack
React 19, TypeScript, esbuild, a hash router, and plain CSS tokens. Persistence goes through a `Repository` over localStorage. Every record is validated with Zod when loaded or imported.

## Data model (schema version 2)
- **Workspace**: `kind` is `general` or `learning`. Has title, description, goal, deadline, notes, colour.
- **Section**: optional grouping inside a workspace. A general workspace needs none. A learning workspace starts with one.
- **Task**: may belong to a workspace, a section, a topic, or nothing. `priorityDate` marks today's priorities (at most three per day, enforced in `setPriority`).
- **Topic**: learning workspaces only, with status and understanding.
- **Checkpoint**: points at a topic, task, workspace, or none. All five text fields are optional. Saved by `finishSession` or by `saveCheckpoint` without a timed session. History is kept when a task or topic is deleted (links are cleared).
- **FocusSession / ActiveSession**: workspace, topic and task are all nullable. The timer is timestamp-based.

Missed sessions are derived from the schedule and the clock, never stored. Next-action and catch-up rules are deterministic and return a stated reason.

## Migration
`src/lib/data/migrate.ts` holds versioned steps. v1 to v2 turns courses into learning workspaces, modules into sections, renames `understood`/`confusing` to `completed`/`unresolved`, and keeps all checkpoints and sessions. Before the upgraded copy is written, the original is saved untouched under `restart.premigration.v{n}`. The store shows a one-time notice.

## Recovery
Unreadable JSON is copied to a backup key and a fresh workspace starts. Records that fail validation are dropped individually and reported, with a backup of the raw data.

## Production requirements (not built)
- Accounts and sync need a server and a conflict strategy.
- Reminders and notifications, and calendar import.
- Manual screen reader and keyboard testing beyond the automated checks.
- A shorter, optional onboarding built around workspaces.
- Error reporting and analytics, if wanted, with a privacy review.
