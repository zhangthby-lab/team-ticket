import type { Session } from "@team-ticket/auth";
import type { Database } from "@team-ticket/db";

export type Context = {
  session: Session | null;
  db: Database;
};
