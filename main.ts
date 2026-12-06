// Warung Senja — main.ts (Node 22, stdlib only).
// Hands the game in: copies game/ and screenshots/ from this repository to
// the output dir and writes dossier.json with buildDossier from
// vendor/makefun-game.ts (kit copy, unchanged), as the starter's main.ts does.
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, DOSSIER_MAX_BYTES } from "./vendor/makefun-game.ts";

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

mkdirSync(outDir, { recursive: true });
cpSync(join(repoRoot, "game"), join(outDir, "game"), { recursive: true });
cpSync(join(repoRoot, "screenshots"), join(outDir, "screenshots"), { recursive: true });

const dossier = await buildDossier(repoRoot, { text_max_bytes: DOSSIER_MAX_BYTES });
writeFileSync(join(outDir, "dossier.json"), dossier);
console.log("wrote " + join(outDir, "dossier.json") + " (" + dossier.length + " bytes)");

// Verify the handoff is complete: game/ + screenshots/ copied, dossier written.
import { readdirSync, statSync } from "node:fs";
function countFiles(dir) {
  let n = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    n += e.isDirectory() ? countFiles(join(dir, e.name)) : 1;
  }
  return n;
}
const gameFiles = countFiles(join(outDir, "game"));
const shotFiles = readdirSync(join(outDir, "screenshots")).length;
console.log("out: game files=" + gameFiles + ", screenshots=" + shotFiles +
  ", dossier=" + statSync(join(outDir, "dossier.json")).size + " bytes");
