# Adrobot

A web tool built on the Keitaro Admin API: a FastAPI + SQLAlchemy backend and a React frontend. The
assignment is in [`docs/task.md`](docs/task.md); the API it targets is in
[`docs/api_desc.md`](docs/api_desc.md).

- **Creator** (`/creator`) creates a Keitaro campaign with a geo stream (country traffic goes to
  Google) and an offer stream, from a name, a country code, an offer, a domain, a group and a
  traffic source.
- **Editor** (`/campaigns/<id>/edit`) adds, removes and brings back offers in a campaign's streams,
  with pinnable shares that always sum to 100.
- **Campaigns** (`/campaigns`) lists Keitaro campaigns. Its **Created here** filter lists the ones
  this app created.

## Layout

- `backend/`: FastAPI + SQLAlchemy service (uv project, SQLite through aiosqlite, Alembic).
- `frontend/`: React + TypeScript app (Vite, TanStack Query, Tailwind with shadcn/ui components).
- `docs/`: the assignment and the Keitaro API description.
- `.env.example`: the settings the backend reads.

## Running

Copy `.env.example` to `.env` at the repository root and set `KEITARO_API` (the base URL, ending at
`/admin_api/v1`) and `KEITARO_API_KEY`. An optional `DATABASE_URL` overrides the default SQLite file
`backend/adrobot.db`.

**Backend.** Requires [uv](https://docs.astral.sh/uv/), which installs Python 3.12+ and the
dependencies on first use. The tests run offline and don't need `.env`.

```
uv run --directory backend alembic upgrade head
uv run --directory backend pytest
uv run --directory backend uvicorn adrobot.main:create_app --factory --app-dir src --port 8000
```

The API serves on <http://localhost:8000>, with the OpenAPI docs at `/docs`.

**Frontend.** Requires Node.js 20.19+ or 22.12+. With the backend running, open
<http://localhost:5173>; Vite proxies `/api` to the backend.

```
npm --prefix frontend install
npm --prefix frontend run test
npm --prefix frontend run dev
```

## Keitaro API notes

- `GET /offers` ignores `limit` and `offset`, so offers are fetched in one call.
- The environment sits behind Cloudflare and rejects a missing `User-Agent`, so the client sends
  its own.
- A missing campaign answers 404 `{"error": "Campaign not found"}`.
- The body of a validation error on `PUT` was never observed, so such failures surface as a 502
  with the failing step named.
- The campaign list sends no total, so "Next" is enabled only when a page came back full.

## Known limitations

- Concurrent edits: the last Save wins. Keitaro exposes no version to detect conflicts.
- If the local database commit fails after Keitaro accepted a Save, Keitaro holds the new offer list
  while pins and history don't. The error is reported, and saving again repairs it.
- A removal made in Keitaro shows "noticed <time>", when the editor first saw the offer missing,
  not when it happened: Keitaro keeps no history. An offer removed before the editor first saw the
  stream, or added and removed again between two opens, is not in the history.
- Opening a campaign in the editor can write to the local database (the remembered offer ids). A
  read that began before a concurrent Save finished skips that stream, so it can't record a false
  removal; a very narrow window remains for a stream saved with no offers.
- No client-side check of the backend's 500-offers-per-list cap; a draft over it gets a 422.
- Bringing an offer back appends it at the bottom of the list.
- A background refetch can leave a stale "removed at" time on a dirty draft's history.
- `GET /api/campaigns/{id}` is refetched on tab focus, costing a Keitaro call each time.
- A typed share that fails validation stays in its input until the field loses focus.
- The live check against the Keitaro test environment did not drive multi-page campaign paging or
  the 409 and 502 error displays; the offline tests cover both.
