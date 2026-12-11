import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { users, centros } from "@/lib/db/schema";
import type { UsuarioSemilla } from "./catalogos";

/** Inserta o actualiza usuarios por correo. */
export async function upsertUsuarios(lista: UsuarioSemilla[], adminsExtra: string[] = []) {
  const vals = lista.map((u) => ({ ...u, role: adminsExtra.includes(u.email) ? ("admin" as const) : u.role }));
  if (!vals.length) return 0;
  await db.insert(users).values(vals).onConflictDoUpdate({
    target: users.email,
    set: {
      name: sql`excluded.name`, nombreCorto: sql`excluded.nombre_corto`, cargo: sql`excluded.cargo`,
      movimiento: sql`excluded.movimiento`, supervisor: sql`excluded.supervisor`, modalidad: sql`excluded.modalidad`,
      role: sql`excluded.role`, activo: sql`excluded.activo`,
    },
  });
  return vals.length;
}

type CentroSemilla = typeof centros.$inferInsert & { tecnicoEmail: string | null };

/** Inserta o actualiza el catálogo de centros y enlaza el técnico por correo. No toca estado ni versiones. */
export async function upsertCentros(lista: CentroSemilla[]) {
  const idPorCorreo = new Map((await db.select({ id: users.id, email: users.email }).from(users)).map((u) => [u.email, u.id]));
  const vals = lista.map(({ tecnicoEmail, ...c }) => ({ ...c, tecnicoId: tecnicoEmail ? idPorCorreo.get(tecnicoEmail) ?? null : null }));
  for (let i = 0; i < vals.length; i += 500) {
    await db.insert(centros).values(vals.slice(i, i + 500)).onConflictDoUpdate({
      target: centros.codigo,
      set: {
        nombre: sql`excluded.nombre`, grupo: sql`excluded.grupo`, zona: sql`excluded.zona`,
        departamento: sql`excluded.departamento`, municipio: sql`excluded.municipio`, distrito: sql`excluded.distrito`,
        area: sql`excluded.area`, direccion: sql`excluded.direccion`, coordenadas: sql`excluded.coordenadas`,
        turno: sql`excluded.turno`, secciones: sql`excluded.secciones`, docentesNum: sql`excluded.docentes_num`,
        aulas: sql`excluded.aulas`, matricula: sql`excluded.matricula`, aulasIntegradas: sql`excluded.aulas_integradas`,
        plataforma: sql`excluded.plataforma`, faseOrigen: sql`excluded.fase_origen`, fase: sql`excluded.fase`,
        faseAlerta: sql`excluded.fase_alerta`, tipo: sql`excluded.tipo`, directorNombre: sql`excluded.director_nombre`,
        directorCorreo: sql`excluded.director_correo`, tecnicoNombre: sql`excluded.tecnico_nombre`,
        tecnicoId: sql`coalesce(excluded.tecnico_id, centros.tecnico_id)`, updatedAt: sql`now()`,
      },
    });
  }
  return { total: vals.length, conTecnico: vals.filter((c) => c.tecnicoId).length };
}
