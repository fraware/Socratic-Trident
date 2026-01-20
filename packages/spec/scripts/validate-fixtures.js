import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../fixtures/", import.meta.url);
const rootPath = fileURLToPath(root);

function listJsonFiles(dirPath) {
  const out = [];
  for (const ent of readdirSync(dirPath, { withFileTypes: true })) {
    const p = join(dirPath, ent.name);
    if (ent.isDirectory()) out.push(...listJsonFiles(p));
    else if (ent.isFile() && ent.name.endsWith(".json")) out.push(p);
  }
  return out;
}

const files = listJsonFiles(rootPath);
if (files.length === 0) {
  console.error("No fixture JSON files found under packages/spec/fixtures/");
  process.exit(1);
}

for (const f of files) {
  const raw = readFileSync(f, "utf8");
  try {
    JSON.parse(raw);
  } catch (e) {
    console.error(`Invalid JSON fixture: ${f}`);
    console.error(e);
    process.exit(1);
  }
}

console.log(`OK: ${files.length} fixture JSON files parsed`);


