import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { reservas, users } from "@/lib/db/schema";
import type { DatosVersion, Jornada, ReservaExterna } from "@/lib/engine/types";
import { DEFAULT_RULES } from "@/lib/rules/default";
import { nombreBloque } from "@/lib/validate";

/** Bloques que ocupan estos docentes en OTROS CE (gris en el editor, bloqueos para el motor). */
export async function externosDe(centro: string, docenteIds: string[]): Promise<ReservaExterna[]> {
  if (!docenteIds.length) return [];
  const r = await db
    .select({ docenteId: reservas.docenteId, jornada: reservas.jornada, dia: reservas.dia, bloque: reservas.bloque, centro: reservas.centro, seccionId: reservas.seccionId, asignatura: reservas.asignatura, usuario: users.nombreCorto })
    .from(reservas).leftJoin(users, eq(users.id, reservas.userId))
    .where(and(ne(reservas.centro, centro), inArray(reservas.docenteId, docenteIds)));
  return r.map((x) => ({ ...x, jornada: x.jornada as Jornada }));
}

export interface ConflictoReserva { docenteId: string; jornada: string; dia: number; bloque: number; centro: string; usuario: string | null; mensaje: string }

/** Filas de reserva que corresponden al plan del CE. */
export function filasReserva(d: DatosVersion, userId: string) {
  const sec = new Map(d.secciones.map((s) => [s.id, s]));
  const tar = new Map(d.tareas.map((t) => [t.id, t]));
  const out = new Map<string, typeof reservas.$inferInsert>();
  for (const c of d.plan) {
    const t = tar.get(c.tareaId);
    const s = sec.get(c.seccionId);
    if (!t?.docenteId || !s) continue;
    const k = `${t.docenteId}|${s.jornada}|${c.dia}|${c.bloque}`;
    if (!out.has(k)) out.set(k, { docenteId: t.docenteId, jornada: s.jornada, dia: c.dia, bloque: c.bloque, centro: d.centro.codigo, seccionId: s.id, asignatura: t.asignatura, userId });
  }
  return [...out.values()];
}

/**
 * Sincroniza en una transacción la ocupación global del CE. La PK (docente, jornada, día, bloque)
 * impide que otro CE tenga el mismo bloque: los que chocan se devuelven como conflicto (TF-36/37).
 */
export async function sincronizarReservas(d: DatosVersion, userId: string): Promise<ConflictoReserva[]> {
  const filas = filasReserva(d, userId);
  return db.transaction(async (tx) => {
    await tx.delete(reservas).where(eq(reservas.centro, d.centro.codigo));
    const conflictos: ConflictoReserva[] = [];
    for (let i = 0; i < filas.length; i += 500) {
      const lote = filas.slice(i, i + 500);
      const ok = await tx.insert(reservas).values(lote).onConflictDoNothing().returning({ docenteId: reservas.docenteId, jornada: reservas.jornada, dia: reservas.dia, bloque: reservas.bloque });
      const okSet = new Set(ok.map((x) => `${x.docenteId}|${x.jornada}|${x.dia}|${x.bloque}`));
      for (const f of lote.filter((x) => !okSet.has(`${x.docenteId}|${x.jornada}|${x.dia}|${x.bloque}`))) {
        const [otro] = await tx.select({ centro: reservas.centro, usuario: users.nombreCorto }).from(reservas).leftJoin(users, eq(users.id, reservas.userId))
          .where(and(eq(reservas.docenteId, f.docenteId), eq(reservas.jornada, f.jornada), eq(reservas.dia, f.dia), eq(reservas.bloque, f.bloque)));
        conflictos.push({
          docenteId: f.docenteId, jornada: f.jornada, dia: f.dia, bloque: f.bloque, centro: otro?.centro ?? "?", usuario: otro?.usuario ?? null,
          mensaje: `Este docente ya fue asignado en el CE ${otro?.centro ?? "?"} el ${nombreBloque(f.dia, f.bloque, DEFAULT_RULES)}${otro?.usuario ? ` por ${otro.usuario}` : ""}`,
        });
      }
    }
    return conflictos;
  });
}

/** HU-07: reserva inmediata al asignar un docente a una tarea, con control de 25 h por jornada. */
export async function reservarTarea(
  d: DatosVersion, tareaId: string, docenteId: string, userId: string, maxHoras: number,
): Promise<{ ok: true } | { ok: false; mensaje: string }> {
  const t = d.tareas.find((x) => x.id === tareaId);
  const s = d.secciones.find((x) => x.id === t?.seccionId);
  if (!t || !s) return { ok: false, mensaje: "Tarea no encontrada" };
  const unidad = s.aula ? d.secciones.filter((x) => x.aula === s.aula).map((x) => x.id) : [s.id];
  const tareasAfectadas = s.titular ? d.tareas.filter((x) => unidad.includes(x.seccionId)).map((x) => x.id) : [t.id];
  const bloques = new Map<string, { dia: number; bloque: number; seccionId: string; asignatura: string }>();
  for (const c of d.plan.filter((c) => tareasAfectadas.includes(c.tareaId))) {
    const tt = d.tareas.find((x) => x.id === c.tareaId)!;
    bloques.set(`${c.dia}|${c.bloque}`, { dia: c.dia, bloque: c.bloque, seccionId: c.seccionId, asignatura: tt.asignatura });
  }
  try {
    return await db.transaction(async (tx) => {
      // bloquea las reservas actuales del docente en la jornada (5.4)
      const actuales = await tx.execute(sql`SELECT centro, dia, bloque FROM reservas_docente WHERE docente_id = ${docenteId} AND jornada = ${s.jornada} FOR UPDATE`);
      const rows = ((actuales as unknown as { rows?: { centro: string; dia: number; bloque: number }[] }).rows ?? []) as { centro: string; dia: number; bloque: number }[];
      const propias = rows.filter((r) => r.centro === d.centro.codigo && bloques.has(`${r.dia}|${r.bloque}`)).length;
      if (rows.length - propias + bloques.size > maxHoras)
        return { ok: false as const, mensaje: `Rechazado: superaría ${maxHoras} h en la jornada de la ${s.jornada === "M" ? "mañana" : "tarde"}` };
      for (const b of bloques.values()) {
        const r = await tx.insert(reservas).values({ docenteId, jornada: s.jornada, dia: b.dia, bloque: b.bloque, centro: d.centro.codigo, seccionId: b.seccionId, asignatura: b.asignatura, userId })
          .onConflictDoNothing().returning({ c: reservas.centro });
        if (!r.length) {
          const [otro] = await tx.select({ centro: reservas.centro, usuario: users.nombreCorto, seccion: reservas.seccionId }).from(reservas).leftJoin(users, eq(users.id, reservas.userId))
            .where(and(eq(reservas.docenteId, docenteId), eq(reservas.jornada, s.jornada), eq(reservas.dia, b.dia), eq(reservas.bloque, b.bloque)));
          if (otro?.centro === d.centro.codigo && unidad.includes(otro.seccion)) continue;
          throw new Error(otro?.centro === d.centro.codigo
            ? `Choque: el docente ya tiene clase el ${nombreBloque(b.dia, b.bloque, DEFAULT_RULES)} en este CE`
            : `Este docente ya fue asignado en el CE ${otro?.centro} el ${nombreBloque(b.dia, b.bloque, DEFAULT_RULES)}${otro?.usuario ? ` por ${otro.usuario}` : ""}`);
        }
      }
      return { ok: true as const };
    });
  } catch (e) {
    return { ok: false, mensaje: (e as Error).message };
  }
}

export async function liberarTarea(centro: string, docenteId: string, jornada: Jornada, bloques: { dia: number; bloque: number }[]) {
  for (const b of bloques)
    await db.delete(reservas).where(and(eq(reservas.centro, centro), eq(reservas.docenteId, docenteId), eq(reservas.jornada, jornada), eq(reservas.dia, b.dia), eq(reservas.bloque, b.bloque)));
}
