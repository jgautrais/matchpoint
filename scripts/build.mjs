// Build the deployable site into dist/ (run by the Dockerfile; local dev serves
// the repo as-is). The only transform is cache-busting:
//
//   style.css → style.<hash>.css
//   src/      → src.<hash>/     (one hash over every module)
//
// nginx caches those versioned paths for a year (immutable), so a deploy must
// change their URLs. The modules import each other by relative path, so
// versioning only main.js would leave its imports stale: moving the whole
// folder keeps every import valid and renames them all at once. Fonts and data
// stay where they are — fetch() resolves against the page, not the module.
//
// Usage: node scripts/build.mjs

import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(import.meta.url), "../..");
const DIST = path.join(ROOT, "dist");

const hash = (...contents) => {
  const h = createHash("sha1");
  contents.forEach((c) => h.update(c));
  return h.digest("hex").slice(0, 10);
};

// Swap one exact attribute value in index.html; fail if it isn't there, so a
// renamed entry point can't silently ship unversioned.
function replaceRef(html, from, to) {
  if (!html.includes(`"${from}"`)) throw new Error(`index.html has no "${from}" reference`);
  return html.replaceAll(`"${from}"`, `"${to}"`);
}

async function build() {
  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST);

  // Static files served under their own names.
  await cp(path.join(ROOT, "favicon.svg"), path.join(DIST, "favicon.svg"));
  await cp(path.join(ROOT, "fonts"), path.join(DIST, "fonts"), { recursive: true });
  await cp(path.join(ROOT, "data"), path.join(DIST, "data"), {
    recursive: true,
    filter: (src) => !/charting-.*\.csv$/.test(src), // raw MCP exports, never served
  });

  const css = await readFile(path.join(ROOT, "style.css"));
  const cssName = `style.${hash(css)}.css`;
  await writeFile(path.join(DIST, cssName), css);

  // Name + content of every module, in a stable order.
  const files = (await readdir(path.join(ROOT, "src"))).filter((f) => f.endsWith(".js")).sort();
  const sources = await Promise.all(files.map((f) => readFile(path.join(ROOT, "src", f))));
  const srcDir = `src.${hash(...files.flatMap((f, i) => [f, sources[i]]))}`;
  await mkdir(path.join(DIST, srcDir));
  await Promise.all(files.map((f, i) => writeFile(path.join(DIST, srcDir, f), sources[i])));

  let html = await readFile(path.join(ROOT, "index.html"), "utf8");
  html = replaceRef(html, "style.css", cssName);
  html = replaceRef(html, "src/main.js", `${srcDir}/main.js`);
  await writeFile(path.join(DIST, "index.html"), html);

  console.log(`dist/ built: ${cssName}, ${srcDir}/ (${files.length} modules)`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
