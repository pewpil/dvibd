import { query } from "@solidjs/router";

export interface AppStatus {
  app: string;
  status: "ok";
}

export const getAppStatus = query(async (): Promise<AppStatus> => {
  "use server";
  return { app: "message", status: "ok" };
}, "app-status");
