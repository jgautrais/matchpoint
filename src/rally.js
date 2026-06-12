// Rally = the data the renderer consumes.
// A rally is a sequence of shots in NORMALIZED court space:
//   x in [0, 1] across the court width, y in [0, 1] along the length.
//   Net is at y = 0.5. Player 0 defends y < 0.5, player 1 defends y > 0.5.
//
// All rallies are real points from the Match Charting Project, reconstructed
// from their MCP notation by dataLoader.js. This file only holds the shot
// archetypes and the constructor that gives every rally the exact shape the
// renderer understands.

// Shot archetypes drive speed range and trajectory arc.
const SHOT_TYPES = {
  serve: { speedMin: 0.85, speedMax: 1.0, arc: 0.05 },
  forehand: { speedMin: 0.55, speedMax: 0.9, arc: 0.12 },
  backhand: { speedMin: 0.5, speedMax: 0.85, arc: 0.12 },
  slice: { speedMin: 0.35, speedMax: 0.6, arc: 0.04 },
  lob: { speedMin: 0.25, speedMax: 0.45, arc: 0.55 },
  volley: { speedMin: 0.6, speedMax: 0.95, arc: 0.06 },
  // Trick shots get their own playful trajectory (a squiggle in the renderer);
  // arc here seeds the gentle base bend the wiggle rides on.
  trick: { speedMin: 0.4, speedMax: 0.7, arc: 0.18 },
};

// Public constructor: turn any shot list + metadata into a renderable rally.
// The data loader feeds every rally through here so they all flow through the
// exact same shape the renderer already understands.
export function composeRally(shots, meta = {}) {
  const upper = (s) => String(s ?? "").toUpperCase();
  return {
    shots,
    arc: SHOT_TYPES,
    meta: {
      // Player names always render uppercase, whatever case was provided.
      playerA: upper(meta.playerA || "Player A"),
      playerB: upper(meta.playerB || "Player B"),
      winner: upper(meta.winner),
      title: meta.title ?? "", // headline; defaults to "Match point" at render
      score: meta.score ?? "", // game detail shown in the tagline
      tournament: meta.tournament ?? "",
      year: meta.year ?? "",
      round: meta.round ?? "",
      surface: meta.surface ?? "",
      source: meta.source ?? "mcp",
      count: shots.length,
    },
  };
}

export { SHOT_TYPES };
