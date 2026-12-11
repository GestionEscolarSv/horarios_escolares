/**
 * Asigna la contraseña de un usuario desde la consola (sirve para el primer administrador).
 *
 *   npm run user:password -- correo@edu.gob.sv                 → genera una contraseña temporal y la muestra
 *   npm run user:password -- correo@edu.gob.sv "MiClave2027"   → usa la contraseña indicada
 *   npm run user:password -- correo@edu.gob.sv --admin         → además le da rol de administrador
 *
 * Si el correo no existe se crea el usuario (rol lectura, o admin con --admin).
 * Se recomienda no escribir la contraseña en el comando (queda en el historial): mejor dejar que se genere.
 */
import "dotenv/config";
import { eq } from "drizzle-orm";
import { db } from "../lib/db";
import { users } from "../lib/db/schema";
import { contrasenaTemporal, hashPassword, problemaContrasena } from "../lib/password";

async function main() {
  const args = process.argv.slice(2);
  const admin = args.includes("--admin");
  const [correoArg, passwordArg] = args.filter((a) => !a.startsWith("--"));
  if (!correoArg) {
    console.error("Uso: npm run user:password -- correo@edu.gob.sv [contraseña] [--admin]");
    process.exit(1);
  }
  const dominio = process.env.AUTH_ALLOWED_DOMAIN ?? "edu.gob.sv";
  const email = correoArg.includes("@") ? correoArg.trim().toLowerCase() : `${correoArg.trim().toLowerCase()}@${dominio}`;
  if (!email.endsWith(`@${dominio}`)) {
    console.error(`El correo debe ser @${dominio}`);
    process.exit(1);
  }
  const password = passwordArg ?? contrasenaTemporal();
  const problema = problemaContrasena(password);
  if (problema) {
    console.error(problema);
    process.exit(1);
  }
  const passwordHash = await hashPassword(password);
  const [existe] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existe) {
    await db.update(users).set({ passwordHash, ...(admin ? { role: "admin" as const, activo: true } : {}) }).where(eq(users.id, existe.id));
    console.log(`✓ Contraseña actualizada para ${email}${admin ? " (rol admin)" : ""}`);
  } else {
    await db.insert(users).values({ email, name: email, role: admin ? "admin" : "lectura", activo: true, passwordHash });
    console.log(`✓ Usuario creado: ${email} (${admin ? "admin" : "lectura"})`);
  }
  if (!passwordArg) console.log(`  Contraseña temporal: ${password}`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
