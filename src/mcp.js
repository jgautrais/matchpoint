// mcp.js — the Match Charting Project rally notation we read (a subset).
// Shared by the browser loader (src/dataLoader.js) and the build script
// (scripts/extract-rallies.mjs) so the two can never drift. Pure: no DOM, no
// imports, safe to use in the browser and in Node.

// Shot letters -> our archetypes. Every shot letter in the notation is mapped:
// an unmapped letter is dropped from the sequence, which not only loses the
// shot but shifts the player alternation for every shot after it (each token
// flips the hitter), corrupting attribution and the final marker. So even rare
// shots get a home.
export const MCP_TYPE = {
  f: "forehand", b: "backhand",
  r: "slice", s: "slice", u: "slice", y: "slice", // slices + drop shots
  v: "volley", z: "volley", // volleys
  h: "volley", i: "volley", // half-volleys
  j: "volley", k: "volley", // swinging volleys
  o: "volley", p: "volley", // overheads / smashes
  l: "lob", m: "lob",
  t: "trick", // tweeners, between-the-legs, behind-the-back — drawn as a squiggle
  q: "forehand", // unknown shot: keep it as a generic groundstroke so the count
                 // and the player alternation stay correct (q is rare)
};

// Drop-shot letters: still drawn as slices, but they land short.
const DROP_LETTERS = "uy";

// Outcome / depth / position markers we skip when reading the shot sequence.
const NOISE = "*#@nwxeg!+;^=/-";

const isServe = (ch) => ch >= "4" && ch <= "6";

// Tokenize a code like "6f1b3f2*" into its shot sequence. Each token is
// { type, dir (1|2|3), depthClass }. Serves carry dir 2 (placement varies
// little here). Outcome markers and noise are skipped.
export function tokenize(code) {
  const s = String(code);
  const tokens = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i].toLowerCase();
    if (NOISE.includes(ch)) continue;
    if (isServe(ch)) {
      tokens.push({ type: "serve", dir: 2, depthClass: "normal" });
      continue;
    }
    const type = MCP_TYPE[ch];
    if (!type) continue;
    const next = s[i + 1];
    const dir = next >= "1" && next <= "3" ? Number(next) : 2;
    tokens.push({ type, dir, depthClass: depthClassFor(ch, type) });
  }
  return tokens;
}

// Number of shots a code represents (serves + groundstrokes) — exactly the
// tokens the renderer will draw, so a stored count matches what's shown.
export function countShots(code) {
  return tokenize(code).length;
}

// Depth bucket for where the ball lands: lobs deep, drop shots short, rest grow
// with the rally. Pure function of the shot letter + archetype.
export function depthClassFor(letter, type) {
  if (type === "lob") return "deep";
  if (DROP_LETTERS.includes(letter)) return "drop";
  return "normal";
}

// Read the trailing markers: "*" winner, "@" unforced / "#" forced error, with
// an optional location before it — n net, w wide, d deep (long), x wide+long.
export function parseOutcome(code) {
  const m = String(code).match(/([nwdx])?\s*([*@#])\s*$/i);
  if (!m) return { result: "in", miss: null };
  if (m[2] === "*") return { result: "winner", miss: null };
  const loc = (m[1] || "").toLowerCase();
  const miss = loc === "w" ? "wide" : loc === "d" ? "long" : loc === "x" ? "wide-long" : "net";
  return { result: "error", miss };
}
