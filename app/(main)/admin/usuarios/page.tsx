import { asc, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { requireRole } from "@/lib/session";
import { RolSelect, ActivoToggle, NuevoUsuario, Importar, ContrasenaUsuario } from "@/components/admin/Forms";

export const dynamic = "force-dynamic";

export default async function Usuarios({ searchParams }: { searchParams: Promise<{ q?: string; rol?: string }> }) {
  await requireRole("admin");
  const { q, rol } = await searchParams;
  const lista = await db.select({ u: users, ces: sql<number>`(SELECT count(*)::int FROM centros c WHERE c.tecnico_id = ${users.id})` })
    .from(users).orderBy(asc(users.cargo), asc(users.name));
  const f = lista.filter(({ u }) => (!rol || u.role === rol) && (!q || `${u.name} ${u.email} ${u.nombreCorto ?? ""} ${u.supervisor ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  const cuenta = (r: string) => lista.filter(({ u }) => u.role === r).length;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Usuarios</h1>
        <p className="text-sm text-slate-500">
          {lista.length} usuarios · {cuenta("admin")} administradores · {cuenta("coordinacion")} coordinación · {cuenta("tecnico")} técnicos · {cuenta("rrhh")} RRHH · {cuenta("lectura")} lectura.
          Solo entra quien tenga contraseña asignada (columna “Contraseña”). Un usuario inactivo entra solo con lectura.
        </p>
      </div>
      <div className="card"><h2 className="mb-2 font-semibold">Agregar usuario</h2><NuevoUsuario /></div>
      <div className="card">
        <Importar tipo="personal" etiqueta="Importar “Personal CGE” (CSV)" ayuda="Actualiza por correo @edu.gob.sv. Roles: CGE → Administrador, SGE → Coordinación, demás cargos → Técnico. Estado ≠ Activo → inactivo." />
      </div>
      <form className="flex gap-2" method="get">
        <input name="q" defaultValue={q} placeholder="Buscar nombre, correo o supervisor" className="input w-72" />
        <select name="rol" defaultValue={rol ?? ""} className="input"><option value="">Todos los roles</option><option value="admin">Administrador</option><option value="coordinacion">Coordinación</option><option value="tecnico">Técnico</option><option value="rrhh">RRHH</option><option value="lectura">Lectura</option></select>
        <button className="btn-secondary">Filtrar</button>
      </form>
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Nombre</th><th>Correo</th><th>Cargo</th><th>Grupo / movimiento</th><th>Supervisor</th><th>Modalidad</th><th className="text-right">CE</th><th>Rol</th><th>Activo</th><th>Contraseña</th><th>Último ingreso</th></tr></thead>
          <tbody>
            {f.map(({ u, ces }) => (
              <tr key={u.id} className={u.activo ? "" : "text-slate-400"}>
                <td><div className="font-medium">{u.name}</div><div className="text-xs text-slate-500">{u.nombreCorto}</div></td>
                <td className="text-xs">{u.email}</td><td>{u.cargo}</td><td className="text-xs">{u.movimiento}</td><td className="text-xs">{u.supervisor}</td><td className="text-xs">{u.modalidad}</td>
                <td className="text-right">{ces || ""}</td>
                <td><RolSelect id={u.id} role={u.role} /></td>
                <td className="text-center"><ActivoToggle id={u.id} activo={u.activo} /></td>
                <td><ContrasenaUsuario id={u.id} tiene={!!u.passwordHash} /></td>
                <td className="text-xs">{u.lastLoginAt?.toLocaleString("es-SV", { timeZone: "America/El_Salvador" }) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
