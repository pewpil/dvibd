// The demo build keeps the chat surface entirely client-side. The original
// HTTP client is replaced by the in-memory store in `demo.ts`; this module
// remains as the stable import path for callers.
export {
  createDirectConversation,
  fetchInfo,
  fetchMessages,
  fetchWorkspace,
  joinConversation,
  leaveConversation,
  markRead,
  searchUsers,
  sendMessage,
  setMute,
  uploadFile,
} from "./demo";
