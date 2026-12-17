// extract-rallies.mjs — build step that turns the Match Charting Project points
// exports into a small, committed bundle the browser can fetch.
//
//   node scripts/extract-rallies.mjs
//     data/charting-*-points-*.csv   (inputs: men + women, all eras — git-ignored)
//   → data/rallies.json     (output, late-round match points)
//
// We keep ONLY match points (the single point that wins a match) from the late
// rounds — quarterfinal, semifinal, final: the point with the highest point
// number in each match (rows within a match aren't always in point order).
// Files are processed one at a time (a match never spans two files) so memory
// stays bounded. We store the MCP rally code plus the metadata the poster needs
// (including an inferred court surface); the renderer rebuilds court geometry
// from the code at load time, so the bundle stays tiny.

import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

import { countShots } from "../src/mcp.js"; // shared notation, so it can't drift

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(HERE, "../data");
const OUTPUT = resolve(DATA_DIR, "rallies.json");

// A rally needs at least this many shots to read as a rally on the poster.
const MIN_RALLY_SHOTS = 4;
// Only late-round matches: quarterfinal, semifinal, final.
const KEEP_ROUNDS = new Set(["QF", "SF", "F"]);

// Build the bundle from every points export in DATA_DIR and return the kept
// rallies. Only the points files are read: the MCP repo also ships matches and
// stats CSVs under the same charting- prefix, which have no rally codes.
export function extract() {
  const files = readdirSync(DATA_DIR)
    .filter((f) => /^charting-.*-points-.*\.csv$/.test(f))
    .sort();
  if (!files.length) throw new Error(`No charting-*-points-*.csv files found in ${DATA_DIR}`);
  console.log(`Reading ${files.length} charting files`);

  let kept = [];
  for (const file of files) {
    const counter = { rows: 0 };
    const rows = readRows(resolve(DATA_DIR, file), counter); // one file at a time
    const points = collectMatchPoints(rows).map(toBundleEntry);
    console.log(`  ${file}: ${counter.rows} points -> ${points.length} kept`);
    kept = kept.concat(points);
  }

  writeFileSync(OUTPUT, JSON.stringify(kept));
  console.log(`Wrote ${kept.length} match-point rallies to ${OUTPUT}`);
  printSummary(kept);
  return kept;
}

// --- read -----------------------------------------------------------------

// Parse the CSV into row objects keyed by header name, one at a time (a
// generator, so the whole file is never held as row objects: that needs
// over 1 GB of heap on the largest exports). `counter.rows` counts the rows.
function* readRows(path, counter) {
  const text = readFileSync(path, "utf8");
  let pos = 0;
  let header = null;
  while (pos < text.length) {
    let end = text.indexOf("\n", pos);
    if (end === -1) end = text.length;
    const line = text.slice(pos, end).replace(/\r$/, "");
    pos = end + 1;
    if (!line) continue;
    const cells = parseCsvLine(line);
    if (!header) {
      header = cells;
      continue;
    }
    const row = {};
    header.forEach((name, i) => (row[name] = cells[i] ?? ""));
    counter.rows++;
    yield row;
  }
}

// --- classify -------------------------------------------------------------

// Keep only each match's LAST point — the one that wins the match — for
// late-round matches. A match's rows are contiguous, but within a match they
// are NOT always in point order (~10% of matches), so the final point is the
// row with the highest Pt, not the last row. We drop early rounds and rallies
// too short to read on the poster.
function collectMatchPoints(rows) {
  const finals = new Map(); // match_id -> row with the highest Pt
  for (const row of rows) {
    const best = finals.get(row.match_id);
    if (!best || Number(row.Pt) > Number(best.Pt)) finals.set(row.match_id, row);
  }

  const out = [];
  for (const row of finals.values()) {

    const { round } = parseMatchId(row.match_id);
    if (!KEEP_ROUNDS.has(round)) continue;

    const code = pickPointCode(row["2nd"], row["1st"]);
    const length = countShots(code);
    if (length < MIN_RALLY_SHOTS) continue;

    out.push({ row, code, length });
  }
  return out;
}

// --- bundle ---------------------------------------------------------------

function toBundleEntry({ row, code, length }) {
  const { year, tournament, round, players } = parseMatchId(row.match_id);
  const winner = row.PtWinner === "1" ? players[0] : row.PtWinner === "2" ? players[1] : "";
  return {
    code,
    server: row.Svr === "2" ? 1 : 0,
    players,
    winner,
    tournament,
    year,
    round,
    surface: surfaceFor(tournament, year),
    side: serveSide(row.Pts),
    context: contextLabel(row),
    length,
  };
}

// Deuce or ad court, from the game score: a game starts on the deuce side and
// the side alternates each point, so it's deuce when an even number of points
// has been played (sum of both scores), ad when odd. Works for tiebreaks too
// (plain numbers) since we just sum. Order of the two scores doesn't matter.
const POINT_VALUE = { "0": 0, "15": 1, "30": 2, "40": 3, AD: 4 };
function pointToCount(p) {
  if (p in POINT_VALUE) return POINT_VALUE[p];
  const n = Number(p);
  return Number.isFinite(n) ? n : 0;
}
function serveSide(pts) {
  const played = String(pts || "")
    .split("-")
    .reduce((sum, p) => sum + pointToCount(p.trim()), 0);
  return played % 2 === 0 ? "deuce" : "ad";
}

// The dataset has no surface column, so we infer it from the tournament name.
// Clay and grass events are listed explicitly (substring match catches juniors
// and challenger variants); everything else defaults to hard, the most common.
const CLAY_KEYWORDS = [
  "ROLAND GARROS", "MONTE CARLO", "MADRID", "ROME", "BARCELONA", "HAMBURG",
  "GSTAAD", "BASTAD", "KITZBUHEL", "MUNICH", "ESTORIL", "HOUSTON",
  "RIO DE JANEIRO", "BUENOS AIRES", "SANTIAGO", "CORDOBA", "MARRAKECH", "UMAG",
  "GENEVA", "LYON", "BELGRADE", "BUCHAREST", "BANJA LUKA", "BARLETTA", "PARMA",
  "HILTON HEAD", "BUNSCHOTEN",
];
const GRASS_KEYWORDS = [
  "WIMBLEDON", "HALLE", "QUEENS", "HERTOGENBOSCH", "EASTBOURNE", "STUTTGART",
  "NEWPORT", "MALLORCA",
];

function surfaceFor(tournament, year) {
  const t = tournament || "";
  if (t.includes("OLYMPICS")) return year === "2024" ? "clay" : "hard"; // Paris 2024 was on clay
  if (CLAY_KEYWORDS.some((k) => t.includes(k))) return "clay";
  if (GRASS_KEYWORDS.some((k) => t.includes(k))) return "grass";
  return "hard";
}

// Short human label shown on the poster, e.g. "Match point · 5-4".
function contextLabel(row) {
  const games = `${row.Gm1 ?? ""}-${row.Gm2 ?? ""}`;
  return games === "-" ? "Match point" : `Match point · ${games}`;
}

function printSummary(kept) {
  if (!kept.length) {
    console.log("No match-point rallies kept.");
    return;
  }
  const lengths = kept.map((r) => r.length);
  console.log(`Rally length: min ${Math.min(...lengths)}, max ${Math.max(...lengths)}`);

  const bySurface = {};
  const byRound = {};
  for (const r of kept) {
    bySurface[r.surface] = (bySurface[r.surface] || 0) + 1;
    byRound[r.round] = (byRound[r.round] || 0) + 1;
  }
  console.log("By surface:", bySurface);
  console.log("By round:", byRound);
}

// --- CSV / match_id helpers -----------------------------------------------

// Prefer the second-serve rally; fall back to the first-serve column.
function pickPointCode(second, first) {
  const s = (second || "").trim();
  return s || (first || "").trim();
}

// MCP match_id is "YYYYMMDD-G-Tournament-Round-Player_One-Player_Two", fields
// dash-separated and inner spaces as underscores. The two players are always
// the last two fields and the date is the first, so we anchor on the ends; the
// tournament is whatever sits between the gender and the round, re-joined with
// dashes to survive names that themselves contain dashes (e.g. a city name).
function parseMatchId(matchId) {
  const parts = (matchId || "").split("-");
  const last = parts.length - 1;
  const players = [cleanName(parts[last - 1]), cleanName(parts[last])];
  const year = (parts[0] || "").slice(0, 4);
  const round = (parts[last - 2] || "").toUpperCase();
  const rawTournament = parts.slice(2, last - 2).join("-");
  const tournament = rawTournament ? rawTournament.replace(/_/g, " ").trim().toUpperCase() : "";
  return { year, tournament, round, players };
}

function cleanName(raw) {
  if (!raw) return "PLAYER";
  return raw.replace(/_/g, " ").trim().toUpperCase();
}

// Minimal CSV line parser: handles double-quoted fields and escaped quotes so
// commas inside MCP's Notes column don't misalign the columns.
function parseCsvLine(line) {
  const out = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(field);
      field = "";
    } else {
      field += ch;
    }
  }
  out.push(field);
  return out;
}

// Run as a CLI only when invoked directly, so update-data.mjs can import it.
if (import.meta.url === pathToFileURL(process.argv[1]).href) extract();
