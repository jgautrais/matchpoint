// dataLoader.js turns Match Charting Project rally notation into a rally the
// renderer already understands. Two entry points, one output shape:
//
//   buildDataset(entries) — the curated data/rallies.json bundle → a
//                           resamplable collection { pick(), show(i),
//                           setPool(indices), size }.
//   createRally({ code, server, meta }) — one rally from typed form input.
//
// Court geometry is reconstructed deterministically from the code (lateral
// position from the direction digit, depth from rally progression, a fixed
// per-shot wobble so repeats don't overlap). No RNG, no seed: the same code
// always yields the same rally. Everything converges on composeRally().

import { composeRally, SHOT_TYPES } from "./rally.js";
import { tokenize, parseOutcome } from "./mcp.js";

// Direction digit -> lateral target on the receiving side (x in [0,1]).
// MCP: 1 = to the right, 2 = middle, 3 = to the left.
const MCP_DIR_X = { 1: 0.78, 2: 0.5, 3: 0.22 };

// Court-geometry tunables, in normalized coords (net at y = 0.5, the court
// spans [0,1] on both axes). Grouped here so the rally's look can be adjusted
// in one place. "depth" = how far past the net the ball lands.
const GEO = {
  margin: 0.05, // keep points this far inside the court edges
  netClearance: 0.05, // a ball always lands at least this far past the net
  landingBase: 0.08, // landing depth at the rally's start...
  landingGrowth: 0.32, // ...growing by this much over the whole rally
  lobBoost: 0.18, // lobs land deeper
  lobMaxDepth: 0.46,
  dropDepth: 0.04, // drop shots die just past the net
  landingJitter: 0.1, // depth wobble (groundstrokes)
  dropJitter: 0.04, // ...much less for drop shots
  lateralJitter: 0.08, // landing x wobble
  contactDepth: 0.12, // a hitter meets the ball this far from their baseline
  contactPull: 0.25, // ...pulled this fraction toward the bounce
  contactJitter: 0.06, // contact x wobble
  serveBaseline: 0.02, // the serve starts right at the back of the court
  serveOriginOffset: 0.1, // ...this far beside the center mark (deuce/ad side)
  serveTargetX: 0.18, // serve lands this far off-center, cross-court
  serveBoxDepth: 0.13, // ...and this far past the net (in the service box)
  speedFloor: 0.4, // slowest shot is this fraction into its speed range
  speedRange: 0.6, // ...spanning this much of it
};

// Where a missed ball ends up, as offsets past the lines (singles court is
// [0,1], doubles lines near ±0.166, so these clearly read as "out").
const MISS = {
  wideOut: 0.24, // past the doubles sideline
  longDown: 0.08, // past the bottom baseline
  longUp: 0.06, // ...less past the top one, to clear the header band
};

// --- curated bundle -------------------------------------------------------

// Wrap the committed rallies.json array in a collection whose pick() returns
// a fresh random real rally. "New rally" in the UI just calls pick() again.
//
// pick() draws from the current pool — the whole bundle, or the search
// results set with setPool(). It walks a shuffled copy of the pool so a small
// pool (say 4 search results) shows each rally once before any repeats.
export function buildDataset(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error("rallies.json is empty or malformed.");
  }
  const all = entries.map((_, i) => i);
  let pool = all;
  let queue = [];
  let last = -1; // index on screen, so a reshuffle never repeats it right away

  const show = (i) => {
    last = i;
    return rallyFromEntry(entries[i]);
  };
  const pick = () => {
    if (!queue.length) queue = shuffle(pool.filter((i) => i !== last || pool.length === 1));
    return show(queue.pop());
  };
  // Restrict pick() to these entry indices; null goes back to the whole bundle.
  const setPool = (indices) => {
    pool = indices ?? all;
    queue = [];
  };

  return {
    pick,
    show, // one specific entry, e.g. a clicked search result
    setPool,
    entries,
    size: entries.length,
    get poolSize() {
      return pool.length;
    },
  };
}

// Fisher–Yates on a copy.
function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// One bundle entry already carries player names, winner and a context label,
// so we only need to rebuild the geometry from its code.
function rallyFromEntry(entry) {
  return rallyFromMcp({
    code: entry.code,
    server: entry.server,
    meta: {
      playerA: entry.players?.[0],
      playerB: entry.players?.[1],
      winner: entry.winner,
      score: entry.context,
      tournament: entry.tournament,
      year: entry.year,
      round: entry.round,
      surface: entry.surface,
    },
    side: entry.side,
  });
}

// --- custom rally from form input -----------------------------------------

// Build one rally from the form: a required rally code plus optional server
// (0 = top, 1 = bottom) and meta labels.
export function createRally({ code, server, side, meta }) {
  if (typeof code !== "string" || !code.trim()) {
    throw new Error("A rally code is required (e.g. 6f1b3f2*).");
  }
  return rallyFromMcp({ code: code.trim(), server, side, meta: meta || {} });
}

// --- MCP code → rally ------------------------------------------------------

// Turn a parsed code into a rally. The ball's LANDING comes from the direction
// digit (lateral) and a depth that grows as the rally builds; the hitter's
// CONTACT point is computed separately so a player hits from their own end of
// the court, not from where the ball bounced.
function rallyFromMcp(data) {
  const seq = tokenize(data.code);
  if (!seq.length) seq.push({ type: "serve", dir: 2, depthClass: "normal" });
  const server = data.server === 1 ? 1 : 0;
  const side = data.side === "ad" ? "ad" : "deuce"; // default deuce
  const outcome = parseOutcome(data.code);

  const shots = [];
  let hitter = server;
  let landing = null; // where the previous ball bounced (in this hitter's court)

  seq.forEach((tok, i) => {
    const type = i === 0 ? "serve" : tok.type;
    // The serve stands by the center mark on the deuce/ad side and goes
    // cross-court into the service box; later shots use the rally geometry.
    const from = i === 0 ? serveFrom(server, side) : contactPoint(hitter, landing);
    const to = i === 0 ? serveTarget(server, side) : mcpTarget(hitter, MCP_DIR_X[tok.dir], i, seq.length, tok.depthClass);
    shots.push(makeMcpShot(hitter, from, to, type, i));
    landing = to;
    hitter = hitter === 0 ? 1 : 0;
  });

  // If the point ended on an error, send the last ball to where it actually
  // missed — into the net, wide, or long — so the poster shows the fault.
  if (outcome.result === "error" && shots.length) {
    const last = shots[shots.length - 1];
    last.to = missLanding(last, outcome.miss);
  }

  // The CSV bundle gives the winner explicitly (PtWinner). When it isn't
  // provided — e.g. the custom-rally form — infer it from the sequence: the
  // last hitter won on a winner, or made the error (so the other player won).
  const meta = { ...data.meta, source: "mcp" };
  if (!meta.winner && shots.length) {
    const lastHitter = shots[shots.length - 1].player;
    const winnerIndex = outcome.result === "error" ? 1 - lastHitter : lastHitter;
    meta.winner = winnerIndex === 0 ? meta.playerA : meta.playerB;
  }

  const rally = composeRally(shots, meta);
  rally.outcome = outcome;
  rally.code = data.code; // the MCP code this rally was built from
  return rally;
}

// Landing point of a shot: lateral from the direction digit, depth from the
// rally progression and the shot's depth class.
function mcpTarget(hitter, dirX, index, total, depthClass) {
  let depth = GEO.landingBase + (index / Math.max(1, total)) * GEO.landingGrowth;
  if (depthClass === "deep") depth = Math.min(GEO.lobMaxDepth, depth + GEO.lobBoost);
  else if (depthClass === "drop") depth = GEO.dropDepth;

  const jitter = depthClass === "drop" ? GEO.dropJitter : GEO.landingJitter;
  const past = GEO.netClearance + depth; // distance past the net, on the far side
  const y = hitter === 0 ? 0.5 + past + wobble(index) * jitter : 0.5 - past - wobble(index) * jitter;
  const x = dirX + (wobble(index + 50) - 0.5) * GEO.lateralJitter;
  return { x: clampToCourt(x), y: clampToCourt(y) };
}

// Where the hitter actually strikes the ball: they slide laterally onto the
// incoming ball but stay near their own baseline, only slightly pulled toward
// the bounce. Keeps each stroke a full-court trace, not one starting at the
// previous bounce point.
function contactPoint(hitter, landing) {
  const baseY = hitter === 0 ? GEO.contactDepth : 1 - GEO.contactDepth;
  const y = baseY + (landing.y - baseY) * GEO.contactPull;
  const x = landing.x + (wobble(hitter * 7 + 13) - 0.5) * GEO.contactJitter;
  return { x: clampToCourt(x), y: clampToCourt(y) };
}

// Where a missed ball ends up, based on the error location (see MISS).
function missLanding(shot, miss) {
  const towardBottom = shot.player === 0; // player 0 hits toward y = 1
  const { x, y } = shot.to;
  const wideX = x >= 0.5 ? 1 + MISS.wideOut : -MISS.wideOut;
  const longY = towardBottom ? 1 + MISS.longDown : -MISS.longUp;
  if (miss === "wide") return { x: wideX, y };
  if (miss === "long") return { x, y: longY };
  if (miss === "wide-long") return { x: wideX, y: longY };
  return { x, y: 0.5 }; // net (default for an error with no location)
}

function makeMcpShot(player, from, to, type, index) {
  const spec = SHOT_TYPES[type];
  const t = GEO.speedFloor + wobble(index + 99) * GEO.speedRange;
  const speed = spec.speedMin + (spec.speedMax - spec.speedMin) * t;
  return { player, from, to, type, speed };
}

// The server stands just beside the center mark, on their deuce (right) or ad
// (left) side. Player 0 defends the top and faces down, so their right is
// screen-left; player 1's right is screen-right — hence the per-player sign.
function serveFrom(server, side) {
  const rightSign = server === 1 ? 1 : -1; // direction of the server's right, in x
  const sideSign = side === "ad" ? -rightSign : rightSign;
  const x = 0.5 + sideSign * GEO.serveOriginOffset;
  return { x, y: server === 0 ? GEO.serveBaseline : 1 - GEO.serveBaseline };
}

// The serve lands cross-court in the receiver's service box (opposite x side,
// just past the net on the receiver's half).
function serveTarget(server, side) {
  const rightSign = server === 1 ? 1 : -1;
  const sideSign = side === "ad" ? -rightSign : rightSign;
  const x = 0.5 - sideSign * GEO.serveTargetX; // cross-court
  const y = server === 0 ? 0.5 + GEO.serveBoxDepth : 0.5 - GEO.serveBoxDepth;
  return { x, y };
}

// Deterministic pseudo-noise in [0, 1) from an integer. Pure function of the
// shot index: gives each rally a lively-but-fixed look without any RNG state.
function wobble(i) {
  const x = Math.sin(i * 127.1 + 0.5) * 43758.5453;
  return x - Math.floor(x);
}

function clampToCourt(v) {
  return Math.max(GEO.margin, Math.min(1 - GEO.margin, v));
}
