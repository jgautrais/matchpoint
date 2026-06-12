// primitives.js = the SCENE SCHEMA: the small, declarative vocabulary that
// buildScene() emits and the backends (canvas, svg) consume. Every primitive
// carries coordinates in LOGICAL poster pixels (0..size.w by 0..size.h) so the
// backends only translate, never lay out. Opacity is absolute and per-primitive
// (no globalAlpha nesting), which keeps the scene order-independent to reason
// about.
//
// A Scene is a flat array of these nodes. The only nesting is `group`, used for
// clipping (the net mesh).
//
// @typedef {Object} Font   { family: string, weight: number|string, sizePx: number }
// @typedef {("left"|"center"|"right")} Align
// @typedef {("top"|"middle"|"bottom")} Baseline

// A font descriptor. Backends build their own font string / attributes from it.
export function font(family, weight, sizePx) {
  return { family, weight, sizePx };
}

// Axis-aligned rectangle. Fill and/or stroke are optional, mirroring canvas
// fillRect / strokeRect. strokeWidth only matters when stroke is set.
export function rect({ x, y, w, h, fill, stroke, strokeWidth, opacity }) {
  return { type: "rect", x, y, w, h, fill, stroke, strokeWidth, opacity };
}

// Straight segment from (x1,y1) to (x2,y2).
export function line({ x1, y1, x2, y2, stroke, strokeWidth, opacity }) {
  return { type: "line", x1, y1, x2, y2, stroke, strokeWidth, opacity };
}

// Filled closed polygon. points is an array of [x, y] pairs. Used for the
// tapered shot ribbons and the diamond final-marker.
export function polygon({ points, fill, opacity }) {
  return { type: "polygon", points, fill, opacity };
}

// Filled circle (serve marker).
export function circle({ cx, cy, r, fill, opacity }) {
  return { type: "circle", cx, cy, r, fill, opacity };
}

// A single run of text anchored at (x, y), with explicit align + baseline so
// backends can map to canvas textAlign/textBaseline or SVG text-anchor/
// dominant-baseline. Wrapping is resolved during layout: one `text` per line.
export function text({ x, y, content, font, fill, align, baseline, opacity }) {
  return { type: "text", x, y, content, font, fill, align: align || "left", baseline: baseline || "alphabetic", opacity };
}

// A container whose children share an optional rectangular clip (the net mesh
// is clipped to its band). No transforms — children keep absolute coordinates.
export function group({ clip, children, opacity }) {
  return { type: "group", clip, children, opacity };
}
