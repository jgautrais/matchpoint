// render.js = the PROGRAM itself: a near-pure function
//   renderRally(ctx, rally, params, size)
// Same (rally, params, size) always draws the same poster. No globals,
// no DOM, no randomness here — all variation comes from the inputs.

import { PALETTES, SHOT_LEGEND } from "./params.js";

// Poster layout constants (fractions of the canvas). Gerstner-style margins.
const MARGIN = 0.09;
const HEADER_H = 0.14; // top band reserved for typography

// Type families (self-hosted, see @font-face in style.css). Same display face
// for the page and the poster; the mono face carries the detail line.
const FONT_DISPLAY = '"Space Grotesk", Arial, sans-serif';
const FONT_MONO = '"Space Mono", "Courier New", monospace';

// Stroke ribbon taper: half-width goes from CONTACT (thin) to LANDING (wide),
// as multiples of the speed-derived base width — this reads the shot direction.
const TAPER = { start: 0.6, end: 1.2 };

// Typography. UNIT is the base type size as a fraction of the poster width;
// TYPO sizes/spacings are multiples of UNIT. The shot-number sizes are direct
// fractions of the poster width.
const UNIT = 0.012;
const TYPO = {
  title: 4, // headline size
  titleToName: 5, // top → first player line
  name: 2.6, // player names
  nameLineH: 3.2, // wrapped-name line height
  nameToTag: 1.4, // gap below the names before the tagline
  tagline: 1.7, // event / detail / shot count
  legendLabel: 1.5,
  legendSwatch: 1.8,
  legendRowH: 3.2,
};
const NUMBER_SIZE = 0.018; // shot-number font
const NUMBER_OFFSET = 0.022; // ...how far off the line it sits

// Real ITF court dimensions (metres). The court rect that shots project into
// is the SINGLES playing area; everything else is derived from these so the
// proportions stay true to a regulation court.
const COURT_LENGTH = 23.77; // baseline to baseline
const SINGLES_WIDTH = 8.23;
const DOUBLES_WIDTH = 10.97;
const SERVICE_FROM_NET = 6.40; // net to service line

const COURT_RATIO = SINGLES_WIDTH / COURT_LENGTH; // for shot projection
const ALLEY_FRAC = (DOUBLES_WIDTH - SINGLES_WIDTH) / 2 / SINGLES_WIDTH; // alley / singles width
const SERVICE_FRAC = (COURT_LENGTH / 2 - SERVICE_FROM_NET) / COURT_LENGTH; // service line from baseline

export function renderRally(ctx, rally, params, size) {
  const palette = PALETTES[params.palette] || PALETTES.clay;
  const court = computeCourtRect(size, params.showTypography);

  paintBackground(ctx, size, palette);
  if (params.showCourt) drawCourt(ctx, court, palette);
  drawShots(ctx, rally, params, court, palette);
  if (params.showNumbers) drawShotNumbers(ctx, rally, court, size, palette);
  if (params.showTypography) drawTypography(ctx, rally, size, palette);
  if (params.showLegend) drawLegend(ctx, rally, size, court, params, palette);
}

// --- layout ---------------------------------------------------------------

// Fit the court inside the canvas below the header band. We size the full
// DOUBLES footprint (singles + both alleys) so the lateral lines never spill
// into the margins, then return the inner SINGLES rect that shots map into.
function computeCourtRect(size, withHeader) {
  const top = size.h * (withHeader ? MARGIN + HEADER_H : MARGIN);
  const bottom = size.h * (1 - MARGIN);
  const availH = bottom - top;
  const availW = size.w * (1 - 2 * MARGIN);

  const doublesRatio = COURT_RATIO * (1 + 2 * ALLEY_FRAC); // == DOUBLES_WIDTH / LENGTH
  let dw = availH * doublesRatio;
  let dh = availH;
  if (dw > availW) {
    dw = availW;
    dh = availW / doublesRatio;
  }
  const w = dw / (1 + 2 * ALLEY_FRAC); // singles width in px
  const x = (size.w - w) / 2;
  const y = top + (availH - dh) / 2;
  return { x, y, w, h: dh };
}

// Map normalized court coords (cx, cy in [0,1]) to canvas pixels.
function project(court, cx, cy) {
  return { x: court.x + cx * court.w, y: court.y + cy * court.h };
}

// --- painting -------------------------------------------------------------

function paintBackground(ctx, size, palette) {
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, size.w, size.h);
}

// court = the singles rect (shot projection space). Alleys, service boxes and
// the net are derived from regulation proportions and drawn around it.
function drawCourt(ctx, court, palette) {
  const alley = court.w * ALLEY_FRAC;
  const left = court.x; // singles sideline (left)
  const right = court.x + court.w; // singles sideline (right)
  const dLeft = left - alley; // doubles sideline (left)
  const dRight = right + alley; // doubles sideline (right)
  const cx = court.x + court.w / 2; // center line x
  const sNear = court.y + court.h * SERVICE_FRAC; // near service line
  const sFar = court.y + court.h * (1 - SERVICE_FRAC); // far service line
  const netY = court.y + court.h / 2;

  ctx.save();

  // Playing surface: fill the full doubles footprint.
  ctx.fillStyle = palette.court;
  ctx.globalAlpha = 0.5;
  ctx.fillRect(dLeft, court.y, dRight - dLeft, court.h);
  ctx.globalAlpha = 1;

  ctx.strokeStyle = palette.ink;
  ctx.globalAlpha = 0.4;
  const major = Math.max(1, court.w * 0.006);
  ctx.lineWidth = major;

  // Doubles boundary + baselines.
  ctx.strokeRect(dLeft, court.y, dRight - dLeft, court.h);
  // Singles sidelines (run the full length).
  line(ctx, left, court.y, left, court.y + court.h);
  line(ctx, right, court.y, right, court.y + court.h);
  // Service lines (span the singles court only).
  line(ctx, left, sNear, right, sNear);
  line(ctx, left, sFar, right, sFar);
  // Center service line (between the two service lines).
  line(ctx, cx, sNear, cx, sFar);
  // Center marks: short ticks bisecting each baseline.
  const mark = court.h * 0.02;
  line(ctx, cx, court.y, cx, court.y + mark);
  line(ctx, cx, court.y + court.h, cx, court.y + court.h - mark);

  drawNet(ctx, { dLeft, dRight, netY, alley, court, major }, palette);
  ctx.restore();
}

// The net: a meshed band spanning the court width (no overhang, no posts),
// kept flat and graphic — denser than the painted lines so it reads as a net.
function drawNet(ctx, n, palette) {
  const { dLeft, dRight, netY, court, major } = n;
  const x1 = dLeft; // flush with the doubles sidelines
  const x2 = dRight;
  const band = court.h * 0.016; // half-height of the mesh band

  ctx.save();
  ctx.strokeStyle = palette.ink;

  // Mesh: fine vertical + horizontal threads, clipped to the band.
  ctx.save();
  ctx.beginPath();
  ctx.rect(x1, netY - band, x2 - x1, band * 2);
  ctx.clip();
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = Math.max(0.5, court.w * 0.0012);
  const cols = 72;
  for (let i = 0; i <= cols; i++) {
    const x = x1 + ((x2 - x1) * i) / cols;
    line(ctx, x, netY - band, x, netY + band);
  }
  for (let j = 1; j < 4; j++) {
    const y = netY - band + (band * 2 * j) / 4;
    line(ctx, x1, y, x2, y);
  }
  ctx.restore();

  // Top tape: the bright cord along the top of the net.
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = major * 1.1;
  line(ctx, x1, netY - band, x2, netY - band);
  // Bottom edge, a touch lighter.
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = major * 0.7;
  line(ctx, x1, netY + band, x2, netY + band);
  ctx.restore();
}

// Draw every shot as an arc whose width encodes speed and whose color
// encodes the chosen mapping (shot type or player).
function drawShots(ctx, rally, params, court, palette) {
  ctx.save();
  ctx.globalAlpha = params.opacity;

  rally.shots.forEach((shot) => {
    const a = project(court, shot.from.x, shot.from.y);
    const b = project(court, shot.to.x, shot.to.y);
    const arc = (rally.arc[shot.type]?.arc ?? 0.1) * params.curve;
    const base = speedToWidth(shot.speed, params);
    // Taper each stroke: thin at the contact point, wider at the landing, so
    // the hitting direction reads from the line itself.
    drawTaperedArc(ctx, a, b, arc, court.w, base * TAPER.start, base * TAPER.end, colorForShot(shot, params, palette));
  });

  drawServeMarker(ctx, rally, params, court, palette);
  drawFinalMarker(ctx, rally, params, court, palette);
  ctx.restore();
}

// Quadratic arc drawn as a FILLED ribbon whose half-width grows from wStart (at
// a) to wEnd (at b). Control point is offset perpendicular to the shot line,
// scaled by the archetype arc (lobs bend a lot, serves stay flat). Filling a
// tapered outline keeps hard, flat ends — a stroke can't vary its width.
function drawTaperedArc(ctx, a, b, arc, scale, wStart, wEnd, color) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const off = arc * scale;
  const cx = mx + (-dy / len) * off; // control point
  const cy = my + (dx / len) * off;

  const STEPS = 24;
  const left = [];
  const right = [];
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS;
    const px = quad(a.x, cx, b.x, t);
    const py = quad(a.y, cy, b.y, t);
    const tx = quadDeriv(a.x, cx, b.x, t);
    const ty = quadDeriv(a.y, cy, b.y, t);
    const tl = Math.hypot(tx, ty) || 1;
    const half = (wStart + (wEnd - wStart) * t) / 2;
    left.push([px - (ty / tl) * half, py + (tx / tl) * half]);
    right.push([px + (ty / tl) * half, py - (tx / tl) * half]);
  }

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (let i = 1; i < left.length; i++) ctx.lineTo(left[i][0], left[i][1]);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
  ctx.fill();
}

// Quadratic Bézier value and derivative at t for control points p0, p1, p2.
function quad(p0, p1, p2, t) {
  const u = 1 - t;
  return u * u * p0 + 2 * u * t * p1 + t * t * p2;
}
function quadDeriv(p0, p1, p2, t) {
  return 2 * (1 - t) * (p1 - p0) + 2 * t * (p2 - p1);
}

// A single dot marks where the rally is served from, so the serve is
// identifiable on its own — no dot at every junction.
function drawServeMarker(ctx, rally, params, court, palette) {
  const index = Math.max(0, rally.shots.findIndex((s) => s.type === "serve"));
  const shot = rally.shots[index];
  if (!shot) return;
  const p = project(court, shot.from.x, shot.from.y);
  const r = speedToWidth(shot.speed, params) * 1.1;
  ctx.fillStyle = colorForShot(shot, params, palette);
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
}

// A diamond marks where a winning rally ended. On a fault there's no marker —
// the line simply dies on the net or past the lines, which reads as the error.
function drawFinalMarker(ctx, rally, params, court, palette) {
  if (rally.outcome?.result === "error") return;
  const shot = rally.shots[rally.shots.length - 1];
  if (!shot) return;
  const p = project(court, shot.to.x, shot.to.y);
  const r = speedToWidth(shot.speed, params) * 1.5;
  ctx.fillStyle = colorForShot(shot, params, palette);
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - r);
  ctx.lineTo(p.x + r, p.y);
  ctx.lineTo(p.x, p.y + r);
  ctx.lineTo(p.x - r, p.y);
  ctx.closePath();
  ctx.fill();
}

// Annotate each shot with its order (1, 2, 3 …) in a thin, high-contrast label
// placed just off the line at the CONTACT point (offset perpendicular to the
// shot), so the rally sequence reads from where each ball is struck.
function drawShotNumbers(ctx, rally, court, size, palette) {
  ctx.save();
  ctx.fillStyle = palette.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `300 ${size.w * NUMBER_SIZE}px ${FONT_DISPLAY}`;
  const off = size.w * NUMBER_OFFSET;

  rally.shots.forEach((shot, i) => {
    const a = project(court, shot.from.x, shot.from.y);
    const b = project(court, shot.to.x, shot.to.y);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    ctx.fillText(String(i + 1), a.x + (-dy / len) * off, a.y + (dx / len) * off);
  });
  ctx.restore();
}

// One knob: params.stroke is the fastest-shot width; slower shots taper to a
// quarter of it, so speed still reads through line weight.
function speedToWidth(speed, params) {
  return params.stroke * (0.25 + 0.75 * speed);
}

function colorForShot(shot, params, palette) {
  const strokes = palette.strokes;
  if (params.colorBy === "player") return strokes[shot.player % strokes.length];
  // "type": one color per shot archetype, taken from the palette so it
  // harmonizes with the surface.
  return palette.types[shot.type] ?? strokes[0];
}

// --- typography (the Gerstner grid header) --------------------------------

function drawTypography(ctx, rally, size, palette) {
  ctx.save();
  ctx.fillStyle = palette.ink;
  ctx.textBaseline = "top";
  const unit = size.w * UNIT;
  const left = size.w * MARGIN;
  const top = size.h * MARGIN;
  const maxW = size.w * (1 - 2 * MARGIN);
  const meta = rally.meta;
  const { moment, detail } = splitMoment(meta);

  // Title: the moment (e.g. "MATCH POINT").
  ctx.font = `700 ${unit * TYPO.title}px ${FONT_DISPLAY}`;
  ctx.fillText(moment.toUpperCase(), left, top);

  // Players (winner bold), wrapped; returns the y of the last name line.
  const lastNameY = drawPlayers(ctx, meta, left, top + unit * TYPO.titleToName, maxW, unit);

  // Tagline: event (tournament - year - round), game detail, shot count.
  ctx.font = `400 ${unit * TYPO.tagline}px ${FONT_MONO}`;
  const event = [meta.tournament, meta.year, meta.round].filter(Boolean).join(" - ");
  const parts = [event, detail, `${meta.count} SHOTS`].filter(Boolean);
  const taglineY = lastNameY + unit * (TYPO.nameLineH + TYPO.nameToTag);
  ctx.fillText(parts.join("  ·  ").toUpperCase(), left, taglineY);
  ctx.restore();
}

// Headline + tagline detail. The bundle's score is "Match point · 5-4" (moment
// then detail); a custom rally passes a plain score ("5-4") plus an explicit
// title. So an explicit title wins; else the part of score before "·"; else
// the default. The detail is the score's remainder, shown in the tagline.
function splitMoment(meta) {
  const hasMoment = (meta.score || "").includes(" · ");
  const moment = meta.title || (hasMoment ? meta.score.split(" · ")[0] : "Match point");
  const detail = hasMoment ? meta.score.split(" · ").slice(1).join(" · ") : meta.score || "";
  return { moment, detail };
}

// Draw the players word by word so long names wrap within the margins while
// keeping each name's weight. Returns the y of the last line.
function drawPlayers(ctx, meta, left, top, maxW, unit) {
  const fontSize = unit * TYPO.name;
  const lineH = unit * TYPO.nameLineH;
  let x = left;
  let y = top;
  playerTokens(meta).forEach((tok) => {
    ctx.font = `${tok.weight} ${fontSize}px ${FONT_DISPLAY}`;
    const w = ctx.measureText(tok.text).width;
    const space = ctx.measureText(" ").width;
    if (x > left && x + w > left + maxW) {
      x = left;
      y += lineH;
    }
    ctx.fillText(tok.text, x, y);
    x += w + space;
  });
  return y;
}

// Split "PLAYER A vs PLAYER B" into weighted words: the winner's name bold,
// the loser's lighter, "vs" neutral. Weight is unknown without a winner, so
// both names get a medium weight then.
function playerTokens(meta) {
  const win = meta.winner;
  const weightFor = (name) => (!win ? 500 : name === win ? 700 : 300);
  const tokens = [];
  for (const word of (meta.playerA || "").split(/\s+/)) tokens.push({ text: word, weight: weightFor(meta.playerA) });
  tokens.push({ text: "vs", weight: 400 });
  for (const word of (meta.playerB || "").split(/\s+/)) tokens.push({ text: word, weight: weightFor(meta.playerB) });
  return tokens;
}

// Legend: a swatch + label per entry, matching whatever colorBy maps. Laid
// out as a column on the left, aligned to the page padding and to the court's
// baseline (the column's bottom row sits on it).
function drawLegend(ctx, rally, size, court, params, palette) {
  const items = params.colorBy === "player" ? playerLegend(rally, palette) : typeLegend(rally, palette);
  if (!items.length) return;

  ctx.save();
  const unit = size.w * UNIT;
  const left = size.w * MARGIN; // align with the page padding
  const sw = unit * TYPO.legendSwatch; // swatch size
  const rowH = unit * TYPO.legendRowH; // generous vertical space between entries
  // Stack the column so the bottom of the last swatch sits on the baseline.
  let y = court.y + court.h - sw / 2 - (items.length - 1) * rowH;
  ctx.font = `600 ${unit * TYPO.legendLabel}px ${FONT_DISPLAY}`;
  ctx.textBaseline = "middle";

  items.forEach((item) => {
    ctx.fillStyle = item.color;
    ctx.fillRect(left, y - sw / 2, sw, sw);
    ctx.fillStyle = palette.ink;
    ctx.fillText(item.label, left + sw + unit * 0.6, y);
    y += rowH;
  });
  ctx.restore();
}

// Legend entries for colorBy === "type": one per shot archetype present.
function typeLegend(rally, palette) {
  const present = new Set(rally.shots.map((s) => s.type));
  return SHOT_LEGEND.filter((s) => present.has(s.type)).map((s) => ({
    color: palette.types[s.type],
    label: s.label.toUpperCase(),
  }));
}

// Legend entries for colorBy === "player": one per player who hit in the rally,
// labelled "FIRSTNAME L." and colored like their strokes.
function playerLegend(rally, palette) {
  const names = [rally.meta.playerA, rally.meta.playerB];
  const present = new Set(rally.shots.map((s) => s.player));
  return [0, 1]
    .filter((p) => present.has(p))
    .map((p) => ({ color: palette.strokes[p % palette.strokes.length], label: shortName(names[p]) }));
}

// "NOVAK DJOKOVIC" -> "NOVAK D." (first name + last-name initial).
function shortName(name) {
  const tokens = (name || "").trim().split(/\s+/);
  if (tokens.length < 2) return (tokens[0] || "").toUpperCase();
  return `${tokens[0]} ${tokens[tokens.length - 1][0]}.`.toUpperCase();
}

// --- tiny helper ----------------------------------------------------------

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
