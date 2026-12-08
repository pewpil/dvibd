import { realpathSync, statSync } from "node:fs"
import { isAbsolute, posix, resolve, sep } from "node:path"

export type GateEffect = "allow" | "deny" | "pass"

export interface GateMessage {
  readonly type: string
  readonly text?: string
  readonly skill?: string
}

export interface GateRequest {
  readonly action: string
  readonly resources: readonly string[]
  readonly messages: readonly GateMessage[]
  readonly agent?: string
  readonly projectRoot?: string
}

export interface GateDecision {
  readonly effect: GateEffect
  readonly message?: string
}

export const COMMAND_MARKER: string = "UNSLOP_GATE_COMMAND_V1"
export const APPROPRIATE_AGENTS: ReadonlySet<string> = new Set([
  "frontend",
  "uiux-designer",
  "reviewer",
  "planner",
  "debugger",
  "tester",
])

const SKILL: string = "unslop"
const SECURITY_SKILLS: readonly string[] = ["security-and-hardening", "security-review"]
const RUNNER_COMMAND: RegExp = /^node[ \t]+(?:\.\/)?\.opencode\/scripts\/unslop-sandbox\.mjs[ \t]+snapshot[ \t]+([A-Za-z0-9._\-\/]+)[ \t]*$/
const SUSPECT: RegExp = /unslop|\.agents|skills\/|\.opencode|agents\/skills/i
const OPENCODE_GLOB: RegExp = /\.opencode[^\n]*[*?\[]/

const normalize = (value: string): string => value.replaceAll("\\", "/")

const pathTouchesSkill = (resource: string, projectRoot?: string): boolean => {
  const normalized: string = posix.normalize(normalize(resource))
  if (normalized.includes(".agents/skills") || normalized.includes("unslop/")) {
    return true
  }
  if (projectRoot === undefined) return false
  try {
    const root: string = realpathSync(projectRoot)
    const skillRoot: string = realpathSync(resolve(root, ".agents", "skills", "unslop"))
    const real: string = realpathSync(resolve(root, normalized))
    return real === skillRoot || real.startsWith(`${skillRoot}${sep}`)
  } catch {
    return false
  }
}

const hasParentSegment = (target: string): boolean => target.split("/").includes("..")

const validateRunnerTarget = (projectRoot: string | undefined, target: string): string | undefined => {
  if (projectRoot === undefined) return "the unslop sandbox runner requires a project root."
  if (hasParentSegment(target)) return "the unslop sandbox runner target may not use parent-directory traversal."
  const normalized: string = posix.normalize(target)
  if (normalized === "." || posix.isAbsolute(normalized) || normalized.endsWith("/")) {
    return "the unslop sandbox runner target must be one relative local file."
  }
  try {
    const root: string = realpathSync(projectRoot)
    const lexical: string = resolve(root, normalized)
    const real: string = realpathSync(lexical)
    if (real !== lexical) return "the unslop sandbox runner target must not be a symlink or use a symlinked parent."
    if (!real.startsWith(`${root}${sep}`)) return "the unslop sandbox runner target must stay inside the project."
    if (!statSync(real).isFile()) return "the unslop sandbox runner target must be a file."
    if (!/\.html?$/i.test(real)) return "the unslop sandbox runner target must be an HTML file."
    return undefined
  } catch {
    return "the unslop sandbox runner target does not resolve to a real local file."
  }
}

const matchesUnslopShell = (resource: string): boolean => {
  const command: string = normalize(resource)
  return SUSPECT.test(command) || OPENCODE_GLOB.test(command)
}

export const isUnslopRequest = (
  action: string,
  resources: readonly string[],
  projectRoot?: string,
): boolean => {
  if (action === "skill") return resources.some((resource: string): boolean => resource === SKILL)
  if (action === "read" || action === "edit") {
    return resources.some((resource: string): boolean => pathTouchesSkill(resource, projectRoot))
  }
  if (action === "shell") return resources.some(matchesUnslopShell)
  return false
}

export const needsUnslopGate = (
  action: string,
  resources: readonly string[],
  projectRoot?: string,
): boolean => {
  if (action === "shell") return resources.some(matchesUnslopShell)
  return isUnslopRequest(action, resources, projectRoot)
}

const shellProblem = (resources: readonly string[], projectRoot?: string): string | undefined => {
  for (const resource of resources) {
    const command: string = normalize(resource)
    if (!SUSPECT.test(command)) continue
    const runner = RUNNER_COMMAND.exec(command)
    if (runner !== null) {
      const problem: string | undefined = validateRunnerTarget(projectRoot, runner[1])
      if (problem !== undefined) return problem
      continue
    }
    return "only the exact `node .opencode/scripts/unslop-sandbox.mjs snapshot <one-local-file>` command is allowed; direct, chained, relative, verifier, and script shell access is blocked."
  }
  return undefined
}

const invocationIndex = (messages: readonly GateMessage[]): number | undefined => {
  let invokedAt: number | undefined
  messages.forEach((message: GateMessage, index: number): void => {
    if (message.type !== "user") return
    if (!message.text?.includes(COMMAND_MARKER)) return
    invokedAt = index
  })
  return invokedAt
}

const securityLoaded = (messages: readonly GateMessage[], invokedAt: number): boolean => {
  const loaded: Set<string> = new Set<string>()
  for (let index: number = invokedAt + 1; index < messages.length; index += 1) {
    const message: GateMessage = messages[index]
    if (message.type !== "skill") continue
    if (typeof message.skill === "string") loaded.add(message.skill)
  }
  return SECURITY_SKILLS.every((skill: string): boolean => loaded.has(skill))
}

export const evaluateUnslopRequest = (request: GateRequest): GateDecision => {
  if (request.action === "shell" && request.resources.some((resource: string): boolean => OPENCODE_GLOB.test(normalize(resource)))) {
    return {
      effect: "deny",
      message: "wildcard shell access to .opencode is blocked; use an exact path.",
    }
  }
  if (!isUnslopRequest(request.action, request.resources, request.projectRoot)) return { effect: "pass" }
  if (request.action === "edit") {
    return { effect: "deny", message: "unslop skill files are read-only in this project." }
  }
  if (request.agent === undefined || !APPROPRIATE_AGENTS.has(request.agent)) {
    return {
      effect: "deny",
      message: "only frontend, uiux-designer, reviewer, planner, debugger, and tester may request unslop through /unslop.",
    }
  }
  if (request.action === "shell") {
    const problem: string | undefined = shellProblem(request.resources, request.projectRoot)
    if (problem !== undefined) return { effect: "deny", message: problem }
  }
  const invokedAt: number | undefined = invocationIndex(request.messages)
  if (invokedAt === undefined) {
    return {
      effect: "deny",
      message: "unslop requires the /unslop command; direct skill, file, and script access is blocked.",
    }
  }
  if (!securityLoaded(request.messages, invokedAt)) {
    return {
      effect: "deny",
      message: "unslop requires security-and-hardening and security-review to be loaded after /unslop.",
    }
  }
  return { effect: "allow" }
}
