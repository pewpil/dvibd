import { handleRequest } from "../../dist/server/server.js";

export default {
  fetch(request) {
    return handleRequest(request);
  },
  config: {
    path: "/*",
    preferStatic: true,
  },
};
