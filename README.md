# Real-time Collaborative Bingo

Persistent, real-time Bingo with:
- SpacetimeDB Rust module (`backend/`)
- Svelte + Vite + Tailwind SPA (`frontend/`)
- GitHub Pages static hosting for the frontend

## Project Layout

- `backend/src/lib.rs`: SpacetimeDB tables + reducers
- `frontend/src/`: hash-routed Svelte app
- `docker-compose.yml`: local SpacetimeDB + frontend dev services

## Tooling

Use Bun for frontend dependency management and scripts.

## Local Development

### 1) Start local services with Docker Compose

```bash
docker compose up -d
```

This starts:
- SpacetimeDB on `http://localhost:3000`
- Frontend dev server on `http://localhost:5173`

### 2) Publish backend module to local SpacetimeDB

Install the SpacetimeDB CLI if needed:

```bash
curl -sSf https://install.spacetimedb.com | sh
```

Ensure the CLI is on PATH for your shell session:

```bash
export PATH="/Users/emma/.local/bin:$PATH"
```

Publish your module to a local database name (example: `bingo-module-local`):

```bash
spacetime publish --server local -p backend bingo-module-local
```

If you reuse that name with schema changes, you may need:

```bash
spacetime publish --server local -p backend --delete-data on-conflict bingo-module-local
```

### 3) Frontend env

Create `frontend/.env`:

```bash
VITE_SPACETIME_URI=ws://localhost:3000
VITE_SPACETIME_MODULE=bingo-module-local
```

### 4) Generate SpacetimeDB TypeScript bindings

The frontend reducer calls depend on generated bindings.

```bash
cd frontend
bun run gen:bindings
```

This writes code into `frontend/src/lib/module_bindings/` (replacing the placeholder file).

### 5) Run frontend (outside Docker)

```bash
cd frontend
bun install
bun run dev
```

## Backend Reducers

Implemented reducers in `backend/src/lib.rs`:
- `create_game`
- `join_game`
- `edit_cell` (creator-only)
- `delete_cell` (creator-only + blocks deletes for referenced cells)
- `toggle_check`
- `leave_game`

## Frontend Routes

Hash-based routes for GitHub Pages compatibility:
- `/#/` Home/Create/Join
- `/#/game/:id` Player board + leaderboard
- `/#/admin/:id` Creator admin view

## Session Transfer

- Identity secret persisted in `localStorage` under `bingo.identity_secret`
- `Transfer Session` generates/copies URL containing `identity_secret=...`
- Opening that URL on another device imports the identity secret and removes the query param from the URL

## Deploying to GitHub Pages + Hosted SpacetimeDB

### A) Deploy backend to SpacetimeDB Maincloud

1. Authenticate CLI:

```bash
spacetime login
```

2. Publish module to Maincloud:

```bash
spacetime publish -s maincloud -p backend bingo-module-prod
```

3. Note your production module/database name (`bingo-module-prod` in this example).

### B) Configure frontend for production backend

In GitHub repo settings, add Actions variables/secrets as needed (or commit a production `.env` strategy during CI) so build uses:

```bash
VITE_SPACETIME_URI=https://maincloud.spacetimedb.com
VITE_SPACETIME_MODULE=bingo-module-prod
```

Bindings do not need to be committed for deploy. The GitHub workflow installs the SpacetimeDB CLI and runs binding generation during CI.

If you want to run the same steps locally before push:

```bash
cd frontend
bun run gen:bindings
```

### C) Deploy frontend to GitHub Pages

Workflow file: `.github/workflows/pages.yml`

On push to `main`, it will:
1. Setup Bun
2. Install SpacetimeDB CLI
3. Run `bun install --frozen-lockfile` in `frontend/`
4. Run `bun run gen:bindings`
5. Run `bun run build`
6. Deploy `frontend/dist` to GitHub Pages

Vite base is `./` and routing uses hash paths, so page refreshes do not 404 on Pages.

## Useful Commands

```bash
# backend compile check
cargo check

# frontend build (Bun)
cd frontend
bun run build

# regenerate frontend bindings
cd frontend
bun run gen:bindings
```

## References

- SpacetimeDB install: https://spacetimedb.com/install
- SpacetimeDB CLI reference: https://spacetimedb.com/docs/cli-reference
- SpacetimeDB Maincloud deploy docs: https://spacetimedb.com/docs/deploying/maincloud/
