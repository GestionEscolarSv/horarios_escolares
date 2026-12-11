"use client";
import { useState, useTransition } from "react";
import { actualizarUsuario, crearUsuario, asignarContrasena, quitarContrasena, importarPersonal, importarMaestro, importarClasificacion, actualizarCentro } from "@/app/(main)/admin/actions";
import type { Rol } from "@/lib/db/schema";

const ROLES: { v: Rol; t: string }[] = [
  { v: "tecnico", t: "Técnico" }, { v: "coordinacion", t: "Coordinación" }, { v: "rrhh", t: "Recursos Humanos" }, { v: "admin", t: "Administrador" }, { v: "lectura", t: "Lectura" },
];

export function RolSelect({ id, role }: { id: string; role: Rol }) {
  const [p, start] = useTransition();
  return (
    <select className="input py-1" defaultValue={role} disabled={p} onChange={(e) => start(() => actualizarUsuario(id, { role: e.target.value as Rol }))}>
      {ROLES.map((r) => <option key={r.v} value={r.v}>{r.t}</option>)}
    </select>
  );
}

export function ActivoToggle({ id, activo }: { id: string; activo: boolean }) {
  const [p, start] = useTransition();
  return <input type="checkbox" defaultChecked={activo} disabled={p} onChange={(e) => start(() => actualizarUsuario(id, { activo: e.target.checked }))} aria-label="Activo" />;
}

/** Columna "Contraseña" de la tabla de usuarios: asignar, restablecer (temporal) o quitar. */
export function ContrasenaUsuario({ id, tiene }: { id: string; tiene: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [valor, setValor] = useState("");
  const r = useResultado();
  return (
    <div className="min-w-[11rem] space-y-1 text-xs">
      <div className="flex items-center gap-2">
        <span className={tiene ? "text-emerald-700" : "text-slate-400"}>{tiene ? "Asignada" : "Sin contraseña"}</span>
        <button type="button" className="text-mined-700 underline" onClick={() => setAbierto(!abierto)}>{tiene ? "Cambiar" : "Asignar"}</button>
        {tiene && (
          <button type="button" className="text-red-700 underline" disabled={r.p}
            onClick={() => { if (confirm("¿Quitar la contraseña? El usuario ya no podrá entrar con usuario y contraseña.")) r.run(() => quitarContrasena(id)); }}>
            Quitar
          </button>
        )}
      </div>
      {abierto && (
        <form className="flex gap-1" action={() => r.run(async () => { const x = await asignarContrasena(id, valor); if (x.ok) { setValor(""); setAbierto(false); } return x; })}>
          <input type="password" autoComplete="new-password" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="vacía = temporal" className="input w-32 py-1" />
          <button className="btn-secondary py-1" disabled={r.p}>Guardar</button>
        </form>
      )}
      <Msg m={r.msg} />
    </div>
  );
}

function useResultado() {
  const [msg, setMsg] = useState<{ ok: boolean; mensaje: string } | null>(null);
  const [p, start] = useTransition();
  return { msg, p, run: (fn: () => Promise<{ ok: boolean; mensaje: string }>) => start(async () => setMsg(await fn())) };
}

function Msg({ m }: { m: { ok: boolean; mensaje: string } | null }) {
  return m ? <p className={`text-sm ${m.ok ? "text-emerald-700" : "text-red-700"}`}>{m.mensaje}</p> : null;
}

export function NuevoUsuario() {
  const r = useResultado();
  return (
    <form className="flex flex-wrap items-end gap-2" action={(fd) => r.run(() => crearUsuario(fd))}>
      <label className="text-xs">Correo<br /><input name="email" required placeholder="nombre@edu.gob.sv" className="input w-60" /></label>
      <label className="text-xs">Nombre completo<br /><input name="name" required className="input w-60" /></label>
      <label className="text-xs">Nombre corto<br /><input name="nombreCorto" className="input w-40" /></label>
      <label className="text-xs">Cargo<br /><input name="cargo" placeholder="TGE" className="input w-20" /></label>
      <label className="text-xs">Rol<br /><select name="role" className="input" defaultValue="tecnico">{ROLES.map((x) => <option key={x.v} value={x.v}>{x.t}</option>)}</select></label>
      <label className="text-xs">Contraseña<br /><input name="password" type="password" autoComplete="new-password" placeholder="vacía = temporal" className="input w-40" /></label>
      <button className="btn-primary" disabled={r.p}>Agregar</button>
      <Msg m={r.msg} />
    </form>
  );
}

export function Importar({ tipo, etiqueta, ayuda }: { tipo: "personal" | "maestro" | "clasificacion"; etiqueta: string; ayuda: string }) {
  const r = useResultado();
  const fn = tipo === "personal" ? importarPersonal : tipo === "maestro" ? importarMaestro : importarClasificacion;
  return (
    <form className="space-y-1" action={(fd) => r.run(() => fn(fd))}>
      <div className="text-sm font-medium">{etiqueta}</div>
      <p className="text-xs text-slate-500">{ayuda}</p>
      <div className="flex items-center gap-2">
        <input type="file" name="file" accept=".csv" required className="text-xs" />
        <button className="btn-secondary" disabled={r.p}>{r.p ? "Importando…" : "Importar"}</button>
      </div>
      <Msg m={r.msg} />
    </form>
  );
}

export function TecnicoSelect({ codigo, tecnicoId, tecnicos }: { codigo: string; tecnicoId: string | null; tecnicos: { id: string; nombre: string }[] }) {
  const [p, start] = useTransition();
  return (
    <select className="input max-w-[11rem] py-1" defaultValue={tecnicoId ?? ""} disabled={p} onChange={(e) => start(() => actualizarCentro(codigo, { tecnicoId: e.target.value || null }))}>
      <option value="">— Sin técnico —</option>
      {tecnicos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
    </select>
  );
}

export function FaseSelect({ codigo, fase }: { codigo: string; fase: number }) {
  const [p, start] = useTransition();
  return (
    <select className="input py-1" defaultValue={fase} disabled={p} onChange={(e) => start(() => actualizarCentro(codigo, { fase: Number(e.target.value) }))}>
      {[1, 2, 3].map((f) => <option key={f} value={f}>Fase {f}</option>)}
    </select>
  );
}
