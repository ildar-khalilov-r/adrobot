# Adrobot

A web tool built on the Keitaro Admin API: a FastAPI + SQLAlchemy backend and a React frontend. The
assignment is in [`docs/task.md`](docs/task.md); the API it targets is in
[`docs/api_desc.md`](docs/api_desc.md).

- **Creator** (`/creator`) creates a named Keitaro campaign with a selected domain, group, and
  traffic source. It creates one country redirect stream and one offer stream. You can
  change the redirect URL from its Google default and pin offer shares before creating the campaign.
- **Editor** (`/campaigns/<id>/edit`) shows campaign details and every stream in position order.
  In offer streams, you can add, remove, and bring back offers and pin their shares. Saving
  requires a total share of 100% when the stream contains offers. Other streams are read-only.
- **Campaigns** (`/campaigns`) lists Keitaro campaigns. Its **Created here** filter lists the ones
  this app created.

The **EN / RU** control in the top-right corner switches the interface language. English is
the default. The browser remembers your choice. Keitaro names and diagnostic details are
shown as received.

### Creator

`POST /api/campaigns` creates the campaign and exactly two streams, in this order:

1. **Geo stream** (`geo_stream`): `regular` / `redirect` with a country filter, sending that
   country to a URL (Google by default).
2. **Offer stream** (`offer_stream`): `default` / `landings`, splitting every other visitor across
   the chosen offers.

```json
{
  "name": "my-campaign",
  "domain_id": 1,
  "group_id": 2,
  "traffic_source_id": 3,
  "geo_stream": { "geo": "GB", "url": "https://google.com" },
  "offer_stream": {
    "offers": [{ "offer_id": 18001, "share": 100, "pinned": false }]
  }
}
```

It answers `201` with `{campaign_id, name, geo_stream_id, offer_stream_id}`. If either stream
fails, the campaign is deleted again and the `502` body names the failed `step` (`campaign`,
`geo_stream` or `offer_stream`). Any other field, including a `streams` list, is a `422`.

### Assumptions

- The geo code is ISO 3166-1 alpha-2, validated by format only: two uppercase letters.
- The task names one offer ID. The offer stream accepts one or more offers: shares always sum to
  100, an even split gives the first offers the remainder (3 offers: 34/33/33), and a pinned share
  stays fixed. Pins are stored locally when the campaign is created. This goes beyond the task and
  is a judgment call.
- The Creator assigns the stream names (`Geo GB`, `Offers`); they cannot be set in the request.
- A geo stream sits above the offer stream so country traffic is caught first.
- Offers added to a stream are `active`. A stream may end up with no offers in the Editor.
- Adding an offer already in a stream is rejected.
- The Editor shows every stream of any campaign, read-only unless it is a `landings` stream, and
  edits each `landings` stream.
- Lookups (offers, domains, groups, traffic sources) are fetched whole and searched in the browser,
  because Keitaro does not page them.

### Example campaigns

Three campaigns made through the Creator during the live walk (`plans/phase-5.2`) stay in the Keitaro
test environment. Open them from **Campaigns** → **Created here**, or at `/campaigns/<id>/edit`:

- `test_khalilov_campaign1` (#903): the plain Creator result, geo `GB`, the default Google URL and
  one offer at 100%. Its offer stream was emptied and refilled once to check the empty state.
- `test_khalilov_campaign2` (#904): geo `DE` with a custom redirect URL, and an offer stream that went
  through add, pin, remove, bring back and remove completely. Offer 18001 is pinned at 50%, and 18002
  waits under **Removed** with its 30% pin, so you can bring it back.
- `test_khalilov_campaign3` (#905): geo `FR`, two offers. One offer was removed directly through the
  Keitaro API and then brought back in the editor from **Removed**, where it showed as removed in
  Keitaro. Both offers are in the stream again.

## Layout

- `backend/`: FastAPI + SQLAlchemy service (uv project, SQLite through aiosqlite, Alembic).
- `frontend/`: React + TypeScript app (Vite, TanStack Query, Tailwind with shadcn/ui components).
- `docs/`: the assignment and the Keitaro API description.
- `.env.example`: the settings the backend reads.

## Running

Copy `.env.example` to `.env` at the repository root and set `KEITARO_API` (an absolute HTTP(S)
base URL ending at `/admin_api/v1`) and `KEITARO_API_KEY`. An optional `DATABASE_URL` overrides the
default SQLite file `backend/adrobot.db`.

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

- Concurrent edits: saves to a stream apply in order, with the last applied draft winning. Run one
  backend worker so saves and
  reconciliation for the same stream share a lock. Keitaro exposes no version to detect stale drafts.
- If the local database commit fails after Keitaro accepted a Save, Keitaro holds the new offer list
  while pins and history don't. The error is reported, and saving again repairs it.
- A removal made in Keitaro shows "noticed <time>", when the editor first saw the offer missing,
  not when it happened: Keitaro keeps no history. An offer removed before the editor first saw the
  stream, or added and removed again between two opens, is not in the history.
- Opening a campaign in the editor records when each stream's offers were observed in SQLite.
  Older snapshots leave the saved offer ids and removal history untouched.
- The Creator and Editor API accept up to 500 offers per stream. The browser does not enforce the
  cap. An oversized draft gets a 422.
- Bringing an offer back appends it at the bottom of the list.
- A background refetch can leave a stale "removed at" time on a dirty draft's history.
- `GET /api/campaigns/{id}` is refetched on tab focus, costing a Keitaro call each time.
- In the editor, a pinned share that breaks the pin rules is refused in the field: it stays in the
  input with its error, never reaches the draft, and Save is disabled. In the Creator, an
  out-of-range or over-total share is accepted into the form and blocks Create through the stream
  error; only an emptied field is refused in the field there, and it disables Create.
- Refused text stays until you fix it, press Escape, or move focus to another field (Tab, another
  input, an enabled button); the field then restores the share it had when it was focused. Clicking
  a disabled Save or Create, or blank page, leaves the refused text in place. Discard and a save
  clear it.
- The live check against the Keitaro test environment did not drive multi-page campaign paging or
  the 409 and 502 error displays; the offline tests cover both.
