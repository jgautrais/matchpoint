// params.js = the settings that shape each poster (declarative config).
// Change these and every poster updates without touching render logic.
// PALETTES and CONTROL_SCHEMA are pure data on purpose.

// Each palette carries its own per-shot-type colors (`types`), tuned to stay
// legible on that surface while still telling the six archetypes apart. The
// legend reads its swatches from the same map, so colors stay in sync.
export const PALETTES = {
  clay: {
    bg: "#c75b39", ink: "#020000", court: "#e09882",
    strokes: ["#fbe9d0", "#1c1208", "#7a2e16", "#f2a65a"],
    types: {
      serve: "#9b2900",
      forehand: "#3680c1",
      backhand: "#87c4fd",
      slice: "#00688a",
      lob: "#00b9af",
      volley: "#00746c",
      trick: "#856d50",
    },
  },
  grass: {
    bg: "#1f5c3d", ink: "#f4f4ec", court: "#2e7d52",
    strokes: ["#f4f4ec", "#d8e84a", "#0d2e1f", "#9bd4a8"],
    types: {
      serve: "#f4f1de", // cream
      forehand: "#ffd23f", // yellow
      backhand: "#ff6b6b", // coral
      slice: "#4ea8de", // sky blue
      lob: "#c77dff", // lavender
      volley: "#ff9f1c", // orange
      trick: "#ff5da2", // magenta
    },
  },
  hard: {
    bg: "#1b3a6b", ink: "#eef3fb", court: "#2f6fb0",
    strokes: ["#eef3fb", "#48c6ef", "#0a1c33", "#f6c244"],
    types: {
      serve: "#ffd23f", // yellow
      forehand: "#ff5d8f", // pink
      backhand: "#c1fba4", // lime
      slice: "#ff8c42", // orange
      lob: "#b388eb", // violet
      volley: "#48cae4", // cyan
      trick: "#80ffdb", // mint
    },
  },
  mono: {
    bg: "#0d0d0d", ink: "#f5f5f5", court: "#1a1a1a",
    strokes: ["#f5f5f5", "#9a9a9a", "#3a3a3a", "#ffffff"],
    types: {
      serve: "#f5f5f5", // white
      forehand: "#ff5555", // red
      backhand: "#5dade2", // blue
      slice: "#2ee6a6", // green
      lob: "#c39bd3", // purple
      volley: "#f7dc6f", // yellow
      trick: "#ff924c", // orange
    },
  },
  swiss: {
    bg: "#f3f1ea", ink: "#1a1a1a", court: "#e3e0d6",
    strokes: ["#1a1a1a", "#d62828", "#5a5a5a", "#1a1a1a"],
    types: {
      serve: "#1a1a1a", // black
      forehand: "#d62828", // red
      backhand: "#1d3557", // navy
      slice: "#2a9d8f", // teal
      lob: "#6a4c93", // purple
      volley: "#e07a00", // orange
      trick: "#118ab2", // blue
    },
  },
};

// Default settings. main.js mutates a copy of this.
export const DEFAULT_PARAMS = {
  palette: "clay",
  colorBy: "type", // "type" | "player"
  stroke: 10, // px width for the fastest shot; slower shots scale down from it
  curve: 0.7, // 0 = straight lines, 1 = full archetype arc
  opacity: 1,
  showCourt: true,
  showTypography: true,
  showLegend: true,
  showNumbers: false, // annotate each shot with its order
};

// Declarative UI schema -> controls.js builds the panel from this.
// Keeping it as data means controls.js can rebuild the panel from scratch.
export const CONTROL_SCHEMA = [
  { key: "palette", label: "Palette", type: "buttons", options: Object.keys(PALETTES), swatch: (name) => PALETTES[name] },
  { key: "colorBy", label: "Color by", type: "buttons", options: ["type", "player"] },
  { key: "stroke", label: "Stroke", type: "range", min: 2, max: 20, step: 0.5 },
  { key: "curve", label: "Curvature", type: "range", min: 0, max: 1, step: 0.05 },
  { key: "opacity", label: "Opacity", type: "range", min: 0.2, max: 1, step: 0.05 },
  { key: "showCourt", label: "Show court", type: "checkbox" },
  { key: "showLegend", label: "Show legend", type: "checkbox" },
  { key: "showTypography", label: "Show text", type: "checkbox" },
  { key: "showNumbers", label: "Number shots", type: "checkbox" },
];

// Shot archetypes and their legend labels. Order defines legend order. The
// color of each type is NOT fixed here — it comes from the active palette's
// `types` map so colors harmonize with the surface (see PALETTES above).
export const SHOT_LEGEND = [
  { type: "serve", label: "Serve" },
  { type: "forehand", label: "Forehand" },
  { type: "backhand", label: "Backhand" },
  { type: "slice", label: "Slice" },
  { type: "lob", label: "Lob" },
  { type: "volley", label: "Volley" },
  { type: "trick", label: "Trick" },
];
