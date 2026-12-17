// update-data.mjs — refresh the rally bundle from the latest Match Charting
// Project release. Run by hand whenever upstream publishes ("thru <date>"
// commits land a few times a year):
//
//   node scripts/update-data.mjs           (no-op if already on the latest commit)
//   node scripts/update-data.mjs --force   (re-download and rebuild anyway)
//   node scripts/update-data.mjs --summary notes.md
//                                          (also write the changes as markdown)
//
// Steps: look up the latest upstream commit, compare it to data/source.json,
// download the six points exports pinned to that commit, rebuild
// data/rallies.json with extract-rallies.mjs, print what changed, then record
// the new commit in data/source.json. Nothing is committed — review the diff
// and commit data/rallies.json + data/source.json yourself.

import { createWriteStream, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { extract } from "./extract-rallies.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(HERE, "../data");
const SOURCE = resolve(DATA_DIR, "source.json");
const BUNDLE = resolve(DATA_DIR, "rallies.json");

const REPO = "JeffSackmann/tennis_MatchChartingProject";
const POINTS_FILES = ["m", "w"].flatMap((g) =>
  ["to-2009", "2010s", "2020s"].map((era) => `charting-${g}-points-${era}.csv`),
);

async function main() {
  const force = process.argv.includes("--force");
  const summaryAt = process.argv.indexOf("--summary");
  const summaryPath = summaryAt > -1 ? process.argv[summaryAt + 1] : null;
  if (summaryAt > -1 && !summaryPath) throw new Error("--summary needs a file path");

  const latest = await latestCommit();
  const current = readJson(SOURCE);
  console.log(`Upstream: ${latest.sha.slice(0, 7)} "${latest.message}" (${latest.date})`);
  console.log(`Local:    ${current ? `${current.sha.slice(0, 7)} "${current.message}"` : "unknown"}`);
  if (current?.sha === latest.sha && !force) {
    console.log("Already up to date. Use --force to rebuild anyway.");
    return;
  }

  for (const file of POINTS_FILES) await download(latest.sha, file);

  const before = readJson(BUNDLE) ?? [];
  const after = extract();
  const diff = printDiff(before, after);
  if (summaryPath) writeFileSync(summaryPath, markdownSummary(latest, before, after, diff));

  writeFileSync(SOURCE, JSON.stringify(latest, null, 2) + "\n");
  console.log(`\nRecorded ${latest.sha.slice(0, 7)} in ${SOURCE}`);
  console.log("Review with `git diff --stat data/`, then commit data/rallies.json and data/source.json.");
}

// --- upstream ---------------------------------------------------------------

async function latestCommit() {
  const res = await fetch(`https://api.github.com/repos/${REPO}/commits?per_page=1`, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
  const [c] = await res.json();
  return { sha: c.sha, message: c.commit.message.split("\n")[0], date: c.commit.author.date };
}

// Download one export pinned to the commit (so all six files come from the
// same release), via a temp file so an interrupted run never leaves a
// truncated CSV behind.
async function download(sha, file) {
  const url = `https://raw.githubusercontent.com/${REPO}/${sha}/${file}`;
  const dest = resolve(DATA_DIR, file);
  const tmp = `${dest}.part`;
  process.stdout.write(`Downloading ${file}… `);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  try {
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  renameSync(tmp, dest);
  console.log(`${(Number(res.headers.get("content-length")) / 1e6).toFixed(1)} MB`);
}

// --- report -----------------------------------------------------------------

// A rally is identified by its match and code; the bundle has no match_id.
const keyOf = (r) => [r.year, r.tournament, r.round, ...r.players, r.code].join("|");

function printDiff(before, after) {
  const oldKeys = new Set(before.map(keyOf));
  const newKeys = new Set(after.map(keyOf));
  const added = after.filter((r) => !oldKeys.has(keyOf(r)));
  const removed = before.filter((r) => !newKeys.has(keyOf(r)));

  console.log(`\nRallies: ${before.length} -> ${after.length} (+${added.length} / -${removed.length})`);
  if (added.length) console.log("Added by year:", countBy(added, "year"));
  if (removed.length) console.log("Removed by year:", countBy(removed, "year"));

  // Surface is guessed from the tournament name and defaults to hard, so a new
  // clay or grass event shows up here until it's added to the keyword lists.
  const known = new Set(before.map((r) => r.tournament));
  const newHard = [...new Set(added.filter((r) => r.surface === "hard" && !known.has(r.tournament)).map((r) => r.tournament))];
  if (newHard.length) {
    console.log("\nNew tournaments defaulted to hard — check the surface:");
    for (const t of newHard.sort()) console.log(`  ${t}`);
  }
  return { added, removed, newHard: newHard.sort() };
}

// The same report as markdown, in French, for the pull request body.
function markdownSummary(latest, before, after, { added, removed, newHard }) {
  const byYear = (rows) =>
    Object.entries(countBy(rows, "year")).map(([y, n]) => `- ${y} : ${n}`).join("\n") || "- aucun";
  const lines = [
    "## Tournois à vérifier",
    "",
    newHard.length
      ? "Ces nouveaux tournois sont classés « hard » par défaut. Pour un tournoi sur terre battue ou sur gazon, ajoutez ses mots-clés `clay` ou `grass` dans `scripts/extract-rallies.mjs`, puis relancez `node scripts/extract-rallies.mjs` et commitez `data/rallies.json`."
      : "Aucun nouveau tournoi classé « hard » par défaut.",
    "",
    ...newHard.map((t) => `- [ ] ${t}`),
    ...(newHard.length ? [""] : []),
    "## Rallies",
    "",
    `Total : ${before.length} → ${after.length} (+${added.length} / -${removed.length}).`,
    "",
    "Ajoutés par année :",
    byYear(added),
    "",
    "Retirés par année :",
    byYear(removed),
    "",
    "## Publication amont",
    "",
    `[\`${latest.sha.slice(0, 7)}\` « ${latest.message} »](https://github.com/${REPO}/commit/${latest.sha}) (${latest.date})`,
    "",
    `SHA complet : \`${latest.sha}\``,
    "",
  ];
  return lines.join("\n");
}

function countBy(rows, field) {
  const out = {};
  for (const r of rows) out[r[field]] = (out[r[field]] || 0) + 1;
  return out;
}

function readJson(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
