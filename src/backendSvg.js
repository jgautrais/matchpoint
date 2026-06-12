// backendSvg.js = a dumb translator: sceneToSvg(scene, size) walks the scene and
// returns a standalone SVG string. No layout knowledge lives here. Used for the
// on-screen preview (crisp at any size, selectable text) and the .svg download.
//
// Coordinates are the scene's logical poster pixels; the viewBox makes the SVG
// scale to whatever box CSS gives it — no devicePixelRatio juggling.

// align/baseline map to SVG's text-anchor / dominant-baseline. "top" -> the
// text's top edge sits on y (matching canvas textBaseline "top").
const ANCHOR = { left: "start", center: "middle", right: "end" };
const DOMINANT = { top: "text-before-edge", middle: "central", bottom: "text-after-edge" };

// extraDefs is optional markup injected at the top of <defs> — used by export to
// embed @font-face rules so the standalone file renders with the right fonts.
export function sceneToSvg(scene, size, extraDefs = "") {
  const ctx = { clipId: 0, defs: [] }; // mutable render context: clip ids + <defs>
  const body = scene.map((node) => svgNode(node, ctx)).join("");
  const defsContent = extraDefs + ctx.defs.join("");
  const defs = defsContent ? `<defs>${defsContent}</defs>` : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(size.w)} ${num(size.h)}" ` +
    `width="${num(size.w)}" height="${num(size.h)}" preserveAspectRatio="xMidYMid meet">` +
    defs +
    body +
    `</svg>`
  );
}

function svgNode(node, ctx) {
  const op = node.opacity != null && node.opacity !== 1 ? ` opacity="${node.opacity}"` : "";
  switch (node.type) {
    case "rect": {
      const fill = node.fill ? ` fill="${node.fill}"` : ` fill="none"`;
      const stroke = node.stroke ? ` stroke="${node.stroke}" stroke-width="${num(node.strokeWidth)}"` : "";
      return `<rect x="${num(node.x)}" y="${num(node.y)}" width="${num(node.w)}" height="${num(node.h)}"${fill}${stroke}${op}/>`;
    }
    case "line":
      return `<line x1="${num(node.x1)}" y1="${num(node.y1)}" x2="${num(node.x2)}" y2="${num(node.y2)}" stroke="${node.stroke}" stroke-width="${num(node.strokeWidth)}"${op}/>`;
    case "polygon":
      return `<polygon points="${node.points.map(([x, y]) => `${num(x)},${num(y)}`).join(" ")}" fill="${node.fill}"${op}/>`;
    case "circle":
      return `<circle cx="${num(node.cx)}" cy="${num(node.cy)}" r="${num(node.r)}" fill="${node.fill}"${op}/>`;
    case "text": {
      const f = node.font;
      // The scene resolves everything to the alphabetic baseline (the only one
      // native SVG viewers honor), so we emit no dominant-baseline for it.
      const baseline = node.baseline === "alphabetic" ? "" : ` dominant-baseline="${DOMINANT[node.baseline]}"`;
      return (
        `<text x="${num(node.x)}" y="${num(node.y)}" ` +
        `font-family="${attr(f.family)}" font-weight="${f.weight}" font-size="${num(f.sizePx)}" ` +
        `fill="${node.fill}" text-anchor="${ANCHOR[node.align]}"${baseline} ` +
        `xml:space="preserve"${op}>` +
        escape(node.content) +
        `</text>`
      );
    }
    case "group": {
      let clip = "";
      if (node.clip) {
        const id = `clip${ctx.clipId++}`;
        ctx.defs.push(`<clipPath id="${id}"><rect x="${num(node.clip.x)}" y="${num(node.clip.y)}" width="${num(node.clip.w)}" height="${num(node.clip.h)}"/></clipPath>`);
        clip = ` clip-path="url(#${id})"`;
      }
      const children = node.children.map((child) => svgNode(child, ctx)).join("");
      return `<g${clip}${op}>${children}</g>`;
    }
    default:
      return "";
  }
}

// Round to 2 decimals and drop trailing zeros to keep the document small.
function num(v) {
  return String(Math.round(v * 100) / 100);
}

// Escape text content for XML.
function escape(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Escape an attribute value (font-family carries embedded double quotes).
function attr(s) {
  return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}
