import { Pool as NeonPool, neonConfig } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-serverless";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import ws from "ws";
import * as schema from "./schema";

/**
 * Producción: Neon con WebSocket Pool (soporta transacciones para bloqueos y reservas).
 * Desarrollo local: si DATABASE_URL apunta a localhost se usa node-postgres.
 */
type DB = ReturnType<typeof drizzleNeon<typeof schema>>;
const g = globalThis as unknown as { __db?: DB };

function createDb(): DB {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Falta la variable DATABASE_URL");
  if (/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require("pg") as typeof import("pg");
    return drizzlePg(new Pool({ connectionString: url }), { schema }) as unknown as DB;
  }
  if (typeof WebSocket === "undefined") neonConfig.webSocketConstructor = ws;
  return drizzleNeon(new NeonPool({ connectionString: url }), { schema });
}

/** Cliente perezoso: no abre conexión durante el build. */
export const db = new Proxy({} as DB, {
  get(_t, prop) {
    if (!g.__db) g.__db = createDb();
    const v = Reflect.get(g.__db as object, prop);
    return typeof v === "function" ? v.bind(g.__db) : v;
  },
});

export { schema };
