import type { Context as ApiContext } from "@team-ticket/api/context";
import type { Context as HonoContext } from "hono";

import { auth, go } from "./services";

export type CreateContextOptions = {
  context: HonoContext;
};

export async function createContext({ context }: CreateContextOptions): Promise<ApiContext> {
  const session = await auth.api.getSession({
    headers: context.req.raw.headers,
  });
  return {
    go,
    session,
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
