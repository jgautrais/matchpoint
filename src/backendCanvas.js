// backendCanvas.js = a dumb translator: paintToCanvas(ctx, scene) walks the
// scene and calls the Canvas 2D API. No layout knowledge lives here. Used as
// the rasterizer for PNG/JPG export (rendering an SVG with @font-face fonts to
// a canvas is unreliable, so we draw the scene directly instead).

import { canvasFont } from "./measureText.js";

// Map the scene's align/baseline names to canvas textAlign/textBaseline. They
// happen to match 1:1, but the table makes the contract explicit.
const ALIGN = { left: "left", center: "center", right: "right" };
const BASELINE = { top: "top", middle: "middle", bottom: "bottom", alphabetic: "alphabetic" };

export function paintToCanvas(ctx, scene) {
  scene.forEach((node) => paintNode(ctx, node));
}

function paintNode(ctx, node) {
  ctx.globalAlpha = node.opacity ?? 1;
  switch (node.type) {
    case "rect":
      if (node.fill) {
        ctx.fillStyle = node.fill;
        ctx.fillRect(node.x, node.y, node.w, node.h);
      }
      if (node.stroke) {
        ctx.strokeStyle = node.stroke;
        ctx.lineWidth = node.strokeWidth;
        ctx.strokeRect(node.x, node.y, node.w, node.h);
      }
      break;
    case "line":
      ctx.strokeStyle = node.stroke;
      ctx.lineWidth = node.strokeWidth;
      ctx.beginPath();
      ctx.moveTo(node.x1, node.y1);
      ctx.lineTo(node.x2, node.y2);
      ctx.stroke();
      break;
    case "polygon":
      ctx.fillStyle = node.fill;
      ctx.beginPath();
      node.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
      break;
    case "circle":
      ctx.fillStyle = node.fill;
      ctx.beginPath();
      ctx.arc(node.cx, node.cy, node.r, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "text":
      ctx.fillStyle = node.fill;
      ctx.font = canvasFont(node.font);
      ctx.textAlign = ALIGN[node.align];
      ctx.textBaseline = BASELINE[node.baseline];
      ctx.fillText(node.content, node.x, node.y);
      break;
    case "group":
      ctx.save();
      if (node.clip) {
        ctx.beginPath();
        ctx.rect(node.clip.x, node.clip.y, node.clip.w, node.clip.h);
        ctx.clip();
      }
      node.children.forEach((child) => paintNode(ctx, child));
      ctx.restore();
      break;
  }
}
