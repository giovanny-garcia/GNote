#!/usr/bin/env node
/**
 * Architecture guardrail: verify that @gnote package imports are declared in
 * package.json and point in the intended dependency direction.
 *
 * This intentionally checks the current package boundaries. As packages are
 * split or promoted, update LAYERS and package manifests in the same PR.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGES = path.join(ROOT, "packages");
const INTERNAL = "@gnote/";
const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const IMPORT = /(?:import|export)\s+(?:[^"']*?\s+from\s+)?["'](@gnote\/[a-z0-9-]+)["']|require\(["'](@gnote\/[a-z0-9-]+)["']\)|import\(["'](@gnote\/[a-z0-9-]+)["']\)/g;

// Outer layers may depend inward. Same-level engines may collaborate only when
// the dependency is declared explicitly. Apps are entry points, not libraries.
const LAYERS = {
  core: 0,
  graph: 1,
  search: 1,
  variables: 1,
  datasets: 1,
  render: 2,
  workspace: 3,
  server: 4,
  cli: 5,
  web: 5,
  desktop: 5,
};

const packageDirs = readdirSync(PACKAGES)
  .map((dir) => path.join(PACKAGES, dir))
  .filter((dir) => existsSync(path.join(dir, "package.json")));

const packages = new Map();
for (const dir of packageDirs) {
  const manifest = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
  packages.set(manifest.name, { dir, manifest });
}

const errors = [];
const short = (file) => path.relative(ROOT, file).split(path.sep).join("/");

function* sources(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const file = path.join(dir, entry);
    const stat = statSync(file);
    if (stat.isDirectory()) {
      if (["node_modules", "dist", "release", ".git"].includes(entry)) continue;
      yield* sources(file);
    } else if (SOURCE_FILE.test(entry)) {
      yield file;
    }
  }
}

function internalDeps(manifest) {
  return new Set(
    ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]
      .flatMap((key) => Object.keys(manifest[key] ?? {}))
      .filter((name) => name.startsWith(INTERNAL)),
  );
}

for (const [name, { dir, manifest }] of packages) {
  const packageName = name.slice(INTERNAL.length);
  const level = LAYERS[packageName];
  if (level === undefined) {
    errors.push(`${short(dir)}/package.json: add ${name} to scripts/check-architecture.mjs LAYERS`);
    continue;
  }

  const declared = internalDeps(manifest);
  const used = new Set();

  for (const file of sources(dir)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(IMPORT)) {
      const target = match[1] ?? match[2] ?? match[3];
      if (target === name) continue;
      used.add(target);
      const targetName = target.slice(INTERNAL.length);
      const targetLevel = LAYERS[targetName];

      if (!packages.has(target)) {
        errors.push(`${short(file)}: imports unknown internal package ${target}`);
      } else if (!declared.has(target)) {
        errors.push(`${short(file)}: ${target} is imported but not declared in ${name}'s package.json`);
      }

      if (targetLevel !== undefined && targetLevel > level) {
        errors.push(`${short(file)}: layer violation: ${name} (layer ${level}) imports ${target} (layer ${targetLevel})`);
      }
    }
  }

  for (const dep of declared) {
    if (!used.has(dep)) errors.push(`${short(dir)}/package.json: declares unused internal dependency ${dep}`);
  }
}

if (errors.length) {
  console.error("Architecture boundary check failed:\n");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`Architecture boundary check passed (${packages.size} packages).`);
