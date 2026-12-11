"use server";

import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { auth } from "@/auth";
import { hashPassword, problemaContrasena, verifyPassword } from "@/lib/password";
import { registrar } from "@/lib/bitacora";

/** Cada usuario cambia su propia contraseña (pide la actual). */
export async function cambiarMiContrasena(fd: FormData) {
  const s = await auth();
  if (!s?.user?.id) return { ok: false, mensaje: "Sesión vencida" };
  const actual = String(fd.get("actual") ?? "");
  const nueva = String(fd.get("nueva") ?? "");
  const repetir = String(fd.get("repetir") ?? "");
  if (nueva !== repetir) return { ok: false, mensaje: "La nueva contraseña no coincide" };
  const problema = problemaContrasena(nueva);
  if (problema) return { ok: false, mensaje: problema };
  const [u] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, s.user.id));
  if (!u?.passwordHash || !(await verifyPassword(actual, u.passwordHash))) return { ok: false, mensaje: "La contraseña actual no es correcta" };
  await db.update(users).set({ passwordHash: await hashPassword(nueva) }).where(eq(users.id, s.user.id));
  await registrar("ADMIN", s.user.id, "cambiar_contrasena", null, null);
  return { ok: true, mensaje: "Contraseña actualizada" };
}
