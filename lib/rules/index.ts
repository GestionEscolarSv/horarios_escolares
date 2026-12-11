import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { rules } from "@/lib/db/schema";
import { DEFAULT_RULES, type RulesData } from "./default";

export * from "./helpers";

export async function getActiveRules(): Promise<{ version: number; data: RulesData }> {
  const [r] = await db.select().from(rules).where(eq(rules.activa, true)).orderBy(desc(rules.version)).limit(1);
  if (!r) return { version: 0, data: DEFAULT_RULES };
  return { version: r.version, data: { ...DEFAULT_RULES, ...(r.data as RulesData) } };
}
