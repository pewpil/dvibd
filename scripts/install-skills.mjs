import {
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lock = JSON.parse(readFileSync(join(root, "skills-lock.json"), "utf8"));

function findPackageRoot(packageName) {
  for (const app of ["dvibd", "social", "message"]) {
    const candidate = join(root, app, "node_modules", packageName);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function sha256(file) {
  return new Promise((resolveHash, rejectHash) => {
    const hash = createHash("sha256");
    const stream = createReadStream(file);
    stream.on("error", rejectHash);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolveHash(hash.digest("hex")));
  });
}

function assertCommit(ref, name) {
  if (!/^[0-9a-f]{40}$/.test(ref)) {
    throw new Error(`skills-lock.json: ${name}.ref must be a full commit SHA`);
  }
}

function extractGithubSkill(entry, name) {
  assertCommit(entry.ref, name);
  const tempRoot = mkdtempSync(join(tmpdir(), "dvibd-skills-"));
  const sourceRoot = join(tempRoot, "source");
  mkdirSync(sourceRoot, { recursive: true });
  const tarball = join(tempRoot, "source.tar.gz");

  execFileSync("curl", [
    "-fsSL",
    `https://codeload.github.com/${entry.source}/tar.gz/${entry.ref}`,
    "-o",
    tarball,
  ]);
  execFileSync("tar", [
    "-xzf",
    tarball,
    "-C",
    sourceRoot,
    "--strip-components=1",
  ]);

  const skillDir = join(sourceRoot, dirname(entry.skillPath));
  if (!existsSync(skillDir)) {
    rmSync(tempRoot, { recursive: true, force: true });
    throw new Error(`skills-lock.json: ${name} not found at ${entry.skillPath}`);
  }

  return { skillDir, tempRoot };
}

let failed = false;
for (const [name, entry] of Object.entries(lock.skills)) {
  try {
    let skillDir;
    let tempRoot;

    if (entry.installMode === "tracked") {
      const localFile = join(root, ".agents", "skills", name, "SKILL.md");
      if (!existsSync(localFile)) {
        throw new Error(`tracked skill is missing at ${localFile}`);
      }
      const digest = await sha256(localFile);
      if (digest !== entry.computedHash) {
        throw new Error(
          `Hash mismatch for tracked ${name}: expected ${entry.computedHash}, got ${digest}. Update skills-lock.json after reviewing the edit.`,
        );
      }
      console.log(`verified tracked ${name}`);
      continue;
    }

    if (entry.package) {
      const packageRoot = findPackageRoot(entry.package);
      if (!packageRoot) {
        throw new Error(
          `Install dependencies in dvibd, social, or message before running this script (missing ${entry.package}).`,
        );
      }
      skillDir = join(packageRoot, dirname(entry.packagePath));
    } else {
      const extracted = extractGithubSkill(entry, name);
      skillDir = extracted.skillDir;
      tempRoot = extracted.tempRoot;
    }

    const digest = await sha256(join(skillDir, "SKILL.md"));
    if (digest !== entry.computedHash) {
      throw new Error(
        `Hash mismatch for ${name}: expected ${entry.computedHash}, got ${digest}. Update skills-lock.json and review the change.`,
      );
    }

    const targetDir = join(root, ".agents", "skills", name);
    rmSync(targetDir, { recursive: true, force: true });
    mkdirSync(targetDir, { recursive: true });
    cpSync(skillDir, targetDir, { recursive: true });
    if (tempRoot) rmSync(tempRoot, { recursive: true, force: true });
    console.log(`installed ${name} from ${entry.source}`);
  } catch (error) {
    failed = true;
    console.error(`failed ${name}: ${error.message}`);
  }
}

if (failed) {
  process.exitCode = 1;
}
