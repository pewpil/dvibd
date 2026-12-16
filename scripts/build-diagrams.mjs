import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = join(root, "docs", "diagrams", "archify", "manifest.json");
const archify = join(root, ".agents", "skills", "archify", "bin", "archify.mjs");
const checkOnly = process.argv.includes("--check");
const browserNames = [
  "google-chrome-stable",
  "google-chrome",
  "chromium",
  "chromium-browser",
  "brave",
  "brave-browser",
  "microsoft-edge",
  "microsoft-edge-stable",
];
const slugArgs = process.argv
  .slice(2)
  .filter((arg) => !arg.startsWith("--"));

if (!existsSync(archify)) {
  console.error(
    "Archify is not installed. Run `node scripts/install-skills.mjs` first.",
  );
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const diagrams = manifest.diagrams.filter(
  (entry) => slugArgs.length === 0 || slugArgs.includes(entry.slug),
);

if (diagrams.length === 0) {
  console.error(`No diagrams matched: ${slugArgs.join(", ")}`);
  process.exit(1);
}

function findOnPath(name) {
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    if (!directory) continue;
    const candidate = join(directory, name);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function resolveBrowser() {
  if (process.env.ARCHIFY_CHROME) return process.env.ARCHIFY_CHROME;
  for (const name of browserNames) {
    const found = findOnPath(name);
    if (found) return found;
  }
  return undefined;
}

const browser = resolveBrowser();
if (browser) console.log(`browser: ${browser}`);

function runArchify(args) {
  return spawnSync(process.execPath, [archify, ...args], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      ARCHIFY_UPDATE_CHECK_DISABLED: "1",
      ...(browser ? { ARCHIFY_CHROME: browser } : {}),
    },
  });
}

let failed = false;
for (const entry of diagrams) {
  const source = join(root, entry.source);
  const output = join(root, entry.output);

  if (!existsSync(source)) {
    console.error(`[${entry.slug}] missing source: ${entry.source}`);
    failed = true;
    continue;
  }

  mkdirSync(dirname(output), { recursive: true });

  if (!checkOnly) {
    const stem = output.replace(/[.]html$/i, "");
    for (const suffix of [
      ".finalize.json",
      ".finalize-summary.json",
      ".browser-check.json",
      ".delivery.json",
    ]) {
      rmSync(`${stem}${suffix}`, { force: true });
    }
  }

  const args = checkOnly
    ? ["check", output, "--json"]
    : [
        "finalize",
        entry.type,
        source,
        output,
        "--quality",
        "showcase",
        "--json",
        ...(entry.repoBacked ? ["--repo-root", root] : []),
      ];

  console.log(`[${entry.slug}] ${checkOnly ? "checking" : "finalizing"} ${entry.output}`);
  const result = runArchify(args);
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) {
    console.error(`[${entry.slug}] failed`);
    failed = true;
    continue;
  }

  if (!checkOnly) {
    const html = readFileSync(output, "utf8");
    if (html.includes(root)) {
      console.error(`[${entry.slug}] output contains an absolute repository path`);
      failed = true;
    }
  }
}

if (failed) process.exitCode = 1;
