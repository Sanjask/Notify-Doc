# Notify

[![CI](https://github.com/Sanjask/Notify-Doc/actions/workflows/ci.yml/badge.svg)](https://github.com/Sanjask/Notify-Doc/actions/workflows/ci.yml)

A real-time collaborative note editor — a small-scale Google Docs clone.
Multiple users edit the same document at the same time, see each other's
cursors live, and changes converge automatically via CRDTs.

## Features

- **Real-time multi-user editing** with sub-second sync across tabs via WebSocket + Yjs (CRDT).
- **Live cursor presence** — every collaborator's caret + name renders in your editor as they type.
- **Rich text editing** powered by Tiptap (ProseMirror) with markdown shortcuts: headings, lists, code blocks, blockquotes.
- **Google sign-in** via OAuth 2.0; sessions persisted as JWTs in `httpOnly` cookies.
- **Personal dashboard** with per-user document ownership.
- **Shareable links** — owners mint a token, anyone signed in with the link auto-joins as an editor.
- **Durable storage** in Postgres using a hybrid snapshot + update-log strategy with periodic compaction.
- **Continuous integration** on every push (lint, typecheck, build for both services).

## Stack

| Layer       | Tech                                                 |
| ----------- | ---------------------------------------------------- |
| Frontend    | React 18 · Vite · TypeScript · React Router          |
| Editor      | Tiptap (ProseMirror) · `y-prosemirror`               |
| Sync        | Yjs (CRDT) · `y-websocket`                           |
| Backend     | Node 20 · Fastify · `ws`                             |
| Database    | PostgreSQL · Drizzle ORM                             |
| Auth        | Google OAuth 2.0 · JWT in `httpOnly` cookies         |
| Dev tooling | pnpm workspaces · ESLint · Prettier · Docker Compose |
| CI          | GitHub Actions                                       |

## Architecture

The repo is a pnpm workspace with two services:

- `apps/server` — Fastify HTTP server (REST + OAuth callbacks) sharing its
  underlying Node HTTP server with a WebSocket relay (`ws` + `y-websocket`).
  A custom `upgrade` handler authenticates the session cookie and verifies
  document access before handing the socket off to `y-websocket`.
- `apps/web` — React SPA. In dev, Vite's proxy forwards `/api` and `/auth`
  to the backend so everything is same-origin. In production it reads
  `VITE_API_URL` / `VITE_WS_URL` at build time to point at the deployed
  backend.

Each document is persisted as a binary snapshot plus an append-only update
log. Updates are appended on every edit; after either a debounce window
(5 s of inactivity) or a log-size threshold (100 entries), the snapshot is
rewritten from the current `Y.Doc` and the log is truncated. This keeps
document load time bounded while preserving real-time durability.

## Local development

**Prerequisites:** Node 20+, `pnpm` (via `corepack`), and a Postgres instance.

Pick a Postgres setup:

```bash
# Option A — Docker Compose (writes to a named volume)
docker compose up -d

# Option B — Homebrew on macOS
brew install postgresql@16
brew services start postgresql@16
createuser -s notify && createdb -O notify notify
psql -d postgres -c "ALTER USER notify WITH PASSWORD 'notify';"
```

Then clone, configure, and run:

```bash
git clone https://github.com/Sanjask/Notify-Doc.git
cd Notify-Doc

corepack enable
pnpm install

cp apps/server/.env.example apps/server/.env
# Fill in GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, JWT_SECRET in apps/server/.env

pnpm --filter @notify/server db:push   # apply schema
pnpm dev                               # run web + server concurrently
```

Open <http://localhost:5173> and sign in.

### Google OAuth setup

1. Create a project in the [Google Cloud Console](https://console.cloud.google.com).
2. Configure the OAuth consent screen — external user type, add your Gmail as a test user.
3. Create OAuth 2.0 credentials of type "Web application":
   - **Authorized JavaScript origins**: `http://localhost:5173`
   - **Authorized redirect URIs**: `http://localhost:1234/auth/google/callback`
4. Copy the Client ID and Client Secret into `apps/server/.env`.
5. Generate a JWT secret locally: `openssl rand -hex 32`.

## Scripts

```bash
pnpm dev                                # run web + server concurrently
pnpm lint                               # ESLint across both workspaces
pnpm typecheck                          # tsc --noEmit across both workspaces
pnpm format                             # Prettier write
pnpm --filter @notify/server db:push    # sync schema to the database
pnpm --filter @notify/server db:studio  # open Drizzle Studio
```

## Layout

```
apps/
  server/    Fastify API + y-websocket relay + Postgres persistence
  web/       React SPA (Tiptap + Yjs)
.github/
  workflows/ ci.yml — lint, typecheck, build on push and PR
docker-compose.yml   Local Postgres for development
```
