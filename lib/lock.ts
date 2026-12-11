import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export const LOCK_MINUTES = 2;
export const MAX_LOCKS_POR_USUARIO = 3;

export interface LockInfo { centro: string; userId: string; token: string; acquiredAt: Date; expiresAt: Date; nombre: string | null }

type Row = Record<string, unknown>;
const rows = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? (r as Row[]));

/** 5.5 Tomar: libre, vencido o ya del mismo usuario (SQL atómico, TF-35). */
export async function tomarLock(centro: string, userId: string): Promise<{ ok: true; token: string } | { ok: false; holder: LockInfo | null; motivo: "ocupado" | "limite" }> {
  const activos = rows(await db.execute(sql`SELECT count(*)::int AS n FROM ce_locks WHERE user_id = ${userId} AND expires_at > now() AND centro <> ${centro}`));
  if (Number(activos[0]?.n ?? 0) >= MAX_LOCKS_POR_USUARIO) return { ok: false, holder: null, motivo: "limite" };
  const r = rows(await db.execute(sql`
    INSERT INTO ce_locks (centro, user_id, token, acquired_at, expires_at)
    VALUES (${centro}, ${userId}, gen_random_uuid(), now(), now() + interval '2 minutes')
    ON CONFLICT (centro) DO UPDATE
      SET user_id = EXCLUDED.user_id,
          token = CASE WHEN ce_locks.user_id = EXCLUDED.user_id AND ce_locks.expires_at >= now() THEN ce_locks.token ELSE EXCLUDED.token END,
          acquired_at = CASE WHEN ce_locks.user_id = EXCLUDED.user_id AND ce_locks.expires_at >= now() THEN ce_locks.acquired_at ELSE now() END,
          expires_at = EXCLUDED.expires_at
      WHERE ce_locks.expires_at < now() OR ce_locks.user_id = EXCLUDED.user_id
    RETURNING token`));
  if (r[0]?.token) return { ok: true, token: String(r[0].token) };
  return { ok: false, holder: await verLock(centro), motivo: "ocupado" };
}

export async function verLock(centro: string): Promise<LockInfo | null> {
  const r = rows(await db.execute(sql`
    SELECT l.centro, l.user_id, l.token, l.acquired_at, l.expires_at, coalesce(u.nombre_corto, u.name) AS nombre
    FROM ce_locks l LEFT JOIN users u ON u.id = l.user_id
    WHERE l.centro = ${centro} AND l.expires_at > now()`));
  const x = r[0];
  if (!x) return null;
  return { centro: String(x.centro), userId: String(x.user_id), token: String(x.token), acquiredAt: new Date(x.acquired_at as string), expiresAt: new Date(x.expires_at as string), nombre: (x.nombre as string) ?? null };
}

/** Latido: renueva solo si el token coincide. */
export async function renovarLock(centro: string, token: string) {
  const r = rows(await db.execute(sql`UPDATE ce_locks SET expires_at = now() + interval '2 minutes' WHERE centro = ${centro} AND token = ${token}::uuid AND expires_at > now() RETURNING token`));
  return r.length > 0;
}

export async function liberarLock(centro: string, token: string | null, force = false) {
  if (force) await db.execute(sql`DELETE FROM ce_locks WHERE centro = ${centro}`);
  else await db.execute(sql`DELETE FROM ce_locks WHERE centro = ${centro} AND token = ${token}::uuid`);
}

/** Escritura protegida: verifica token vigente. */
export async function lockValido(centro: string, token: string, userId: string) {
  const r = rows(await db.execute(sql`SELECT 1 FROM ce_locks WHERE centro = ${centro} AND token = ${token}::uuid AND user_id = ${userId} AND expires_at > now()`));
  return r.length > 0;
}

export function horaCorta(d: Date) {
  return d.toLocaleTimeString("es-SV", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/El_Salvador" });
}
