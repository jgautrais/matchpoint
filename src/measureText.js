// measureText.js = the one place text gets measured. Layout (player-name
// wrapping) must happen before primitives are emitted, but SVG can't measure
// text synchronously. So both backends share a single offscreen-canvas
// measurer: identical metrics, identical wrapping, regardless of output.
//
// IMPORTANT: metrics depend on loaded fonts. Callers must remeasure once
// document.fonts.ready resolves (main.js does), or the first pass uses the
// fallback face and wraps slightly differently.

// Build the canvas font shorthand from a Font descriptor ({family, weight,
// sizePx}). Kept here so the measurer and the canvas backend agree exactly.
export function canvasFont(f) {
  return `${f.weight} ${f.sizePx}px ${f.family}`;
}

// Create a measurer backed by a single hidden canvas context. Returns
// measure(content, font) -> { width, ascent, descent } in logical pixels.
// ascent/descent are font-level (the bounding box), so they're stable across
// strings and let the scene resolve any baseline to the alphabetic baseline.
export function createMeasurer() {
  const ctx = document.createElement("canvas").getContext("2d");
  return function measure(content, font) {
    ctx.font = canvasFont(font);
    const m = ctx.measureText(content);
    return {
      width: m.width,
      ascent: m.fontBoundingBoxAscent ?? font.sizePx * 0.8,
      descent: m.fontBoundingBoxDescent ?? font.sizePx * 0.2,
    };
  };
}
