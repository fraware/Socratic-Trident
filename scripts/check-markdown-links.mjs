import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
 
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
 
const repoRoot = path.resolve(__dirname, '..');
 
/**
 * Minimal, deterministic Markdown link checker for internal repo links.
 *
 * Scope:
 * - checks only relative links: (./foo.md), (docs/RUNBOOK.md), (../bar)
 * - ignores external links: http(s), mailto, anchors-only (#...), and angle-bracket autolinks
 * - ignores links containing template placeholders like <repo-url> or {id}
 *
 * Exclusions:
 * - docs/reports/** (explicitly no-touch)
 * - openssl-3.6.0/** (vendored third-party)
 * - node_modules/**, dist/**, .next/**, .turbo/** (build artifacts)
 */
 
const DEFAULT_EXCLUDES = new Set([
  'docs/reports/',
  'openssl-3.6.0/',
  'node_modules/',
  'dist/',
  '.next/',
  '.turbo/',
  'playwright-report/',
  'test-results/',
]);
 
function isExcluded(relPath) {
  const normalized = relPath.replaceAll('\\', '/');
  for (const prefix of DEFAULT_EXCLUDES) {
    if (normalized.startsWith(prefix)) return true;
  }
  return false;
}
 
function isMarkdownFile(relPath) {
  return relPath.toLowerCase().endsWith('.md');
}
 
async function listMarkdownFiles(dirAbs, baseRel = '') {
  const entries = await fs.readdir(dirAbs, { withFileTypes: true });
  const out = [];
 
  for (const entry of entries) {
    const rel = path.posix.join(baseRel, entry.name);
    const abs = path.join(dirAbs, entry.name);
 
    if (isExcluded(rel + (entry.isDirectory() ? '/' : ''))) continue;
 
    if (entry.isDirectory()) {
      out.push(...(await listMarkdownFiles(abs, rel)));
      continue;
    }
 
    if (entry.isFile() && isMarkdownFile(rel)) out.push(rel);
  }
 
  return out.sort();
}
 
function extractRelativeLinks(markdown) {
  // Matches standard markdown links [text](target) and images ![alt](target)
  // Captures target group, excluding whitespace/newlines inside parentheses.
  const re = /!?\[[^\]]*?\]\(([^)\s]+)\)/g;
  const targets = [];
  for (const match of markdown.matchAll(re)) {
    targets.push(match[1]);
  }
  return targets;
}
 
function shouldCheckTarget(target) {
  if (!target) return false;
  if (target.startsWith('#')) return false;
  if (target.startsWith('http://') || target.startsWith('https://')) return false;
  if (target.startsWith('mailto:')) return false;
  if (target.startsWith('<') && target.endsWith('>')) return false;
 
  // Ignore obvious templates/placeholders (not stable paths).
  if (target.includes('<repo-url>') || target.includes('{') || target.includes('}')) return false;
 
  // Strip query/hash; allow links like file.md#section.
  return true;
}
 
function resolveTarget(fromFileRel, target) {
  const withoutHash = target.split('#')[0].split('?')[0];
  const fromDir = path.posix.dirname(fromFileRel);
  const resolvedRel = path.posix.normalize(path.posix.join(fromDir, withoutHash));
  return resolvedRel;
}
 
async function pathExists(rel) {
  const abs = path.join(repoRoot, rel);
  try {
    await fs.stat(abs);
    return true;
  } catch {
    return false;
  }
}
 
async function main() {
  const mdFiles = await listMarkdownFiles(repoRoot);
  const failures = [];
 
  for (const fileRel of mdFiles) {
    const abs = path.join(repoRoot, fileRel);
    const content = await fs.readFile(abs, 'utf8');
    const targets = extractRelativeLinks(content);
 
    for (const t of targets) {
      if (!shouldCheckTarget(t)) continue;
      const resolved = resolveTarget(fileRel, t);
 
      // If link points to a directory, accept if directory exists.
      // If link points to a file, require it exists.
      const exists = await pathExists(resolved);
      if (!exists) failures.push({ fileRel, target: t, resolved });
    }
  }
 
  if (failures.length === 0) {
    process.stdout.write('✓ markdown links: ok\n');
    return;
  }
 
  process.stderr.write(`✗ markdown links: ${failures.length} broken link(s)\n`);
  for (const f of failures) {
    process.stderr.write(`- ${f.fileRel}: (${f.target}) -> ${f.resolved}\n`);
  }
  process.exitCode = 1;
}
 
await main();
