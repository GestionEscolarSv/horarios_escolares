import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { bitacora, users, versiones } from "@/lib/db/schema";
import { requireUser } from "@/lib/session";
import Restaurar from "@/components/Restaurar";
import type { Indicadores } from "@/lib/engine/types";

export const dynamic = "force-dynamic";

export default async function Versiones({ params, searchParams }: { params: Promise<{ codigo: string }>; searchParams: Promise<{ a?: string; b?: string }> }) {
  const user = await requireUser();
  const { codigo } = await params;
  const { a, b } = await searchParams;
  const vs = await db.select({ id: versiones.id, numero: versiones.numero, estado: versiones.estado, indicadores: versiones.indicadores, rulesVersion: versiones.rulesVersion, createdAt: versiones.createdAt, autor: users.nombreCorto })
    .from(versiones).leftJoin(users, eq(users.id, versiones.autorId)).where(eq(versiones.centro, codigo)).orderBy(desc(versiones.numero));
  const log = await db.select({ id: bitacora.id, accion: bitacora.accion, antes: bitacora.antes, despues: bitacora.despues, createdAt: bitacora.createdAt, usuario: users.nombreCorto, nombre: users.name })
    .from(bitacora).leftJoin(users, eq(users.id, bitacora.userId)).where(eq(bitacora.centro, codigo)).orderBy(desc(bitacora.createdAt)).limit(200);
  const va = vs.find((v) => String(v.numero) === a);
  const vb = vs.find((v) => String(v.numero) === b);
  const K: [keyof Indicadores, string][] = [["horas", "Horas"], ["horasPendientes", "Horas sin docente"], ["cobertura", "Cobertura %"], ["plazas", "Plazas"], ["plazasSinReorganizar", "Plazas sin reorganizar"], ["choques", "Choques"], ["obligacionesIncumplidas", "Obligaciones"], ["violacionesDuras", "Violaciones duras"]];
  const fecha = (d: Date | null) => d?.toLocaleString("es-SV", { timeZone: "America/El_Salvador" }) ?? "";
  const puede = ["tecnico", "coordinacion", "admin"].includes(user.role);

  return (
    <div className="space-y-4">
      <Link href={`/ce/${codigo}`} className="text-xs text-mined-600 hover:underline">← CE {codigo}</Link>
      <h1 className="text-xl font-semibold">Versiones e historial · CE {codigo}</h1>
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Versión</th><th>Estado</th><th>Fecha</th><th>Autor</th><th>Reglas</th>{K.map(([, l]) => <th key={l} className="text-right">{l}</th>)}<th></th></tr></thead>
          <tbody>
            {vs.map((v) => {
              const i = v.indicadores as Indicadores;
              return (
                <tr key={v.id}>
                  <td className="font-semibold">v{v.numero}</td><td>{v.estado === "lista" ? "Lista" : "Borrador"}</td><td className="text-xs">{fecha(v.createdAt)}</td><td>{v.autor}</td><td>v{v.rulesVersion}</td>
                  {K.map(([k]) => <td key={k} className="text-right">{i[k]}</td>)}
                  <td className="whitespace-nowrap text-xs">
                    <a className="text-mined-600 hover:underline" href={`/api/ce/${codigo}/export?formato=xlsx&version=${v.numero}`}>Excel</a>{" · "}
                    <Link className="text-mined-600 hover:underline" href={`?a=${v.numero}&b=${vs[0].numero}`}>Comparar</Link>
                    {puede && v.numero !== vs[0].numero && <> · <Restaurar codigo={codigo} numero={v.numero} /></>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {va && vb && (
        <div className="card">
          <h2 className="mb-2 font-semibold">Comparación v{va.numero} → v{vb.numero}</h2>
          <table className="table w-auto"><thead><tr><th>Indicador</th><th className="text-right">v{va.numero}</th><th className="text-right">v{vb.numero}</th><th className="text-right">Δ</th></tr></thead>
            <tbody>{K.map(([k, l]) => { const x = Number((va.indicadores as Indicadores)[k]); const y = Number((vb.indicadores as Indicadores)[k]); return <tr key={k}><td>{l}</td><td className="text-right">{x}</td><td className="text-right">{y}</td><td className={`text-right ${y - x ? "font-semibold" : ""}`}>{Math.round((y - x) * 10) / 10}</td></tr>; })}</tbody>
          </table>
        </div>
      )}
      <div className="card">
        <h2 className="mb-2 font-semibold">Bitácora</h2>
        <table className="table">
          <thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Antes</th><th>Después</th></tr></thead>
          <tbody>{log.map((l) => (
            <tr key={l.id}><td className="whitespace-nowrap text-xs">{fecha(l.createdAt)}</td><td>{l.usuario ?? l.nombre}</td><td>{l.accion}</td>
              <td className="max-w-xs truncate font-mono text-[11px]" title={JSON.stringify(l.antes)}>{l.antes ? JSON.stringify(l.antes).slice(0, 120) : ""}</td>
              <td className="max-w-xs truncate font-mono text-[11px]" title={JSON.stringify(l.despues)?.slice(0, 2000)}>{l.despues ? JSON.stringify(l.despues).slice(0, 120) : ""}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
