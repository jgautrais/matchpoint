// search.js — free-text search over the rally bundle. One query string, e.g.
// "zverev 2024 rolland", narrows the bundle to rallies whose players,
// tournament, round, surface or year match EVERY word. No need to say which
// word is a player and which a tournament: each word just has to hit something.
//
// Matching per query word, best first: exact word, word prefix (so results
// update while typing), then — only if neither hits anything — a typo-tolerant
// match (1 edit from 4 letters, 2 from 7) so "sverev" finds ZVEREV and
// "rolland" finds ROLAND GARROS.
// Numbers only match the year, by prefix ("202" → the 2020s), and "2019-2022"
// is a year range. Pure: no DOM, no state beyond the index it builds.

// Common names that aren't spelled out in the data. Applied to the whole
// normalized query (multi-word keys first) before it's split into words.
// "r:" words only match the round, so "final" doesn't hit DAVIS CUP FINALS.
const ALIASES = [
  ["french open", "roland garros"],
  ["french", "roland garros"],
  ["rg", "roland garros"],
  ["ao", "australian open"],
  ["uso", "us open"],
  ["usopen", "us open"],
  ["wimby", "wimbledon"],
  ["final", "r:f"],
  ["semifinal", "r:sf"],
  ["semi", "r:sf"],
  ["sf", "r:sf"],
  ["quarterfinal", "r:qf"],
  ["quarter", "r:qf"],
  ["qf", "r:qf"],
];

// Score of one query word against one indexed word (0 = no match).
const SCORE = { exact: 3, prefix: 2, fuzzy: 1 };

// Build the search over the raw rallies.json entries. Returns run(query):
//   { matches: [entry index, …] best first, relaxed: [{ query, count }] }
// `relaxed` is only filled when nothing matches: the same query with one word
// dropped, for each drop that does find something — the "did you mean" offer.
export function createSearch(entries) {
  // Vocabulary: each distinct word → the entries containing it. Searching the
  // ~1,500 distinct words instead of every entry keeps the fuzzy pass cheap.
  const postings = new Map();
  const years = entries.map((e) => Number(e.year));
  entries.forEach((entry, i) => {
    const text = [...(entry.players || []), entry.tournament, entry.surface].join(" ");
    const words = [...normalize(text).split(" "), `r:${String(entry.round).toLowerCase()}`];
    for (const word of words) {
      if (!word) continue;
      if (!postings.has(word)) postings.set(word, new Set());
      postings.get(word).add(i);
    }
  });

  // Score every entry for one query word: Map(entry index → best score).
  function scoreWord(token) {
    const scores = new Map();
    const range = token.match(/^(\d{4})-(\d{4})$/);
    if (range || /^\d+$/.test(token)) {
      const [lo, hi] = range ? [Number(range[1]), Number(range[2])] : [null, null];
      years.forEach((y, i) => {
        if (range ? y >= Math.min(lo, hi) && y <= Math.max(lo, hi) : String(y).startsWith(token)) {
          scores.set(i, SCORE.exact);
        }
      });
      return scores;
    }
    // Typos are a fallback: a word spelled right somewhere ("nadal") doesn't
    // also pull in near-misses (NATALIA).
    for (const fuzzy of [false, true]) {
      for (const [word, ids] of postings) {
        const s = matchWord(token, word, fuzzy);
        if (!s) continue;
        for (const i of ids) if ((scores.get(i) ?? 0) < s) scores.set(i, s);
      }
      if (scores.size) break;
    }
    return scores;
  }

  // Entries matching every word, with their summed score.
  function matchAll(tokens) {
    let total = null;
    for (const token of tokens) {
      const scores = scoreWord(token);
      if (total === null) total = scores;
      else {
        for (const [i, s] of total) {
          if (scores.has(i)) total.set(i, s + scores.get(i));
          else total.delete(i);
        }
      }
      if (!total.size) break;
    }
    return total ?? new Map();
  }

  return function run(query) {
    const tokens = tokenize(query);
    if (!tokens.length) return { matches: [], relaxed: [] };

    const total = matchAll(tokens);
    // Best score first, then the most recent year.
    const matches = [...total.keys()].sort((a, b) => total.get(b) - total.get(a) || years[b] - years[a]);

    const relaxed = [];
    if (!matches.length && tokens.length > 1) {
      const words = rawWords(query);
      words.forEach((_, drop) => {
        const rest = words.filter((__, i) => i !== drop).join(" ");
        const count = matchAll(tokenize(rest)).size;
        if (count) relaxed.push({ query: rest, dropped: words[drop], count });
      });
      relaxed.sort((a, b) => b.count - a.count);
    }
    return { matches, relaxed };
  };
}

// Query → words to match, with aliases expanded.
function tokenize(query) {
  return rawWords(query)
    .map((w) => (/^\d{4}-\d{4}$/.test(w) ? w : normalize(w)))
    .join(" ")
    .replace(ALIAS_RE, (m) => ALIAS_MAP.get(m))
    .split(" ")
    .filter(Boolean);
}

const ALIAS_MAP = new Map(ALIASES);
const ALIAS_RE = new RegExp(`(?<=^| )(${ALIASES.map(([k]) => k).join("|")})(?= |$)`, "g");

// The query as the user typed it, split on spaces (kept for "relaxed" offers).
function rawWords(query) {
  return query.trim().split(/\s+/).filter(Boolean);
}

// Lowercase, strip accents, anything not a letter/digit becomes a space.
function normalize(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9:]+/g, " ")
    .trim();
}

function matchWord(token, word, fuzzy) {
  if (word === token) return SCORE.exact;
  if (word.startsWith(token)) return SCORE.prefix;
  if (!fuzzy || token.startsWith("r:") || word.startsWith("r:")) return 0; // rounds: exact only
  const allowed = token.length >= 7 ? 2 : token.length >= 4 ? 1 : 0;
  if (!allowed) return 0;
  // Compare against the whole word and against its start, so a misspelled
  // word still matches while it's being typed ("rolla" → roland).
  const d = Math.min(editDistance(token, word), editDistance(token, word.slice(0, token.length)));
  return d <= allowed ? SCORE.fuzzy : 0;
}

// Damerau–Levenshtein (optimal string alignment): insertions, deletions,
// substitutions and adjacent swaps each cost 1.
function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3; // beyond any allowed distance
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}
