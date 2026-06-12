// embedFonts.js = make exported .svg files self-contained. The poster positions
// each word using metrics measured from the real fonts; a standalone .svg with
// no fonts would render in a fallback face with different glyph widths, so the
// pre-placed words overlap. Embedding the fonts as base64 @font-face rules makes
// the file render identically anywhere it's opened.
//
// Only the faces the poster actually uses: Space Grotesk (variable 300–700) for
// the display text, Space Mono Regular for the tagline. Fetched same-origin and
// cached, so we encode them at most once per session.

const FONTS = [
  { family: "Space Grotesk", url: "fonts/SpaceGrotesk.woff2", weight: "300 700" },
  { family: "Space Mono", url: "fonts/SpaceMono-Regular.woff2", weight: "400" },
];

let cache = null;

// Returns a Promise of a <style> string with @font-face rules carrying the
// fonts inline as data URIs. Drop it into the SVG's <defs>.
export function embedFontFaces() {
  if (!cache) cache = build();
  return cache;
}

async function build() {
  const faces = await Promise.all(
    FONTS.map(async (f) => {
      const response = await fetch(f.url);
      if (!response.ok) throw new Error(`font ${f.url}: HTTP ${response.status}`);
      const b64 = toBase64(await response.arrayBuffer());
      return `@font-face{font-family:"${f.family}";src:url(data:font/woff2;base64,${b64}) format("woff2");font-weight:${f.weight};font-style:normal;}`;
    })
  );
  return `<style>${faces.join("")}</style>`;
}

// ArrayBuffer -> base64. Chunked so large buffers don't blow the call stack of
// String.fromCharCode(...spread).
function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}
