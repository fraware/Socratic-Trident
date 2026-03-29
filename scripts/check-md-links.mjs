#!/usr/bin/env node
/**
 * Minimal Markdown relative-link checker for CI.
 *
 * Goals:
 * - Catch broken intra-repo links early (e.g. references to deleted .md files).
 * - Avoid network access (does not validate http/https).
 * - Keep scope tight: first-party docs only.
 *
 * Scope:
 * - Includes: README.md, CHANGELOG.md, DATABASE_SETUP.md, docs/(all markdown), apps/(app READMEs), packages/(package READMEs)
 * - Excludes: openssl-3.6.0/(vendored upstream), docs/reports/(out of scope for doc maintenance)
 */
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, isAbsolute, join, normalize, resolve } from "node:path";
import process from "node:process";
import fg from "fast-glob";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(process.cwd());

const INCLUDE_GLOBS = [
  "README.md",
  "CHANGELOG.md",
  "DATABASE_SETUP.md",
  "docs/**/*.md",
  "apps/*/README.md",
  "packages/*/README.md",
];

const IGNORE_GLOBS = [
  "**/node_modules/**",
  "openssl-3.6.0/**",
  "docs/reports/**",
  "**/.git/**",
];

const MARKDOWN_LINK_RE = /\[[^\]]*?\]\(([^)]+)\)/g;

function isHttpLike(href) {
  return href.startsWith("http://") || href.startsWith("https://");
}

function stripFragmentAndQuery(href) {
  const withoutFragment = href.split("#")[0] ?? href;
  return withoutFragment.split("?")[0] ?? withoutFragment;
}

function isRepoRelativePath(href) {
  return (
    href.startsWith("./") ||
    href.startsWith("../") ||
    href.startsWith("/") ||
    /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)+/.test(href)
  );
}

function resolveHref(fromFileAbs, href) {
  if (isHttpLike(href) || href.startsWith("mailto:")) return null;

  const cleaned = stripFragmentAndQuery(href).trim();
  if (!cleaned) return null;

  // Ignore pure anchors: (#section)
  if (cleaned.startsWith("#")) return null;

  // Ignore code-style links like `foo` in parentheses (rare, but keep safe)
  if (cleaned.startsWith("`") && cleaned.endsWith("`")) return null;

  // Absolute from repo root
  if (cleaned.startsWith("/")) return resolve(repoRoot, cleaned.slice(1));

  // Relative to current file
  if (cleaned.startsWith("./") || cleaned.startsWith("../")) {
    return resolve(resolve(fromFileAbs, ".."), cleaned);
  }

  // Treat other relative-looking paths as repo-root relative if they contain slashes.
  if (isRepoRelativePath(cleaned)) return resolve(repoRoot, cleaned);

  return null;
}

function isPathAllowedTarget(targetAbs) {
  const rel = normalize(targetAbs).slice(repoRoot.length + 1).replaceAll("\\", "/");
  return !(
    rel.startsWith("openssl-3.6.0/") ||
    rel.startsWith("docs/reports/") ||
    rel.includes("/node_modules/")
  );
}

async function main() {
  const files = await fg(INCLUDE_GLOBS, {
    cwd: repoRoot,
    absolute: true,
    dot: false,
    ignore: IGNORE_GLOBS,
  });

  const broken = [];

  for (const fileAbs of files) {
    const content = await readFile(fileAbs, "utf8");
    for (const match of content.matchAll(MARKDOWN_LINK_RE)) {
      const rawHref = (match[1] ?? "").trim();
      const targetAbs = resolveHref(fileAbs, rawHref);
      if (!targetAbs) continue;
      if (!isPathAllowedTarget(targetAbs)) continue;

      // Only validate file paths (not directories, and not extensionless docs).
      // If link is to a directory, require it to exist (GitHub will usually render README.md, but we keep strict).
      const targetExists = existsSync(targetAbs);
      if (!targetExists) {
        const relFrom = fileAbs.slice(repoRoot.length + 1).replaceAll("\\", "/");
        broken.push({ from: relFrom, href: rawHref, resolved: targetAbs });
        continue;
      }

      // If it exists and is a file, optionally ensure `.md` targets are markdown for `.md` links.
      const cleaned = stripFragmentAndQuery(rawHref);
      if (cleaned.endsWith(".md") && extname(targetAbs) !== ".md") {
        const relFrom = fileAbs.slice(repoRoot.length + 1).replaceAll("\\", "/");
        broken.push({ from: relFrom, href: rawHref, resolved: targetAbs });
      }
    }
  }

  if (broken.length > 0) {
    console.error("Broken markdown links (relative, in-repo):");
    for (const b of broken) {
      const resolvedRel = b.resolved.slice(repoRoot.length + 1).replaceAll("\\", "/");
      console.error(`- ${b.from}: (${b.href}) -> ${resolvedRel} (missing)`);
    }
    process.exit(1);
  }

  console.log(`OK: checked ${files.length} markdown files; no broken relative links found.`);
}

// If invoked via node, run.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

