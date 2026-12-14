// Run from the repository root after next build. Only read manifests, never the traced files.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = ".next";
const privateFile = /(?:^|[/\\])(?:gonoifc\.sqlite(?:-[^/\\]+)?|fchdhgonoi\.db(?:-[^/\\]+)?|Quan_Ly_Thu_Chi_GONOIFC\.xlsx|\.env(?:\.[^/\\]+)?)$/i;
const manifests = readdirSync(root, { recursive: true }).filter((file) =>
  file.endsWith(".nft.json")
);
if (!manifests.length) throw new Error("No trace manifests found. Run npm run build first.");

let affected = 0;
for (const file of manifests) {
  const { files } = JSON.parse(readFileSync(join(root, file), "utf8"));
  if (!Array.isArray(files) || !files.every((entry) => typeof entry === "string")) {
    throw new Error(`Invalid trace manifest: ${file}`);
  }
  if (files.some((entry) => privateFile.test(entry))) {
    console.error(`Private file referenced in ${file}`);
    affected++;
  }
}
console.log(`Checked ${manifests.length} trace manifests, ${affected} affected.`);
if (affected) process.exitCode = 1;
