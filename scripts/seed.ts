/**
 * Carga las semillas en la base de datos:
 *   1. Tabla users   ← data/usuarios.json  (Personal CGE 2026)
 *   2. Tabla centros ← data/centros.json   (Archivo Maestro), enlazando el técnico asignado
 *   3. Primera versión de reglas (si no existe)
 * Uso: npm run db:migrate && npm run db:seed
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { db } from "../lib/db";
import { rules } from "../lib/db/schema";
import { DEFAULT_RULES } from "../lib/rules/default";
import { upsertUsuarios, upsertCentros } from "../lib/import/upsert";

const data = (f: string) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", f), "utf8"));

async function main() {
  const admins = (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  console.log(`✓ ${await upsertUsuarios(data("usuarios.json"), admins)} usuarios`);
  const c = await upsertCentros(data("centros.json"));
  console.log(`✓ ${c.total} centros (${c.conTecnico} con técnico)`);
  const [existe] = await db.select({ v: rules.version }).from(rules).limit(1);
  if (!existe) {
    await db.insert(rules).values({ data: DEFAULT_RULES, activa: true, autorId: null });
    console.log("✓ reglas v1");
  }
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
