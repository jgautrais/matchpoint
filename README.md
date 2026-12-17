# Match Point

A poster generator for tennis rallies. Each poster draws one real point — a
sequence of shots on a court — from Jeff Sackmann's
[Match Charting Project](https://github.com/JeffSackmann/tennis_MatchChartingProject).

Click **New rally** to draw a random point from the bundle. Every rally is a
real charted point, not generated — the only randomness is which one you get.

## Run

No build step. The app is plain HTML, CSS, and ES modules.

The production image adds one cache-busting pass, `scripts/build.mjs`. It
renames `style.css` and the `src/` folder by content hash
(`style.<hash>.css`, `src.<hash>/`) and points `index.html` at them. nginx
caches those for a year and makes everything else (`index.html`,
`rallies.json`) revalidate, so a deploy is picked up on the next load, even
behind Cloudflare.

To match production (nginx behind a local Traefik), use Docker. The repo is
bind-mounted, so edits show up on refresh:

```bash
cp .env.example .env
docker compose up -d
```

App: http://matchpoint.localhost

## Search

The field above **New rally** filters the bundle with one free-text query,
e.g. `zverev rolland 2024`. Every word must match a player, tournament, round
or surface (by word prefix, or with a typo or two when nothing matches as
typed), and numbers match the year (`2019-2022` is a range). A few aliases
cover names the data doesn't spell out: `rg`/`french`, `ao`, `uso`, `final`,
`semi`/`sf`, `quarter`/`qf`.

While a filter is on, **New rally** draws only from the matches, cycling
through them before any repeat. The best matches are listed above the field;
pick one to draw it. When nothing matches, the list offers the same query with
one word dropped. The search lives in `src/search.js`.

## How a rally is drawn

A rally is a list of shots in normalized court space (`x,y` between 0 and 1,
net at `y = 0.5`), each with a type and a speed. The renderer turns that into
lines:

- **Stroke width** comes from shot speed.
- **Arc** comes from the shot type — lobs bend, serves stay flat — scaled by
  the curvature control.
- **Color** is either the shot type (default) or the player.
- A single dot marks where the serve started.

Each surface has its own palette in `src/params.js`. Every palette sets its own
color per shot type so the colors read well against that surface. The legend
and the poster pull from the same map, so they always agree.

## The rally bundle

`data/rallies.json` holds every match-winning point from the Match Charting
Project's men's and women's exports — the point that wins each quarterfinal,
semifinal, or final. Each entry stores the rally's MCP notation plus the
players, winner, tournament, year, round, and a context label.
`src/dataLoader.js` rebuilds the court geometry from the notation when the app
loads, which keeps the file small.

`scripts/extract-rallies.mjs` builds the bundle from the raw MCP exports. It
reads each `data/charting-*-points-*.csv` one at a time and keeps only the
late-round match points (the highest-numbered point of each match, since rows
aren't always in point order), parsing the `match_id` for players, tournament,
year, and round. The dataset has no surface column, so the script guesses the
surface from the tournament name (clay and grass events are listed explicitly;
everything else defaults to hard). The app then picks the matching palette when
a rally loads.

## Updating the data

The MCP publishes new charted matches a few times a year, as "thru <date>"
commits. To pull the latest release and rebuild the bundle:

```bash
node scripts/update-data.mjs
```

It checks the latest upstream commit against `data/source.json` and stops if
nothing changed (`--force` rebuilds anyway). Otherwise it downloads the six
`charting-{m,w}-points-*.csv` exports pinned to that commit, runs the
extractor, and prints what changed: rallies added and removed by year, and new
tournaments that defaulted to hard. Add any clay or grass event from that list
to the keyword lists in `extract-rallies.mjs`, rerun
`node scripts/extract-rallies.mjs`, then commit `data/rallies.json` and
`data/source.json`.

The CSVs are git-ignored and stay out of the Docker image. Only the small
bundle and the source commit are committed.

### Automatic refresh

A scheduled CI job runs this check every night (02:40 UTC) and can also be
started by hand. When the MCP has published something new, it rebuilds the
bundle and force-pushes a single commit to the `data/mcp-update` branch, then
opens a pull request (or updates the open one) with a French summary: the new
tournaments defaulted to hard (a checklist), the rallies added and removed by
year, and the upstream commit. Review those surfaces before merging: add the
missing clay or grass keywords to `extract-rallies.mjs`, rerun it and push to
the same branch. Merging does not deploy; run the deploy workflow by hand
afterwards.

## Custom rally

The **Custom rally…** button lets you draw any point from its Match Charting
Project rally code. Only the code is required; the rest are optional labels.

The `code` field uses a subset of MCP notation: `4/5/6` serve, `f/b` ground
strokes, `r/s` slice, `v/z` volley, `l/m` lob, each followed by a `1/2/3`
direction digit. Trailing markers (`* @ # n w d`) place the final ball as a
winner or a net/wide/long fault. The court geometry comes from the direction
digits and rally depth, same as the bundle.

**Server** sets which end the rally starts from. The winner is inferred from
the last shot — a winner wins the point, an error loses it — and shown in bold.
**Title** sets the headline (defaults to "Match point"); tournament, year,
round, and score fill the tagline. Player names are uppercased.

This only affects custom rallies. Bundle rallies use the dataset's explicit
`PtWinner` column instead.

## Files

| File                          | Responsibility                                  |
| ----------------------------- | ----------------------------------------------- |
| `scripts/extract-rallies.mjs` | Build the `data/rallies.json` bundle            |
| `src/dataLoader.js`           | MCP notation → rally; bundle + single-file load |
| `src/search.js`               | Free-text search over the bundle                |
| `src/rally.js`                | Rally data model + shot types                   |
| `src/params.js`               | Palettes, defaults, control panel schema        |
| `src/render.js`               | Draw a rally to the canvas                      |
| `src/controls.js`             | Build the control panel from the schema         |
| `src/main.js`                 | Wiring, state, PNG export                       |

## Extending it

- **New color modes:** add a `colorBy` branch in `render.js` and an option in
  the schema.
- **New palettes:** add an entry to `PALETTES`, including its per-type colors.
- **New shot colors:** edit a palette's `types` map, or add/rename shots in
  `SHOT_LEGEND`.
- **Different rallies:** adjust the filters in `scripts/extract-rallies.mjs`,
  then regenerate the bundle.
