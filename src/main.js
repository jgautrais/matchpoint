// main.js wires the pieces together: it loads the curated rally bundle, owns
// the mutable app state, and re-renders on any edit. "New rally" resamples the
// bundle; the custom-rally form builds one from a typed MCP code. renderRally
// stays deterministic.

import { renderRally } from "./render.js";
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

// The controls panel, kept so we can rebuild it when the palette auto-changes.
let controlsPanel = null;

// Export options, driven by the button groups in the Export section.
// scale multiplies the logical poster size for higher-definition output.
const exportOpts = { format: "png", scale: 2 };

async function boot() {
  const canvas = document.getElementById("poster");
  const ctx = setupHiDpi(canvas, POSTER);

  controlsPanel = document.getElementById("controls");
  buildControls(controlsPanel, CONTROL_SCHEMA, state.params, () => render(ctx));

  document.getElementById("shuffle").addEventListener("click", () => showNextRally(ctx));
  setupExport();
  setupRallyForm(ctx);
  setupMenuToggle();
  setupCodeReadout();

  // Custom fonts load async; canvas text metrics need them, so redraw once
  // they're ready (the first paint may use the fallback for a beat).
  if (document.fonts?.ready) document.fonts.ready.then(() => render(ctx));

  await loadBundle(ctx);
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
function setupRallyForm(ctx) {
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
      applySurfacePalette(ctx);
      render(ctx);
      animatePoster(ctx.canvas);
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
async function loadBundle(ctx) {
  try {
    const response = await fetch(BUNDLE_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.dataset = buildDataset(await response.json());
    showNextRally(ctx);
    setStatus(`${state.dataset.size} real rallies loaded — hit "New rally"`);
  } catch (err) {
    console.error("Failed to load rally bundle:", err);
    setStatus(`Could not load ${BUNDLE_URL}: ${err.message}`);
  }
}

// Draw the next random rally from the curated bundle.
function showNextRally(ctx) {
  if (!state.dataset) return;
  state.rally = state.dataset.pick();
  applySurfacePalette(ctx);
  render(ctx);
  animatePoster(ctx.canvas);
  showCode();
  setStatus(`${state.dataset.size} rallies loaded`); // overwrite any prior message
}

// Replay a soft fade-in on the canvas — a gentle transition between rallies.
// Only on rally changes, not on every parameter edit.
function animatePoster(canvas) {
  canvas.classList.remove("poster-anim");
  void canvas.offsetWidth; // force reflow so the animation restarts
  canvas.classList.add("poster-anim");
}

// Match the palette to the rally's court surface (clay/grass/hard), then
// rebuild the panel so the palette select reflects the auto-change. No-op when
// the surface is unknown or already selected.
function applySurfacePalette(ctx) {
  const surface = state.rally?.meta?.surface;
  if (!surface || !SURFACE_PALETTES.has(surface) || state.params.palette === surface) return;
  state.params.palette = surface;
  if (controlsPanel) buildControls(controlsPanel, CONTROL_SCHEMA, state.params, () => render(ctx));
}

// A param edit only re-renders — the rally is fixed real data.
function render(ctx) {
  if (state.rally) renderRally(ctx, state.rally, state.params, POSTER);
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

// Scale the canvas for crisp output on high-DPI screens while keeping the
// drawing code in logical poster coordinates.
function setupHiDpi(canvas, size) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = size.w * dpr;
  canvas.height = size.h * dpr;
  canvas.style.aspectRatio = `${size.w} / ${size.h}`;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  return ctx;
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

// Render the current rally to an offscreen canvas at the chosen scale (so print
// presets export at higher resolution) and download it as PNG or JPG.
function exportPoster() {
  if (!state.rally) return;
  const { format, scale } = exportOpts;

  const off = document.createElement("canvas");
  off.width = POSTER.w * scale;
  off.height = POSTER.h * scale;
  const ctx = off.getContext("2d");
  ctx.scale(scale, scale);
  renderRally(ctx, state.rally, state.params, POSTER);

  const isJpg = format === "jpg";
  const m = state.rally.meta;
  const slug = m ? `${m.playerA}-${m.playerB}`.toLowerCase().replace(/[^a-z0-9]+/g, "-") : "poster";
  const link = document.createElement("a");
  link.download = `match-point-${slug}.${isJpg ? "jpg" : "png"}`;
  link.href = off.toDataURL(isJpg ? "image/jpeg" : "image/png", isJpg ? 0.92 : undefined);
  link.click();
}

boot();
