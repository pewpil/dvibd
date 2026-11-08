import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "chat-context",
  async setup(ctx) {
    const excludeChatReplies = async (event: {
      readonly sessionID: Parameters<typeof ctx.session.context>[0]["sessionID"]
      messages: Array<{ id: string }>
    }): Promise<void> => {
      const messages = await ctx.session.context({ sessionID: event.sessionID })
      const excluded = new Set(
        messages
          .filter((message) => message.type === "assistant" && String(message.agent) === "chat")
          .map((message) => String(message.id)),
      )

      event.messages = event.messages.filter((message) => !excluded.has(String(message.id)))
    }

    const registrations = await Promise.all([
      ctx.session.hook("context", excludeChatReplies),
      ctx.session.hook("compaction", excludeChatReplies),
      ctx.session.hook("generate", excludeChatReplies),
      ctx.session.hook("title", excludeChatReplies),
    ])

    return async () => {
      await Promise.all(registrations.map((registration) => registration.dispose()))
    }
  },
})
