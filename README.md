# Match Point — a visual program

A poster generator for tennis rallies. Every poster is the same function of a
rally and a set of knobs: `(rally, params) → image`. The rallies are real
points from Jeff Sackmann's
[Match Charting Project](https://github.com/JeffSackmann/tennis_MatchChartingProject).

## Run

No build step for the app itself — it is plain HTML/CSS/ES modules. Serve the
folder over HTTP (ES modules need a server) and open it.

### Local Docker stack

Mirrors production: nginx behind a local Traefik. The repo is bind-mounted into
the container, so edits show up on refresh.

```bash
cp .env.example .env
docker compose up -d
```

- App: http://matchpoint.localhost

## The model

```
data/rallies.json ──► pick() ──► rally (data)
                                   │
params (the knobs) ────────────────┤
                                   ▼
                       renderRally(ctx, rally, params) ──► poster
```

- **Rally = data.** A real point as a sequence of shots in normalized court
  space (`x,y ∈ [0,1]`, net at `y = 0.5`), each with a type and a speed.
- **Params = the knobs.** Palette, color mapping, stroke width range (encodes
  speed), curvature, opacity. Plain data in `src/params.js`.
- **Render = the program.** Near-pure, no globals, no randomness. Every poster
  comes from its inputs alone.

Click **New rally** to draw a random point from the bundle. There is no seed
and nothing is synthetic — the only randomness is which real rally gets picked.

## The rally bundle

The app ships with `data/rallies.json`: every match-winning point across the
Match Charting Project's men's and women's exports (all eras), each stored as
its MCP notation plus the players, winner, tournament, year, round, and a
context label. `src/dataLoader.js` rebuilds the court geometry from the notation
at load time, which keeps the file small and the renderer untouched.

`scripts/extract-rallies.mjs` generates the bundle from the MCP exports. It
reads every `data/charting-*.csv` (one file at a time, so memory stays bounded)
and keeps only **match points from late rounds** — the point that wins each
quarterfinal, semifinal, or final — parsing the `match_id` for players,
tournament, year, and round. The dataset has no surface column, so the script
**infers the court surface from the tournament name** (clay and grass events
are listed explicitly; everything else defaults to hard). The app then
auto-selects the matching palette when a rally loads.

To regenerate it, drop the MCP point exports into `data/` and run the script:

```bash
# grab charting-{m,w}-points-*.csv from the MCP repo, then:
node scripts/extract-rallies.mjs
```

The CSVs are git-ignored and kept out of the Docker image; only the small
bundle is committed and served.

## Custom rally

The **Custom rally…** button opens a form to draw any point from its Match
Charting Project rally code. Only the code is required; the rest are optional
labels for the poster.

`code` is MCP rally notation (a subset): `4/5/6` serve, `f/b` ground strokes,
`r/s` slice, `v/z` volley, `l/m` lob, each followed by a `1/2/3` direction
digit; trailing outcome markers (`* @ # n w d`) are read to place the final
ball (winner vs net/wide/long fault). The geometry is reconstructed from the
direction digits and rally depth, exactly as the bundle is.

The form's **Server** picks which end the rally starts from (Top or Bottom).
The **winner is inferred from the rally's outcome** (last hitter wins on a
winner, loses on an error) and shown in bold in the player line. **Title** sets
the headline (defaults to "Match point"); **tournament / year / round / score**
fill the tagline. Player names are uppercased automatically.

The bundle is unaffected: its winner comes from the dataset's explicit
`PtWinner` column, not the inference.

## Visual encoding (the design grammar)

- **Stroke width** ← shot speed (scaled by `stroke`)
- **Arc** ← shot archetype × `curve` (lobs bend, serves stay flat)
- **Color** ← `colorBy`: shot type (default) or player
- **Serve dot** ← a single dot marks where the rally was served from

### Shot colors (`colorBy: "type"`)

Each archetype gets one color, but the color is **per surface**: every palette
declares its own `types` map (`src/params.js`) so the six shot colors contrast
against that surface while staying harmonious with it. `SHOT_LEGEND` defines the
labels and legend order; the poster draws a legend for the shot types it
actually contains, aligned to the court's width.

## Files

| File                         | Responsibility                                  |
| ---------------------------- | ----------------------------------------------- |
| `scripts/extract-rallies.mjs`| Build the curated `data/rallies.json` bundle    |
| `src/dataLoader.js`          | MCP notation → rally; bundle + single-file load |
| `src/rally.js`               | Rally data model + shot archetypes              |
| `src/params.js`              | Declarative knobs, palettes, control schema     |
| `src/render.js`              | The visual program: `(rally, params) → canvas`  |
| `src/controls.js`            | Data-driven parameter panel                     |
| `src/main.js`                | Wiring + state + PNG export                      |

## Extending it

- **New mappings:** add a `colorBy` mode in `render.js` and an option in the
  schema. Same framework, new rule.
- **New palettes:** add an entry to `PALETTES` (include its `types` color map).
- **New shot colors:** edit a palette's `types` map; add/rename archetypes in
  `SHOT_LEGEND`.
- **Different rallies:** tune the buckets and quotas in
  `scripts/extract-rallies.mjs`, then regenerate the bundle.

## Deployment

Two compose files, one per environment:

- `compose.yml` — local development (Traefik + static app, live edit).
- `compose.production.yml` — production, mirrors the VPS. Deployed there as
  `compose.yml` by CI. Served over HTTPS at
  https://app.example.internal, **restricted to the WireGuard subnet**
  (`10.0.0.0/24`) by a Traefik `vpn-only` middleware.

CI is a Forgejo Actions workflow (`.ci/deploy.yml`). On push to
`main` it:

1. builds the image and pushes it to `registry.example.internal/jeg/matchpoint:latest`,
2. copies `compose.production.yml` to the VPS as `compose.yml`,
3. SSHes in as `deploy` and runs `docker compose pull && up -d`.

The deploy is host-agnostic — the runner does not need to live on the same host
as the app. Every endpoint (Forgejo, registry, deploy target, app) resolves to
the WireGuard IP `10.0.0.1`, so the **runner host must be a WireGuard peer**.

Required repository secrets: `REGISTRY_USER`, `REGISTRY_TOKEN`, `DEPLOY_HOST`,
`DEPLOY_PORT`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`.
