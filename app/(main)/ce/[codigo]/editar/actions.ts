"use server";

import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { centros } from "@/lib/db/schema";
import { auth } from "@/auth";
import { puedeEditar } from "@/lib/session";
import { lockValido, liberarLock } from "@/lib/lock";
import { getActiveRules } from "@/lib/rules";
import { validar, calcularIndicadores } from "@/lib/validate";
import { guardarBorradorVersion, crearVersion, ultimaVersion } from "@/lib/versiones";
import { reservarTarea, sincronizarReservas, liberarTarea } from "@/lib/reservas";
import { registrar } from "@/lib/bitacora";
import type { DatosVersion, Jornada } from "@/lib/engine/types";

type R<T = object> = ({ ok: true } & T) | { ok: false; status: number; mensaje: string };

async function guard(codigo: string, token: string): Promise<{ userId: string } | { ok: false; status: number; mensaje: string }> {
  const s = await auth();
  if (!s?.user?.id) return { ok: false, status: 401, mensaje: "Sesión vencida" };
  if (!puedeEditar(s.user.role)) return { ok: false, status: 403, mensaje: "Sin permiso para editar" };
  if (!(await lockValido(codigo, token, s.user.id))) return { ok: false, status: 409, mensaje: "Perdiste el bloqueo de este CE: el editor pasa a solo lectura" };
  return { userId: s.user.id };
}

/** Autoguardado del borrador (cada 20 s y al salir). Sincroniza la ocupación global del CE. */
export async function guardarBorrador(codigo: string, token: string, datos: DatosVersion, resumenCambios: string[] = []): Promise<R<{ conflictos: string[]; numero: number }>> {
  const g = await guard(codigo, token);
  if ("ok" in g) {
    // TF-34: si perdió el bloqueo, su borrador queda en la bitácora
    const s = await auth();
    if (g.status === 409 && s?.user?.id) await registrar(codigo, s.user.id, "borrador_sin_bloqueo", null, { datos, resumenCambios });
    return g;
  }
  const { version, data: rd } = await getActiveRules();
  const conflictos = await sincronizarReservas(datos, g.userId);
  const ind = calcularIndicadores(datos, rd);
  const v = await guardarBorradorVersion(codigo, datos, ind, version, g.userId);
  if (resumenCambios.length) await registrar(codigo, g.userId, "editar", null, { cambios: resumenCambios.slice(-100) });
  return { ok: true, conflictos: conflictos.map((c) => c.mensaje), numero: v.numero };
}

/** HU-07: reserva inmediata en transacción al asignar un docente a una tarea. */
export async function asignarDocente(codigo: string, token: string, datos: DatosVersion, tareaId: string, docenteId: string): Promise<R> {
  const g = await guard(codigo, token);
  if ("ok" in g) return g;
  const { data: rd } = await getActiveRules();
  const r = await reservarTarea(datos, tareaId, docenteId, g.userId, rd.limites.horasPorJornada);
  if (!r.ok) return { ok: false, status: 409, mensaje: r.mensaje };
  await registrar(codigo, g.userId, "asignar_docente", null, { tareaId, docenteId });
  return { ok: true };
}

export async function quitarDocente(codigo: string, token: string, datos: DatosVersion, tareaId: string): Promise<R> {
  const g = await guard(codigo, token);
  if ("ok" in g) return g;
  const t = datos.tareas.find((x) => x.id === tareaId);
  const s = datos.secciones.find((x) => x.id === t?.seccionId);
  if (t?.docenteId && s) {
    const bloques = datos.plan.filter((c) => c.tareaId === tareaId).map((c) => ({ dia: c.dia, bloque: c.bloque }));
    await liberarTarea(codigo, t.docenteId, s.jornada as Jornada, bloques);
    await registrar(codigo, g.userId, "quitar_docente", { tareaId, docenteId: t.docenteId }, null);
  }
  return { ok: true };
}

/** HU-10: valida en el servidor, crea la versión inmutable y libera el bloqueo. */
export async function marcarLista(codigo: string, token: string, datos: DatosVersion): Promise<R<{ numero: number }>> {
  const g = await guard(codigo, token);
  if ("ok" in g) return g;
  const { version, data: rd } = await getActiveRules();
  const duras = validar(datos, rd).filter((v) => v.severidad === "dura");
  if (duras.length) return { ok: false, status: 422, mensaje: `Hay ${duras.length} violaciones duras: ${duras[0].mensaje}` };
  const conflictos = await sincronizarReservas(datos, g.userId);
  if (conflictos.length) return { ok: false, status: 409, mensaje: conflictos[0].mensaje };
  const v = await crearVersion(codigo, datos, calcularIndicadores(datos, rd), "lista", version, g.userId);
  await liberarLock(codigo, token);
  await registrar(codigo, g.userId, "marcar_lista", null, { version: v.numero });
  return { ok: true, numero: v.numero };
}

/** HU-12: restaurar una versión anterior (crea una versión nueva en borrador). */
export async function restaurarVersion(codigo: string, numero: number): Promise<R<{ numero: number }>> {
  const s = await auth();
  if (!s?.user?.id || !["coordinacion", "admin", "tecnico"].includes(s.user.role)) return { ok: false, status: 403, mensaje: "Sin permiso" };
  const { versionPorNumero } = await import("@/lib/versiones");
  const v = await versionPorNumero(codigo, numero);
  if (!v) return { ok: false, status: 404, mensaje: "Versión no encontrada" };
  const actual = await ultimaVersion(codigo);
  const { version, data: rd } = await getActiveRules();
  const datos = v.datos as DatosVersion;
  const nueva = await crearVersion(codigo, datos, calcularIndicadores(datos, rd), "borrador", version, s.user.id);
  await sincronizarReservas(datos, s.user.id);
  await registrar(codigo, s.user.id, "restaurar_version", { version: actual?.numero }, { restaurada: numero, nueva: nueva.numero });
  return { ok: true, numero: nueva.numero };
}

export async function centroExiste(codigo: string) {
  const [c] = await db.select({ c: centros.codigo }).from(centros).where(eq(centros.codigo, codigo));
  return !!c;
}
