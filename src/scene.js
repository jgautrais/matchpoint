// scene.js = the core: a pure function
//   buildScene(rally, params, size, measure) -> Scene (array of primitives)
// Same (rally, params, size) always yields the same scene. No globals, no DOM,
// no ctx, no randomness — all variation comes from the inputs. Backends
// (backendCanvas, backendSvg) turn the scene into pixels or SVG; this file owns
// ALL the layout, projection and typography math.

import { PALETTES, SHOT_LEGEND } from "./params.js";
import { font, rect, line, polygon, circle, text, group } from "./primitives.js";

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

// Trick shots (tweeners, between-the-legs) are drawn as an EXCITED squiggle
// riding on a gentle arc — it should read as "did that just happen?!", not a
// lazy wave. The oscillation chirps: it starts as a tight controlled flick at
// the contact (`loopsStart`) and accelerates into the landing (`loopsEnd`),
// while the swing swells toward the end (`bias`) so the line bursts open as the
// ball arrives. Peak sideways amplitude is `wiggle` (a fraction of the court
// width); the base bend is `arc`. Both the arc and the wiggle scale with the
// curvature control, so at curve = 0 a trick shot is straight like every other.
const TRICK = { arc: 0.18, wiggle: 0.075, loopsStart: 1.1, loopsEnd: 4.0, bias: 0.7 };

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

// Build the full scene for a rally. Returns a flat array of primitives in
// logical poster coordinates (0..size.w by 0..size.h).
export function buildScene(rally, params, size, measure) {
  const palette = PALETTES[params.palette] || PALETTES.clay;
  const court = computeCourtRect(size, params.showTypography);
  const scene = [];

  scene.push(rect({ x: 0, y: 0, w: size.w, h: size.h, fill: palette.bg }));
  if (params.showCourt) pushCourt(scene, court, palette);
  pushShots(scene, rally, params, court, palette);
  if (params.showNumbers) pushShotNumbers(scene, rally, court, size, palette, measure);
  if (params.showTypography) pushTypography(scene, rally, size, palette, measure);
  if (params.showLegend) pushLegend(scene, rally, size, court, params, palette, measure);

  return scene;
}

// Emit a text primitive with its baseline resolved to the ALPHABETIC baseline
// using real font metrics. SVG's dominant-baseline and canvas's non-alphabetic
// baselines are unevenly honored across renderers — native SVG viewers ignore
// dominant-baseline entirely, which slides labels off the swatches. Baking the
// offset into y keeps every backend on the one baseline everyone supports.
function addText(scene, { x, y, content, font: f, fill, align = "left", baseline = "top" }, measure) {
  const m = measure(content, f);
  let ay = y;
  if (baseline === "top") ay = y + m.ascent;
  else if (baseline === "middle") ay = y + (m.ascent - m.descent) / 2;
  else if (baseline === "bottom") ay = y - m.descent;
  scene.push(text({ x, y: ay, content, font: f, fill, align, baseline: "alphabetic" }));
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

// Map normalized court coords (cx, cy in [0,1]) to logical poster pixels.
function project(court, cx, cy) {
  return { x: court.x + cx * court.w, y: court.y + cy * court.h };
}

// --- court ----------------------------------------------------------------

// court = the singles rect (shot projection space). Alleys, service boxes and
// the net are derived from regulation proportions and emitted around it.
function pushCourt(scene, court, palette) {
  const alley = court.w * ALLEY_FRAC;
  const left = court.x; // singles sideline (left)
  const right = court.x + court.w; // singles sideline (right)
  const dLeft = left - alley; // doubles sideline (left)
  const dRight = right + alley; // doubles sideline (right)
  const cx = court.x + court.w / 2; // center line x
  const sNear = court.y + court.h * SERVICE_FRAC; // near service line
  const sFar = court.y + court.h * (1 - SERVICE_FRAC); // far service line

  // Playing surface: fill the full doubles footprint.
  scene.push(rect({ x: dLeft, y: court.y, w: dRight - dLeft, h: court.h, fill: palette.court, opacity: 0.5 }));

  const major = Math.max(1, court.w * 0.006);
  const seg = (x1, y1, x2, y2) =>
    scene.push(line({ x1, y1, x2, y2, stroke: palette.ink, strokeWidth: major, opacity: 0.4 }));

  // Doubles boundary + baselines.
  scene.push(rect({ x: dLeft, y: court.y, w: dRight - dLeft, h: court.h, stroke: palette.ink, strokeWidth: major, opacity: 0.4 }));
  // Singles sidelines (run the full length).
  seg(left, court.y, left, court.y + court.h);
  seg(right, court.y, right, court.y + court.h);
  // Service lines (span the singles court only).
  seg(left, sNear, right, sNear);
  seg(left, sFar, right, sFar);
  // Center service line (between the two service lines).
  seg(cx, sNear, cx, sFar);
  // Center marks: short ticks bisecting each baseline.
  const mark = court.h * 0.02;
  seg(cx, court.y, cx, court.y + mark);
  seg(cx, court.y + court.h, cx, court.y + court.h - mark);

  pushNet(scene, { dLeft, dRight, netY: court.y + court.h / 2, court, major }, palette);
}

// The net: a meshed band spanning the court width (no overhang, no posts),
// kept flat and graphic — denser than the painted lines so it reads as a net.
function pushNet(scene, n, palette) {
  const { dLeft, dRight, netY, court, major } = n;
  const x1 = dLeft; // flush with the doubles sidelines
  const x2 = dRight;
  const band = court.h * 0.016; // half-height of the mesh band

  // Mesh: fine vertical + horizontal threads, clipped to the band.
  const threads = [];
  const thin = Math.max(0.5, court.w * 0.0012);
  const cols = 72;
  for (let i = 0; i <= cols; i++) {
    const x = x1 + ((x2 - x1) * i) / cols;
    threads.push(line({ x1: x, y1: netY - band, x2: x, y2: netY + band, stroke: palette.ink, strokeWidth: thin, opacity: 0.18 }));
  }
  for (let j = 1; j < 4; j++) {
    const y = netY - band + (band * 2 * j) / 4;
    threads.push(line({ x1, y1: y, x2, y2: y, stroke: palette.ink, strokeWidth: thin, opacity: 0.18 }));
  }
  scene.push(group({ clip: { x: x1, y: netY - band, w: x2 - x1, h: band * 2 }, children: threads }));

  // Top tape: the bright cord along the top of the net.
  scene.push(line({ x1, y1: netY - band, x2, y2: netY - band, stroke: palette.ink, strokeWidth: major * 1.1, opacity: 0.7 }));
  // Bottom edge, a touch lighter.
  scene.push(line({ x1, y1: netY + band, x2, y2: netY + band, stroke: palette.ink, strokeWidth: major * 0.7, opacity: 0.45 }));
}

// --- shots ----------------------------------------------------------------

// Emit every shot as an arc whose width encodes speed and whose color encodes
// the chosen mapping (shot type or player). All shots + markers share the
// params.opacity level.
function pushShots(scene, rally, params, court, palette) {
  const opacity = params.opacity;

  rally.shots.forEach((shot) => {
    const a = project(court, shot.from.x, shot.from.y);
    const b = project(court, shot.to.x, shot.to.y);
    const base = speedToWidth(shot.speed, params);
    const wStart = base * TAPER.start;
    const wEnd = base * TAPER.end;
    // Taper each stroke: thin at the contact point, wider at the landing, so
    // the hitting direction reads from the line itself. Trick shots take a
    // playful squiggle; every other shot a single tapered arc.
    const points = shot.type === "trick"
      ? trickArcPoints(a, b, court.w, params.curve, wStart, wEnd)
      : taperedArcPoints(a, b, (rally.arc[shot.type]?.arc ?? 0.1) * params.curve, court.w, wStart, wEnd);
    scene.push(polygon({ points, fill: colorForShot(shot, params, palette), opacity }));
  });

  pushServeMarker(scene, rally, params, court, palette, opacity);
  pushFinalMarker(scene, rally, params, court, palette, opacity);
}

// A FILLED ribbon whose half-width grows from wStart to wEnd, swept along a
// centerline sampled by `sampleAt(t) -> { x, y, tx, ty }` (point + tangent).
// A filled tapered outline keeps hard, flat ends — a stroke can't vary its
// width. Shared by the plain arc and the trick squiggle.
function ribbon(sampleAt, steps, wStart, wEnd) {
  const left = [];
  const right = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const { x, y, tx, ty } = sampleAt(t);
    const tl = Math.hypot(tx, ty) || 1;
    const half = (wStart + (wEnd - wStart) * t) / 2;
    left.push([x - (ty / tl) * half, y + (tx / tl) * half]);
    right.push([x + (ty / tl) * half, y - (tx / tl) * half]);
  }
  // Outline: down the left edge, back up the right edge.
  return left.concat(right.reverse());
}

// Quadratic-arc ribbon. The control point is offset perpendicular to the shot
// line by the archetype arc (lobs bend a lot, serves stay flat).
function taperedArcPoints(a, b, arc, scale, wStart, wEnd) {
  const { cx, cy } = controlPoint(a, b, arc * scale);
  return ribbon((t) => ({
    x: quad(a.x, cx, b.x, t),
    y: quad(a.y, cy, b.y, t),
    tx: quadDeriv(a.x, cx, b.x, t),
    ty: quadDeriv(a.y, cy, b.y, t),
  }), 24, wStart, wEnd);
}

// Trick-shot ribbon: the quadratic centerline plus a perpendicular wiggle that
// chirps (accelerates) and swells along the path, so the stroke snaps and
// bursts like the shot it depicts. sin(πt) still pins both ends to zero so the
// stroke meets its contact and landing points. Tangents are taken numerically
// — the chirp has no tidy closed-form derivative — and the step count is high
// so the tightest oscillations near the landing stay smooth.
function trickArcPoints(a, b, scale, curve, wStart, wEnd) {
  const { cx, cy } = controlPoint(a, b, TRICK.arc * scale * curve);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len; // unit perpendicular to the shot line
  const ny = dx / len;
  const amp = TRICK.wiggle * scale * curve;
  const span = TRICK.loopsEnd - TRICK.loopsStart;
  const center = (t) => {
    // Chirp phase: instantaneous frequency ramps loopsStart -> loopsEnd, so the
    // integral (number of turns by t) is loopsStart·t + span·t²/2.
    const turns = TRICK.loopsStart * t + span * t * t * 0.5;
    const swell = 1 - TRICK.bias + TRICK.bias * t; // bigger swings toward the landing
    const wig = Math.sin(turns * Math.PI * 2) * amp * swell * Math.sin(t * Math.PI);
    return { x: quad(a.x, cx, b.x, t) + nx * wig, y: quad(a.y, cy, b.y, t) + ny * wig };
  };
  return ribbon((t) => {
    const p0 = center(Math.max(0, t - 0.001));
    const p1 = center(Math.min(1, t + 0.001));
    const p = center(t);
    return { x: p.x, y: p.y, tx: p1.x - p0.x, ty: p1.y - p0.y };
  }, 96, wStart, wEnd);
}

// Control point for a quadratic arc between a and b, offset perpendicular to
// the line by `off` (positive bends to the line's left).
function controlPoint(a, b, off) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { cx: mx + (-dy / len) * off, cy: my + (dx / len) * off };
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
function pushServeMarker(scene, rally, params, court, palette, opacity) {
  const index = Math.max(0, rally.shots.findIndex((s) => s.type === "serve"));
  const shot = rally.shots[index];
  if (!shot) return;
  const p = project(court, shot.from.x, shot.from.y);
  const r = speedToWidth(shot.speed, params) * 1.1;
  scene.push(circle({ cx: p.x, cy: p.y, r, fill: colorForShot(shot, params, palette), opacity }));
}

// A diamond marks where a winning rally ended. On a fault there's no marker —
// the line simply dies on the net or past the lines, which reads as the error.
function pushFinalMarker(scene, rally, params, court, palette, opacity) {
  if (rally.outcome?.result === "error") return;
  const shot = rally.shots[rally.shots.length - 1];
  if (!shot) return;
  const p = project(court, shot.to.x, shot.to.y);
  const r = speedToWidth(shot.speed, params) * 1.5;
  const points = [
    [p.x, p.y - r],
    [p.x + r, p.y],
    [p.x, p.y + r],
    [p.x - r, p.y],
  ];
  scene.push(polygon({ points, fill: colorForShot(shot, params, palette), opacity }));
}

// Annotate each shot with its order (1, 2, 3 …) in a thin, high-contrast label
// placed just off the line at the CONTACT point (offset perpendicular to the
// shot), so the rally sequence reads from where each ball is struck.
function pushShotNumbers(scene, rally, court, size, palette, measure) {
  const numberFont = font(FONT_DISPLAY, 300, size.w * NUMBER_SIZE);
  const off = size.w * NUMBER_OFFSET;

  rally.shots.forEach((shot, i) => {
    const a = project(court, shot.from.x, shot.from.y);
    const b = project(court, shot.to.x, shot.to.y);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    addText(scene, {
      x: a.x + (-dy / len) * off,
      y: a.y + (dx / len) * off,
      content: String(i + 1),
      font: numberFont,
      fill: palette.ink,
      align: "center",
      baseline: "middle",
    }, measure);
  });
}

// One control: params.stroke is the fastest-shot width; slower shots taper to a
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

function pushTypography(scene, rally, size, palette, measure) {
  const unit = size.w * UNIT;
  const left = size.w * MARGIN;
  const top = size.h * MARGIN;
  const maxW = size.w * (1 - 2 * MARGIN);
  const meta = rally.meta;
  const { moment, detail } = splitMoment(meta);

  // Title: the moment (e.g. "MATCH POINT").
  addText(scene, {
    x: left, y: top, content: moment.toUpperCase(),
    font: font(FONT_DISPLAY, 700, unit * TYPO.title), fill: palette.ink,
  }, measure);

  // Players (winner bold), wrapped; returns the y of the last name line.
  const lastNameY = pushPlayers(scene, meta, left, top + unit * TYPO.titleToName, maxW, unit, palette, measure);

  // Tagline: event (tournament - year - round), game detail, shot count.
  const event = [meta.tournament, meta.year, meta.round].filter(Boolean).join(" - ");
  const parts = [event, detail, `${meta.count} SHOTS`].filter(Boolean);
  const taglineY = lastNameY + unit * (TYPO.nameLineH + TYPO.nameToTag);
  addText(scene, {
    x: left, y: taglineY, content: parts.join("  ·  ").toUpperCase(),
    font: font(FONT_MONO, 400, unit * TYPO.tagline), fill: palette.ink,
  }, measure);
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

// Emit the players word by word so long names wrap within the margins while
// keeping each name's weight. Returns the y of the last line. Uses the shared
// measurer for wrapping, so canvas and SVG break lines identically.
function pushPlayers(scene, meta, left, top, maxW, unit, palette, measure) {
  const fontSize = unit * TYPO.name;
  const lineH = unit * TYPO.nameLineH;
  let x = left;
  let y = top;
  playerTokens(meta).forEach((tok) => {
    const tokFont = font(FONT_DISPLAY, tok.weight, fontSize);
    const w = measure(tok.text, tokFont).width;
    const space = measure(" ", tokFont).width;
    if (x > left && x + w > left + maxW) {
      x = left;
      y += lineH;
    }
    addText(scene, { x, y, content: tok.text, font: tokFont, fill: palette.ink }, measure);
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

// Legend: a swatch + label per entry, matching whatever colorBy maps. Laid out
// as a column on the left, aligned to the page padding and to the court's
// baseline (the column's bottom row sits on it).
function pushLegend(scene, rally, size, court, params, palette, measure) {
  const items = params.colorBy === "player" ? playerLegend(rally, palette) : typeLegend(rally, palette);
  if (!items.length) return;

  const unit = size.w * UNIT;
  const left = size.w * MARGIN; // align with the page padding
  const sw = unit * TYPO.legendSwatch; // swatch size
  const rowH = unit * TYPO.legendRowH; // generous vertical space between entries
  const labelFont = font(FONT_DISPLAY, 600, unit * TYPO.legendLabel);
  // Stack the column so the bottom of the last swatch sits on the baseline.
  let y = court.y + court.h - sw / 2 - (items.length - 1) * rowH;

  items.forEach((item) => {
    scene.push(rect({ x: left, y: y - sw / 2, w: sw, h: sw, fill: item.color }));
    addText(scene, {
      x: left + sw + unit * 0.6, y, content: item.label,
      font: labelFont, fill: palette.ink, align: "left", baseline: "middle",
    }, measure);
    y += rowH;
  });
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
