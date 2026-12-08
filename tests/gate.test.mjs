import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { evaluateUnslopRequest, isUnslopRequest, needsUnslopGate } from "../.opencode/plugins/unslop-gate/gate.ts"

const root = mkdtempSync(join(tmpdir(), "unslop-gate-"))
const outside = mkdtempSync(join(tmpdir(), "unslop-gate-outside-"))
mkdirSync(join(root, ".exec"), { recursive: true })
mkdirSync(join(root, ".agents", "skills", "unslop"), { recursive: true })
writeFileSync(join(root, ".exec", "page.html"), "<!doctype html><title>page</title>")
writeFileSync(join(root, ".exec", "page.txt"), "not html")
writeFileSync(join(root, ".agents", "skills", "unslop", "SKILL.md"), "# skill")
writeFileSync(join(outside, "secret.html"), "<!doctype html><title>outside</title>")
symlinkSync(join(outside, "secret.html"), join(root, ".exec", "linked.html"))
symlinkSync(join(root, ".agents", "skills", "unslop", "SKILL.md"), join(root, "linked-skill.md"))

after(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(outside, { recursive: true, force: true })
})

const marker = "UNSLOP_GATE_COMMAND_V1"
const user = (text) => ({ type: "user", text })
const skill = (id) => ({ type: "skill", skill: id })
const invoke = [user(`# Unslop, gated\n\nGate marker: ${marker}`)]
const loaded = [...invoke, skill("security-and-hardening"), skill("security-review")]
const runner = "node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/page.html"
const six = ["frontend", "uiux-designer", "reviewer", "planner", "debugger", "tester"]
const denied = ["backend", "database", "devops", "configurator", "chat", "build", "orchestrator", "general"]

const decision = (action, resources, messages = loaded, agent = "frontend") =>
  evaluateUnslopRequest({ action, resources, messages, agent, projectRoot: root }).effect

for (const agent of six) {
  test(`${agent} may load unslop after the marker and both security skills`, () => {
    assert.equal(decision("skill", ["unslop"], loaded, agent), "allow")
  })
}

test("every non-six agent is denied", () => {
  for (const agent of denied) {
    assert.equal(decision("skill", ["unslop"], loaded, agent), "deny", agent)
  }
  assert.equal(
    evaluateUnslopRequest({ action: "skill", resources: ["unslop"], messages: loaded, projectRoot: root }).effect,
    "deny",
    "undefined",
  )
})

test("missing marker is denied", () => {
  assert.equal(decision("skill", ["unslop"], [], "frontend"), "deny")
})

test("marker without both security skills is denied", () => {
  assert.equal(decision("skill", ["unslop"], invoke, "frontend"), "deny")
  assert.equal(decision("skill", ["unslop"], [...invoke, skill("security-and-hardening")], "frontend"), "deny")
})

test("security skills before the marker do not count", () => {
  const messages = [skill("security-and-hardening"), skill("security-review"), ...invoke]
  assert.equal(decision("skill", ["unslop"], messages, "frontend"), "deny")
})

test("direct skill load is denied", () => {
  assert.equal(decision("skill", ["unslop"], [], "frontend"), "deny")
})

test("read is gated, not free", () => {
  assert.equal(decision("read", [".agents/skills/unslop/SKILL.md"], [], "frontend"), "deny")
  assert.equal(decision("read", [".agents/skills/unslop/SKILL.md"], loaded, "frontend"), "allow")
  assert.equal(decision("read", [".agents/skills/unslop/SKILL.md"], loaded, "backend"), "deny")
  assert.equal(decision("read", [".agents/skills"], [], "frontend"), "deny")
  assert.equal(decision("read", ["linked-skill.md"], [], "frontend"), "deny")
  assert.equal(decision("read", ["linked-skill.md"], loaded, "frontend"), "allow")
  assert.equal(decision("read", [".exec/linked.html"], loaded, "frontend"), "pass")
})

test("parent-segment reads are gated", () => {
  assert.equal(decision("read", [".agents/skills/../skills/unslop/SKILL.md"], [], "frontend"), "deny")
  assert.equal(decision("read", [".agents/skills/../skills/unslop/SKILL.md"], loaded, "frontend"), "allow")
  assert.equal(decision("read", ["unslop/SKILL.md"], [], "frontend"), "deny")
  assert.equal(decision("read", ["unslop/SKILL.md"], loaded, "frontend"), "allow")
})

test("edit is always denied", () => {
  assert.equal(decision("edit", [".agents/skills/unslop/SKILL.md"], loaded, "frontend"), "deny")
  assert.equal(decision("edit", ["linked-skill.md"], loaded, "frontend"), "deny")
})

test("direct shell access to the skill or scripts is denied", () => {
  assert.equal(decision("shell", ["cat .agents/skills/unslop/SKILL.md"], loaded, "frontend"), "deny")
  assert.equal(decision("shell", ["node .agents/skills/unslop/scripts/snapshot.mjs input.html out.html"], loaded, "frontend"), "deny")
  assert.equal(decision("shell", ["node .agents/skills/unslop/scripts/story.mjs input.html out.mp4"], loaded, "frontend"), "deny")
  assert.equal(decision("shell", ["node .opencode/scripts/unslop-verify.mjs .exec/run"], loaded, "frontend"), "deny")
  assert.equal(decision("shell", ["cd .agents/skills && cat unslop/SKILL.md"], loaded, "frontend"), "deny")
  assert.equal(decision("shell", [".agents/skills/../skills/unslop/SKILL.md"], loaded, "frontend"), "deny")
  assert.equal(decision("shell", ["cd ..; cd unslop"], loaded, "frontend"), "deny")
})

test("chained runner commands are denied", () => {
  assert.equal(
    decision(
      "shell",
      ["node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/page.html && node .agents/skills/unslop/scripts/story.mjs"],
      loaded,
      "frontend",
    ),
    "deny",
  )
  assert.equal(
    decision(
      "shell",
      ["node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/page.html; cat .agents/skills/unslop/SKILL.md"],
      loaded,
      "frontend",
    ),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/page.html || true"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/page.html > .exec/out"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/page.html `id`"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot $(pwd)/.exec/page.html"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/page.html\nrm -rf .exec"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/page.html extra"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/*/*.mjs snapshot .exec/page.html"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["cd .agents && node skills/*/scripts/snapshot.mjs"], loaded, "frontend"),
    "deny",
  )
})

test("the exact runner command is allowed after the gate", () => {
  assert.equal(decision("shell", [runner], loaded, "frontend"), "allow")
  assert.equal(decision("shell", [runner], loaded, "uiux-designer"), "allow")
  assert.equal(decision("shell", [runner], loaded, "reviewer"), "allow")
  assert.equal(decision("shell", [runner], loaded, "debugger"), "allow")
  assert.equal(decision("shell", [runner], loaded, "tester"), "allow")
  assert.equal(decision("shell", [runner], [], "frontend"), "deny")
  assert.equal(decision("shell", [runner], invoke, "frontend"), "deny")
  assert.equal(decision("shell", [runner], loaded, "backend"), "deny")
  assert.equal(
    decision("shell", ["node ./.opencode/scripts/unslop-sandbox.mjs snapshot .exec/page.html"], loaded, "frontend"),
    "allow",
  )
})

test("runner target validation rejects URLs, traversal, symlinks, and non-files", () => {
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot https://example.com"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot ../secret.html"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot /etc/passwd"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/linked.html"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/page.txt"], loaded, "frontend"),
    "deny",
  )
  assert.equal(
    decision("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/missing.html"], loaded, "frontend"),
    "deny",
  )
})

test("the outer guard passes projectRoot for symlink reads and edits", () => {
  assert.equal(isUnslopRequest("read", ["linked-skill.md"], root), true)
  assert.equal(isUnslopRequest("edit", ["linked-skill.md"], root), true)
  assert.equal(needsUnslopGate("read", ["linked-skill.md"], root), true)
  assert.equal(needsUnslopGate("edit", ["linked-skill.md"], root), true)
})

test("the outer guard detects wildcard shell forms", () => {
  assert.equal(needsUnslopGate("shell", ["node .opencode/*/*.mjs"], root), true)
  assert.equal(needsUnslopGate("shell", ["cd .agents && node skills/*/scripts/snapshot.mjs"], root), true)
  assert.equal(needsUnslopGate("shell", ["node .opencode/scripts/unslop-sandbox.mjs snapshot .exec/page.html"], root), true)
  assert.equal(needsUnslopGate("shell", ["git status --short"], root), false)
  assert.equal(needsUnslopGate("shell", ["node --experimental-strip-types --test tests/gate.test.mjs"], root), false)
})

test("the evaluator denies symlink reads without the gate and wildcard shell forms", () => {
  assert.equal(decision("read", ["linked-skill.md"], [], "frontend"), "deny")
  assert.equal(decision("edit", ["linked-skill.md"], loaded, "frontend"), "deny")
  assert.equal(decision("shell", ["node .opencode/*/*.mjs"], loaded, "frontend"), "deny")
  assert.equal(decision("shell", ["cd .agents && node skills/*/scripts/snapshot.mjs"], loaded, "frontend"), "deny")
  assert.equal(decision("read", ["linked-skill.md"], loaded, "frontend"), "allow")
})

test("unrelated shell commands still pass", () => {
  assert.equal(decision("shell", ["git status --short"], [], "frontend"), "pass")
  assert.equal(decision("shell", ["git status --short"], [], "backend"), "pass")
})
