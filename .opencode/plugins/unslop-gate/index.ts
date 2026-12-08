import { Plugin } from "@opencode/plugin"
import { evaluateUnslopRequest, needsUnslopGate } from "./gate.ts"
import type { GateDecision, GateMessage } from "./gate.ts"

interface PermissionEvaluation {
  readonly sessionID: string
  readonly agent?: string
  readonly action: string
  readonly resources: readonly string[]
  readonly metadata?: Record<string, unknown>
  readonly source?: { type: "tool"; messageID: string; id: string }
  effect: "allow" | "ask" | "deny"
  message?: string
}

export default Plugin.define({
  id: "unslop-gate",
  async setup(ctx) {
    const projectRoot: string = ctx.location.directory
    const evaluate = async (event: PermissionEvaluation): Promise<void> => {
      if (!needsUnslopGate(event.action, event.resources, projectRoot)) return
      const messages: readonly GateMessage[] = await ctx.session.context({ sessionID: event.sessionID })
      const decision: GateDecision = evaluateUnslopRequest({
        action: event.action,
        resources: event.resources,
        messages,
        agent: event.agent,
        projectRoot,
      })
      if (decision.effect === "pass") return
      event.effect = decision.effect
      event.message = decision.message
    }

    const registration = await ctx.permission.hook("evaluate", evaluate)

    return async (): Promise<void> => {
      await registration.dispose()
    }
  },
})
