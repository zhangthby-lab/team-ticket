import { createGoClient } from "@team-ticket/api/go-client";
import { createAuth } from "@team-ticket/auth";
import { createDb } from "@team-ticket/db";

import { ENV } from "./env.server";

export const db = createDb(ENV);
export const auth = createAuth(ENV, db);
export const go = createGoClient(ENV);
