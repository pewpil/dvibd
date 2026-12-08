import { createHash } from "node:crypto"
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const REAL_PROJECT_ROOT = realpathSync(PROJECT_ROOT)
const RUNS_ROOT = join(REAL_PROJECT_ROOT, ".exec", "unslop")
const VERIFIED_ROOT = join(RUNS_ROOT, "verified")

const inside = (root, candidate) => {
  const rel = relative(root, candidate)
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}
const MAX_FILE = 25 * 1024 * 1024
const MAX_TOTAL = 100 * 1024 * 1024
const ALLOWED = new Set([".html", ".htm", ".png", ".jpg", ".jpeg", ".webp", ".mp4"])
const TEXT = new Set([".html", ".htm"])
const MIME = {
  ".html": "text/html",
  ".htm": "text/html",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
}

const args = process.argv.slice(2)
const runArg = args[0]
if (!runArg) {
  console.error("usage: node .opencode/scripts/unslop-verify.mjs <run-dir>")
  process.exit(2)
}

const lexicalRun = resolve(REAL_PROJECT_ROOT, runArg)
const lexicalRunStat = lstatSync(lexicalRun, { throwIfNoEntry: false })
if (!lexicalRunStat || lexicalRunStat.isSymbolicLink() || !lexicalRunStat.isDirectory()) {
  console.error("run directory must be a real directory, not a symlink")
  process.exit(2)
}
const runDir = realpathSync(lexicalRun)
if (runDir !== lexicalRun || !inside(RUNS_ROOT, runDir)) {
  console.error("run directory must resolve inside .exec/unslop without symlinks")
  process.exit(2)
}
const lexicalOut = join(runDir, "out")
const outStat = lstatSync(lexicalOut, { throwIfNoEntry: false })
if (!outStat || outStat.isSymbolicLink() || !outStat.isDirectory()) {
  console.error("out must be a real directory, not a symlink")
  process.exit(2)
}
const outDir = realpathSync(lexicalOut)
if (outDir !== lexicalOut || !inside(runDir, outDir) || !inside(RUNS_ROOT, outDir)) {
  console.error("out must resolve inside the run directory without symlinks")
  process.exit(2)
}

const findings = []
const files = []
let total = 0

const addFinding = (file, code, detail) => {
  findings.push({ file, code, detail })
}

const mimeFor = (extension) => MIME[extension] ?? "application/octet-stream"

const checkMagic = (relPath, buffer, extension) => {
  const hex = buffer.subarray(0, 12).toString("hex")
  const text = buffer.subarray(0, 12).toString("ascii")
  if (extension === ".png" && !hex.startsWith("89504e470d0a1a0a")) {
    addFinding(relPath, "magic", "PNG signature mismatch")
  }
  if ((extension === ".jpg" || extension === ".jpeg") && !hex.startsWith("ffd8ff")) {
    addFinding(relPath, "magic", "JPEG signature mismatch")
  }
  if (extension === ".webp" && !(text.startsWith("RIFF") && text.slice(8, 12) === "WEBP")) {
    addFinding(relPath, "magic", "WebP signature mismatch")
  }
  if (extension === ".mp4" && text.slice(4, 8) !== "ftyp") {
    addFinding(relPath, "magic", "MP4 signature mismatch")
  }
}

const checkHtml = (relPath, buffer) => {
  const html = buffer.toString("utf8").replace(/^\uFEFF/, "").trimStart()
  if (!/^<!doctype html/i.test(html) && !/^<html[\s>]/i.test(html)) {
    addFinding(relPath, "html", "not an HTML document")
  }
  const active = [
    [/<\s*script\b/i, "script tag"],
    [/\son[a-z]+\s*=/i, "inline event handler"],
    [/javascript\s*:/i, "javascript URL"],
    [/<\s*iframe\b/i, "iframe"],
    [/<\s*object\b/i, "object"],
    [/<\s*embed\b/i, "embed"],
    [/\bsrcdoc\s*=/i, "srcdoc"],
    [/<\s*meta[^>]+http-equiv\s*=\s*["']?refresh/i, "meta refresh"],
    [/<\s*base\b/i, "base element"],
    [/<\s*form\b/i, "form element"],
    [/@import\b/i, "CSS import"],
    [/<\s*link[^>]+rel\s*=\s*["']?import/i, "HTML import"],
    [/<\s*svg\b/i, "inline SVG"],
    [/data:text\/html/i, "active data URL"],
    [/data:image\/svg\+xml/i, "SVG data URL"],
    [/blob\s*:/i, "blob URL"],
  ]
  for (const [pattern, label] of active) {
    if (pattern.test(html)) addFinding(relPath, "active", label)
  }
  const withoutAnchors = html.replace(/<a\b[^>]*>/gi, "")
  if (/https?:\/\//i.test(withoutAnchors)) addFinding(relPath, "remote", "remote resource URL")
  if (/\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}/i.test(withoutAnchors)) addFinding(relPath, "remote", "protocol-relative resource URL")
  if (/file:\/\//i.test(html)) addFinding(relPath, "host", "file URL")
  if (/\/home\/[^/\s"'<>]+/i.test(html)) addFinding(relPath, "host", "host home path")
  if (/\/Users\/[^/\s"'<>]+/i.test(html)) addFinding(relPath, "host", "host home path")
  if (/\/root\/[^/\s"'<>]*/i.test(html)) addFinding(relPath, "host", "host root path")
  if (/[A-Za-z]:\\Users\\[^\\\s"'<>]+/i.test(html)) addFinding(relPath, "host", "host home path")
  const secrets = [
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/i, "private key"],
    [/AKIA[0-9A-Z]{16}/, "AWS access key"],
    [/ghp_[A-Za-z0-9]{36}/, "GitHub token"],
    [/xox[baprs]-[A-Za-z0-9-]+/, "Slack token"],
    [/sk-[A-Za-z0-9]{20,}/, "API key"],
    [/AIza[0-9A-Za-z_-]{35}/, "Google API key"],
    [/npm_[A-Za-z0-9]{36}/, "npm token"],
  ]
  for (const [pattern, label] of secrets) {
    if (pattern.test(html)) addFinding(relPath, "secret", label)
  }
}

const walk = (directory) => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name)
    const relPath = relative(outDir, full)
    if (relPath === "" || relPath === ".." || relPath.startsWith(`..${sep}`)) {
      addFinding(relPath, "path", "path escapes out")
      continue
    }
    const stat = lstatSync(full)
    if (stat.isSymbolicLink()) {
      addFinding(relPath, "symlink", "symbolic link")
      continue
    }
    if (stat.isDirectory()) {
      walk(full)
      continue
    }
    if (!stat.isFile()) {
      addFinding(relPath, "type", "not a regular file")
      continue
    }
    if ((stat.mode & 0o111) !== 0) {
      addFinding(relPath, "executable", "executable file")
      continue
    }
    const extension = extname(entry.name).toLowerCase()
    if (!ALLOWED.has(extension)) {
      addFinding(relPath, "type", `unsupported extension ${extension || "none"}`)
      continue
    }
    if (stat.size > MAX_FILE) {
      addFinding(relPath, "size", `file exceeds ${MAX_FILE} bytes`)
      continue
    }
    total += stat.size
    if (total > MAX_TOTAL) {
      addFinding(relPath, "size", `run exceeds ${MAX_TOTAL} bytes`)
      continue
    }
    const buffer = readFileSync(full)
    const sha256 = createHash("sha256").update(buffer).digest("hex")
    files.push({ path: relPath, mime: mimeFor(extension), size: stat.size, sha256 })
    if (TEXT.has(extension)) checkHtml(relPath, buffer)
    else checkMagic(relPath, buffer, extension)
  }
}

walk(outDir)
if (files.length === 0) addFinding(".", "empty", "out has no allowed files")

const verdict = findings.length === 0 ? "SAFE" : "UNSAFE"
let copiedTo = null
if (verdict === "SAFE") {
  const runId = basename(runDir)
  const destination = join(VERIFIED_ROOT, runId)
  mkdirSync(destination, { recursive: true })
  for (const file of files) {
    const source = join(outDir, file.path)
    const target = join(destination, file.path)
    const sourceStat = lstatSync(source)
    if (sourceStat.isSymbolicLink() || !sourceStat.isFile() || (sourceStat.mode & 0o111) !== 0) {
      throw new Error(`unsafe source file changed during verification: ${file.path}`)
    }
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(source, target)
  }
  copiedTo = relative(REAL_PROJECT_ROOT, destination)
}

const report = {
  runDir: relative(REAL_PROJECT_ROOT, runDir),
  outDir: relative(REAL_PROJECT_ROOT, outDir),
  verdict,
  checkedAt: new Date().toISOString(),
  files,
  findings,
  copiedTo,
}
writeFileSync(join(runDir, "verification.json"), `${JSON.stringify(report, null, 2)}\n`)
console.log(JSON.stringify({ verdict, files: files.length, findings: findings.length, copiedTo }))
process.exit(verdict === "SAFE" ? 0 : 1)
