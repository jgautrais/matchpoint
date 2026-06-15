// main.js wires the pieces together: it loads the curated rally bundle, owns
// the mutable app state, and re-renders on any edit. "New rally" resamples the
// bundle; the custom-rally form builds one from a typed MCP code.
//
// Rendering is a two-step pipeline: buildScene() produces a backend-agnostic
// list of primitives, then a backend draws it. The on-screen poster is SVG
// (crisp, scalable, selectable text); PNG/JPG export rasterizes the same scene
// through the canvas backend (reliable font rendering), and .svg export just
// serializes the SVG.

import { buildScene } from "./scene.js";
import { sceneToSvg } from "./backendSvg.js";
import { paintToCanvas } from "./backendCanvas.js";
import { embedFontFaces } from "./embedFonts.js";
import { createMeasurer } from "./measureText.js";
import { buildControls } from "./controls.js";
import { buildDataset, createRally } from "./dataLoader.js";
import { DEFAULT_PARAMS, CONTROL_SCHEMA } from "./params.js";

const POSTER = { w: 800, h: 1200 }; // logical 2:3 poster size
const BUNDLE_URL = "data/rallies.json"; // curated real rallies

// Palettes that double as court surfaces — used to auto-pick on rally load.
const SURFACE_PALETTES = new Set(["clay", "grass", "hard"]);

const state = {
  params: { ...DEFAULT_PARAMS },
  rally: null,
  // dataset.pick() returns a fresh random rally from the curated bundle.
  // Null until the bundle has loaded.
  dataset: null,
};

// The container that holds the inline <svg> poster, and the shared text
// measurer used for layout (player-name wrapping). Set once in boot().
let poster = null;
let measure = null;

// The controls panel, kept so we can rebuild it when the palette auto-changes.
let controlsPanel = null;

// Export options, driven by the button groups in the Export section.
// scale multiplies the logical poster size for higher-definition raster output.
const exportOpts = { format: "png", scale: 2 };

async function boot() {
  poster = document.getElementById("poster");
  measure = createMeasurer();

  controlsPanel = document.getElementById("controls");
  buildControls(controlsPanel, CONTROL_SCHEMA, state.params, draw, resetParams);

  document.getElementById("shuffle").addEventListener("click", showNextRally);
  setupExport();
  setupRallyForm();
  setupMenuToggle();
  setupCodeReadout();

  // Custom fonts load async; text measurement (name wrapping) needs them, so
  // redraw once they're ready — the first paint may wrap on the fallback face.
  if (document.fonts?.ready) document.fonts.ready.then(draw);

  await loadBundle();
}

// Mobile only: the Menu button slides the sidebar drawer in and out.
function setupMenuToggle() {
  const sidebar = document.querySelector(".sidebar");
  const toggle = document.getElementById("menuToggle");
  toggle.addEventListener("click", () => {
    const open = sidebar.classList.toggle("is-open");
    toggle.textContent = open ? "Close" : "Menu";
  });
}

// Close the mobile drawer (no-op on desktop, where it isn't open).
function closeMenu() {
  document.querySelector(".sidebar").classList.remove("is-open");
  document.getElementById("menuToggle").textContent = "Menu";
}

// A segmented button group: clicking a button makes it the only active one and
// reports its value. Shared by the export options and the rally form.
function setupToggleGroup(el, onSelect) {
  el.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-value]");
    if (!btn) return;
    el.querySelectorAll("button").forEach((b) => b.classList.toggle("is-active", b === btn));
    if (onSelect) onSelect(btn.dataset.value);
  });
}
function activeValue(el) {
  return el.querySelector(".is-active")?.dataset.value ?? null;
}

// Custom-rally modal: open it from the "Custom rally" button, close on the ×,
// the backdrop, or Escape. Submitting the form builds and draws the rally.
function setupRallyForm() {
  const modal = document.getElementById("mcpModal");
  const close = () => (modal.hidden = true);

  document.getElementById("customRally").addEventListener("click", () => (modal.hidden = false));
  document.getElementById("mcpClose").addEventListener("click", close);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) close();
  });

  const serverGroup = document.getElementById("f-server");
  const sideGroup = document.getElementById("f-side");
  setupToggleGroup(serverGroup);
  setupToggleGroup(sideGroup);

  document.getElementById("rallyForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const value = (id) => document.getElementById(id).value.trim();
    try {
      // No winner field: it's inferred from the rally sequence + outcome.
      state.rally = createRally({
        code: value("f-code"),
        server: Number(activeValue(serverGroup)),
        side: activeValue(sideGroup),
        meta: {
          playerA: value("f-playerA"),
          playerB: value("f-playerB"),
          title: value("f-title"),
          tournament: value("f-tournament"),
          year: value("f-year"),
          round: value("f-round"),
          score: value("f-score"),
        },
      });
      applySurfacePalette();
      draw();
      animatePoster();
      showCode();
      close();
      closeMenu(); // so the poster is visible right away on mobile
      setStatus("Custom rally drawn");
    } catch (err) {
      console.error("Could not draw the custom rally:", err);
      setStatus(err.message);
    }
  });
}

// Fetch the curated bundle and show a first random rally from it.
async function loadBundle() {
  try {
    const response = await fetch(BUNDLE_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.dataset = buildDataset(await response.json());
    showNextRally();
    setStatus(`${state.dataset.size} real rallies loaded — hit "New rally"`);
  } catch (err) {
    console.error("Failed to load rally bundle:", err);
    setStatus(`Could not load ${BUNDLE_URL}: ${err.message}`);
  }
}

// Draw the next random rally from the curated bundle.
function showNextRally() {
  if (!state.dataset) return;
  state.rally = state.dataset.pick();
  applySurfacePalette();
  draw();
  animatePoster();
  showCode();
  setStatus(`${state.dataset.size} rallies loaded`); // overwrite any prior message
}

// Replay a soft fade-in on the poster — a gentle transition between rallies.
// Only on rally changes, not on every parameter edit.
function animatePoster() {
  poster.classList.remove("poster-anim");
  void poster.offsetWidth; // force reflow so the animation restarts
  poster.classList.add("poster-anim");
}

// Match the palette to the rally's court surface (clay/grass/hard), then
// rebuild the panel so the palette select reflects the auto-change. No-op when
// the surface is unknown or already selected.
function applySurfacePalette() {
  const surface = state.rally?.meta?.surface;
  if (!surface || !SURFACE_PALETTES.has(surface) || state.params.palette === surface) return;
  state.params.palette = surface;
  if (controlsPanel) buildControls(controlsPanel, CONTROL_SCHEMA, state.params, draw, resetParams);
}

// Restore every setting to DEFAULT_PARAMS, rebuild the panel so the controls
// reflect the reset values, then redraw the current rally.
function resetParams() {
  state.params = { ...DEFAULT_PARAMS };
  buildControls(controlsPanel, CONTROL_SCHEMA, state.params, draw, resetParams);
  draw();
}

// Build the scene for the current rally + params and render it into the poster
// container as inline SVG. A param edit only redraws — the rally is fixed data.
function draw() {
  if (!state.rally) return;
  const scene = buildScene(state.rally, state.params, POSTER, measure);
  poster.innerHTML = sceneToSvg(scene, POSTER);
}

function setStatus(text) {
  document.getElementById("status").textContent = text;
}

// Show the MCP code of the rally currently on screen.
function showCode() {
  document.getElementById("code").textContent = state.rally?.code ?? "";
}

// The code chip: single click copies it to the clipboard (with confirmation),
// double click selects the whole string (the default would stop at "@"/"*").
function setupCodeReadout() {
  const el = document.getElementById("code");

  el.addEventListener("click", async () => {
    const code = state.rally?.code;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      flashCopyHint("MCP code copied to clipboard");
    } catch {
      flashCopyHint("Copy failed — double-click to select, then copy");
    }
  });

  el.addEventListener("dblclick", () => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
}

// Show a transient hint below the status, then fade it out after 3s.
let copyHintTimer = null;
function flashCopyHint(text) {
  const el = document.getElementById("copyHint");
  el.textContent = text;
  el.classList.add("is-visible");
  clearTimeout(copyHintTimer);
  copyHintTimer = setTimeout(() => el.classList.remove("is-visible"), 3000);
}

// Wire the Export section: each button group sets one option (format / scale),
// and the Download button renders + saves with the current choices.
function setupExport() {
  document.querySelectorAll(".export-group").forEach((group) => {
    const key = group.dataset.opt; // "format" | "scale"
    setupToggleGroup(group, (v) => {
      exportOpts[key] = key === "scale" ? Number(v) : v;
    });
  });
  document.getElementById("export").addEventListener("click", exportPoster);
}

// Download the current rally. SVG is serialized straight from the scene; PNG/JPG
// rasterize the same scene through the canvas backend at the chosen scale (so
// print presets export at higher resolution).
async function exportPoster() {
  if (!state.rally) return;
  const { format, scale } = exportOpts;
  const scene = buildScene(state.rally, state.params, POSTER, measure);

  if (format === "svg") {
    // Embed the fonts so the standalone file keeps the exact word positions —
    // they're measured from these fonts, so a fallback face would overlap them.
    const fontDefs = await embedFontFaces();
    const url = URL.createObjectURL(new Blob([sceneToSvg(scene, POSTER, fontDefs)], { type: "image/svg+xml" }));
    triggerDownload(url, "svg", () => URL.revokeObjectURL(url));
    return;
  }

  const off = document.createElement("canvas");
  off.width = POSTER.w * scale;
  off.height = POSTER.h * scale;
  const ctx = off.getContext("2d");
  ctx.scale(scale, scale);
  paintToCanvas(ctx, scene);

  const isJpg = format === "jpg";
  triggerDownload(off.toDataURL(isJpg ? "image/jpeg" : "image/png", isJpg ? 0.92 : undefined), isJpg ? "jpg" : "png");
}

// Build the filename from the players and click a temporary <a> to download.
function triggerDownload(href, ext, cleanup) {
  const m = state.rally.meta;
  const slug = m ? `${m.playerA}-${m.playerB}`.toLowerCase().replace(/[^a-z0-9]+/g, "-") : "poster";
  const link = document.createElement("a");
  link.download = `match-point-${slug}.${ext}`;
  link.href = href;
  link.click();
  // Defer cleanup: revoking the object URL too early can abort the download.
  if (cleanup) setTimeout(cleanup, 1000);
}

boot();
