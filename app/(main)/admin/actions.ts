"use server";

import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { users, centros, ROLES, type Rol } from "@/lib/db/schema";
import { auth } from "@/auth";
import { parsePersonal, parseMaestro } from "@/lib/import/catalogos";
import { upsertUsuarios, upsertCentros } from "@/lib/import/upsert";
import { registrar } from "@/lib/bitacora";
import { decodeText } from "@/lib/import/planta";
import { ALLOWED_DOMAIN } from "@/auth.config";

async function exigir(...roles: Rol[]) {
  const s = await auth();
  if (!s?.user?.id || !roles.includes(s.user.role)) throw new Error("Sin permiso");
  return s.user;
}

/* ───── Usuarios (solo admin) ───── */
export async function actualizarUsuario(id: string, cambios: { role?: Rol; activo?: boolean; nombreCorto?: string }) {
  const u = await exigir("admin");
  if (cambios.role && !ROLES.includes(cambios.role)) throw new Error("Rol inválido");
  const [antes] = await db.select().from(users).where(eq(users.id, id));
  await db.update(users).set(cambios).where(eq(users.id, id));
  await registrar("ADMIN", u.id, "usuario_actualizado", { email: antes?.email, role: antes?.role, activo: antes?.activo }, cambios);
  revalidatePath("/admin/usuarios");
}

export async function crearUsuario(fd: FormData) {
  const u = await exigir("admin");
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const name = String(fd.get("name") ?? "").trim();
  const role = String(fd.get("role") ?? "lectura") as Rol;
  if (!email.endsWith(`@${ALLOWED_DOMAIN}`)) return { ok: false, mensaje: `El correo debe ser @${ALLOWED_DOMAIN}` };
  if (!name) return { ok: false, mensaje: "Falta el nombre" };
  await db.insert(users).values({ email, name, nombreCorto: String(fd.get("nombreCorto") ?? "") || null, cargo: String(fd.get("cargo") ?? "") || null, role, activo: true })
    .onConflictDoUpdate({ target: users.email, set: { name, role, activo: true } });
  await registrar("ADMIN", u.id, "usuario_creado", null, { email, role });
  revalidatePath("/admin/usuarios");
  return { ok: true, mensaje: `Usuario ${email} guardado` };
}

export async function importarPersonal(fd: FormData) {
  const u = await exigir("admin");
  const f = fd.get("file");
  if (!(f instanceof File)) return { ok: false, mensaje: "Falta el archivo" };
  const lista = parsePersonal(decodeText(new Uint8Array(await f.arrayBuffer())));
  if (!lista.length) return { ok: false, mensaje: "No se encontraron filas con correo @edu.gob.sv (¿columna 'Correo @edu.gob.sv'?)" };
  const n = await upsertUsuarios(lista);
  await registrar("ADMIN", u.id, "importar_personal", null, { archivo: f.name, usuarios: n });
  revalidatePath("/admin/usuarios");
  return { ok: true, mensaje: `${n} usuarios importados o actualizados` };
}

/* ───── Catálogo de centros (admin y coordinación) ───── */
export async function importarMaestro(fd: FormData) {
  const u = await exigir("admin", "coordinacion");
  const f = fd.get("file");
  if (!(f instanceof File)) return { ok: false, mensaje: "Falta el archivo" };
  const usuarios = await db.select({ email: users.email, name: users.name, nombreCorto: users.nombreCorto }).from(users);
  const { centros: lista, sinTecnico } = parseMaestro(decodeText(new Uint8Array(await f.arrayBuffer())), usuarios);
  if (!lista.length) return { ok: false, mensaje: "No se encontraron filas con 'CODIGO CE'" };
  const r = await upsertCentros(lista);
  await registrar("ADMIN", u.id, "importar_maestro", null, { archivo: f.name, ...r });
  revalidatePath("/admin/centros");
  return { ok: true, mensaje: `${r.total} centros importados (${r.conTecnico} con técnico).${sinTecnico.length ? ` Técnicos sin usuario: ${sinTecnico.join(", ")}` : ""}` };
}

/** Clasificación de centros: Código del Centro + Ruta Curricular Asignada → fase de G1 y G2 (2.3). */
export async function importarClasificacion(fd: FormData) {
  const u = await exigir("admin", "coordinacion");
  const f = fd.get("file");
  if (!(f instanceof File)) return { ok: false, mensaje: "Falta el archivo" };
  const Papa = (await import("papaparse")).default;
  const filas = Papa.parse<Record<string, string>>(decodeText(new Uint8Array(await f.arrayBuffer())), { header: true, skipEmptyLines: true, transformHeader: (h) => h.trim() }).data;
  let n = 0;
  for (const r of filas) {
    const codigo = (r["Código del Centro"] ?? r["Codigo del Centro"] ?? r["CODIGO CE"] ?? "").trim();
    const fase = parseInt((r["Ruta Curricular Asignada"] ?? "").replace(/\D/g, ""), 10);
    if (!codigo || ![1, 2, 3].includes(fase)) continue;
    await db.update(centros).set({ fase, faseAlerta: false }).where(sql`${centros.codigo} = ${codigo} AND ${centros.grupo} IN ('B1','B2')`);
    n++;
  }
  await registrar("ADMIN", u.id, "importar_clasificacion", null, { archivo: f.name, filas: n });
  revalidatePath("/admin/centros");
  return { ok: true, mensaje: `${n} filas de clasificación aplicadas (solo G1 y G2)` };
}

export async function actualizarCentro(codigo: string, cambios: { tecnicoId?: string | null; fase?: number; tipo?: "CENTRO ESCOLAR" | "COMPLEJO" | "INSTITUTO" }) {
  const u = await exigir("admin", "coordinacion");
  const [antes] = await db.select().from(centros).where(eq(centros.codigo, codigo));
  await db.update(centros).set({ ...cambios, ...(cambios.fase ? { faseAlerta: false } : {}), updatedAt: sql`now()` }).where(eq(centros.codigo, codigo));
  await registrar(codigo, u.id, "centro_actualizado", { tecnicoId: antes?.tecnicoId, fase: antes?.fase, tipo: antes?.tipo }, cambios);
  revalidatePath("/admin/centros");
}
