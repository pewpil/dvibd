import { spawnSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path"
import { fileURLToPath } from "node:url"

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const REAL_PROJECT_ROOT = realpathSync(PROJECT_ROOT)
const EXEC_ROOT = join(REAL_PROJECT_ROOT, ".exec")
const SANDBOX_ROOT = join(EXEC_ROOT, "unslop-sandbox")
const NODE_MODULES = join(SANDBOX_ROOT, "node_modules")
const RUNS_ROOT = join(EXEC_ROOT, "unslop")
const SKILL_DIR = join(REAL_PROJECT_ROOT, ".agents", "skills", "unslop")
const SKILL_SCRIPTS_DIR = join(SKILL_DIR, "scripts")
const VERIFY_SCRIPT = join(REAL_PROJECT_ROOT, ".opencode", "scripts", "unslop-verify.mjs")
const HOME = process.env.HOME ?? ""
const PLAYWRIGHT_CACHE = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(HOME, ".cache", "ms-playwright")
const BWRAP = process.env.BWRAP ?? "bwrap"
const MAX_ASSET = 10 * 1024 * 1024
const EXCLUDED_SEGMENTS = new Set([
  ".git",
  ".ssh",
  ".aws",
  ".npm",
  ".config",
  ".gnupg",
  ".kube",
  ".env",
  "node_modules",
])
const EXCLUDED_NAMES = new Set([
  ".netrc",
  ".git-credentials",
  ".npmrc",
  ".pypirc",
  "id_rsa",
  "id_dsa",
  "id_ecdsa",
  "id_ed25519",
])

const args = process.argv.slice(2)
const mode = args[0]
const targetArg = args[1]
const usage = "usage: node .opencode/scripts/unslop-sandbox.mjs <snapshot|story> <target.html> [--real-original <original.html>]"

if ((mode !== "snapshot" && mode !== "story") || !targetArg) {
  console.error(usage)
  process.exit(2)
}

const inside = (root, candidate) => {
  const rel = relative(root, candidate)
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

const excluded = (candidate) => {
  const rel = relative(REAL_PROJECT_ROOT, candidate)
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`)) return true
  const segments = rel.split(sep)
  if (segments.some((segment) => EXCLUDED_SEGMENTS.has(segment))) return true
  const name = basename(candidate)
  if (name === ".env" || name.startsWith(".env.")) return true
  if (/\.(key|pem|p12|pfx)$/i.test(name)) return true
  return EXCLUDED_NAMES.has(name)
}

const hasParentSegment = (value) => value.replaceAll("\\", "/").split("/").includes("..")

const realFile = (candidate, maxSize = MAX_ASSET) => {
  const lexical = resolve(candidate)
  if (!inside(REAL_PROJECT_ROOT, lexical) || excluded(lexical)) return undefined
  let real
  try {
    real = realpathSync(lexical)
  } catch {
    return undefined
  }
  if (real !== lexical) return undefined
  if (!inside(REAL_PROJECT_ROOT, real)) return undefined
  const stat = lstatSync(real, { throwIfNoEntry: false })
  if (!stat || stat.isSymbolicLink() || !stat.isFile() || stat.size > maxSize) return undefined
  return real
}

if (/^[a-z][a-z0-9+.-]*:\/\//i.test(targetArg) || hasParentSegment(targetArg)) {
  console.error("target must be a relative local file, not a URL or parent traversal")
  process.exit(2)
}
const realTarget = realFile(resolve(REAL_PROJECT_ROOT, targetArg), Number.POSITIVE_INFINITY)
if (!realTarget || !/\.html?$/i.test(realTarget)) {
  console.error("target must be a real local .html or .htm file, not a symlink or excluded path")
  process.exit(2)
}

const realOriginalArg = args.indexOf("--real-original")
const realOriginalInput = realOriginalArg >= 0 ? args[realOriginalArg + 1] ?? "" : undefined
let realOriginalPath
if (mode === "story") {
  if (!realOriginalInput || /^[a-z][a-z0-9+.-]*:\/\//i.test(realOriginalInput) || hasParentSegment(realOriginalInput)) {
    console.error("story requires --real-original <relative local.html>")
    process.exit(2)
  }
  realOriginalPath = realFile(resolve(REAL_PROJECT_ROOT, realOriginalInput), Number.POSITIVE_INFINITY)
  if (!realOriginalPath || !/\.html?$/i.test(realOriginalPath)) {
    console.error("real original must be a real local .html or .htm file, not a symlink or excluded path")
    process.exit(2)
  }
  if (process.env.UNSLOP_STORY_APPROVED !== "1") {
    console.error("story is blocked until issue #44 is fixed; set UNSLOP_STORY_APPROVED=1 only after that review")
    process.exit(2)
  }
}

if (!existsSync(join(NODE_MODULES, "playwright"))) {
  console.error("Playwright 1.65.2 is missing from .exec/unslop-sandbox; install it there, not as a project dependency")
  process.exit(2)
}
if (!existsSync(PLAYWRIGHT_CACHE)) {
  console.error(`Playwright browser cache not found at ${PLAYWRIGHT_CACHE}`)
  process.exit(2)
}

const runId = `${Date.now()}-${randomBytes(4).toString("hex")}`
const runDir = join(RUNS_ROOT, runId)
const siteDir = join(runDir, "site")
const outDir = join(runDir, "out")
const homeDir = join(runDir, "home")
const workDir = join(runDir, "work")
const runnerDir = join(runDir, "runner")
for (const directory of [siteDir, outDir, homeDir, workDir, join(runnerDir, "node_modules"), join(workDir, "node_modules")]) {
  mkdirSync(directory, { recursive: true })
}
for (const file of readdirSync(SKILL_SCRIPTS_DIR)) {
  if (!/\.mjs$/i.test(file)) continue
  const source = join(SKILL_SCRIPTS_DIR, file)
  const stat = lstatSync(source, { throwIfNoEntry: false })
  if (!stat || stat.isSymbolicLink() || !stat.isFile()) continue
  copyFileSync(source, join(runnerDir, file))
}
writeFileSync(join(runnerDir, "package.json"), `${JSON.stringify({ private: true, type: "module" }, null, 2)}\n`)
writeFileSync(join(workDir, "package.json"), `${JSON.stringify({ private: true, type: "module" }, null, 2)}\n`)

const copyAsset = (value, baseDir, targetDir, depth) => {
  if (depth > 2) return
  const trimmed = value.trim()
  if (!trimmed || /^(#|data:|https?:|\/\/|javascript:|mailto:|tel:|blob:|file:)/i.test(trimmed)) return
  const clean = trimmed.split("#")[0].split("?")[0]
  if (!clean) return
  const source = realFile(resolve(baseDir, clean))
  if (!source) return
  if (!inside(targetDir, source)) return
  const rel = relative(targetDir, source)
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`)) return
  const destination = join(siteDir, rel)
  mkdirSync(dirname(destination), { recursive: true })
  copyFileSync(source, destination)
  if (extname(source).toLowerCase() === ".css") {
    const css = readFileSync(source, "utf8")
    for (const match of css.matchAll(/url\((['"]?)([^)'"]+)\1\)/g)) copyAsset(match[2], dirname(source), targetDir, depth + 1)
    for (const match of css.matchAll(/@import\s+(?:url\()?["']([^"']+)["']/gi)) copyAsset(match[1], dirname(source), targetDir, depth + 1)
  }
}

const targetDir = dirname(realTarget)
copyFileSync(realTarget, join(siteDir, "index.html"))
const sourceHtml = readFileSync(realTarget, "utf8")
const assetSource = sourceHtml.replace(/<a\b[^>]*>/gi, "")
for (const match of assetSource.matchAll(/\b(?:src|poster)\s*=\s*["']([^"']+)["']/gi)) copyAsset(match[1], targetDir, targetDir, 0)
for (const match of assetSource.matchAll(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) copyAsset(match[1], targetDir, targetDir, 0)
for (const match of assetSource.matchAll(/url\((['"]?)([^)'"]+)\1\)/g)) copyAsset(match[2], targetDir, targetDir, 0)
if (mode === "story" && realOriginalPath) copyFileSync(realOriginalPath, join(siteDir, "real-original.html"))

const require = createRequire(join(SANDBOX_ROOT, "package.json"))
const { chromium } = require("playwright")
const hostChromium = chromium.executablePath()
if (!hostChromium || !existsSync(hostChromium)) {
  console.error(`Playwright Chromium executable not found: ${hostChromium}`)
  process.exit(2)
}
const realBrowserCache = realpathSync(PLAYWRIGHT_CACHE)
const realChromium = realpathSync(hostChromium)
if (!inside(realBrowserCache, realChromium)) {
  console.error("Playwright Chromium is outside the approved browser cache")
  process.exit(2)
}
const sandboxChromium = `/ms-playwright/${relative(realBrowserCache, realChromium).split(sep).join("/")}`
const chromeWrapper = join(workDir, "chrome-no-sandbox")
writeFileSync(chromeWrapper, `#!/bin/sh\nexec "${sandboxChromium}" --no-sandbox "$@"\n`)
chmodSync(chromeWrapper, 0o755)

const script = mode === "snapshot" ? "snapshot.mjs" : "story.mjs"
const bwrapArgs = [
  "--unshare-all",
  "--die-with-parent",
  "--new-session",
  "--clearenv",
  "--ro-bind", "/usr", "/usr",
  "--ro-bind", "/lib", "/lib",
  "--ro-bind", "/lib64", "/lib64",
  "--ro-bind", "/bin", "/bin",
  "--ro-bind", "/etc", "/etc",
  "--ro-bind", SKILL_DIR, "/skill",
  "--ro-bind", runnerDir, "/runner",
  "--ro-bind", NODE_MODULES, "/runner/node_modules",
  "--ro-bind", NODE_MODULES, "/work/node_modules",
  "--ro-bind", realBrowserCache, "/ms-playwright",
  "--ro-bind", siteDir, "/site",
  "--bind", workDir, "/work",
  "--bind", outDir, "/work/out",
  "--bind", homeDir, "/work/home",
  "--tmpfs", "/tmp",
  "--proc", "/proc",
  "--dev", "/dev",
  "--tmpfs", "/dev/shm",
  "--chdir", "/work",
  "--setenv", "HOME", "/work/home",
  "--setenv", "PATH", "/usr/bin:/bin",
  "--setenv", "PLAYWRIGHT_BROWSERS_PATH", "/ms-playwright",
  "--setenv", "PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD", "1",
  "--setenv", "CHROME_PATH", "/work/chrome-no-sandbox",
  "--setenv", "NODE_ENV", "production",
  "--setenv", "TZ", "UTC",
  "--",
  "node",
  `/runner/${script}`,
  "/site/index.html",
  mode === "snapshot" ? "/work/out/original.html" : "/work/out/story.mp4",
]
if (mode === "snapshot") bwrapArgs.push("--width", "1440", "--height", "810")

console.log(JSON.stringify({ runId, mode, target: relative(REAL_PROJECT_ROOT, realTarget), sandbox: BWRAP, script }))
const sandbox = spawnSync(BWRAP, bwrapArgs, { stdio: "inherit" })
if (sandbox.error) {
  console.error(`sandbox failed: ${sandbox.error.message}`)
  process.exit(1)
}
if (sandbox.status !== 0) {
  console.error(`sandbox exited with status ${sandbox.status}; host execution is not used as a fallback`)
  process.exit(1)
}

const verify = spawnSync(process.execPath, [VERIFY_SCRIPT, runDir], { stdio: "inherit" })
if (verify.error) {
  console.error(`verifier failed: ${verify.error.message}`)
  process.exit(1)
}
const report = JSON.parse(readFileSync(join(runDir, "verification.json"), "utf8"))
const summary = {
  runId,
  runDir: relative(REAL_PROJECT_ROOT, runDir),
  outDir: relative(REAL_PROJECT_ROOT, outDir),
  verdict: report.verdict,
  copiedTo: report.copiedTo,
  files: report.files,
  findings: report.findings,
}
console.log(JSON.stringify(summary, null, 2))
process.exit(verify.status === 0 && report.verdict === "SAFE" ? 0 : 1)
