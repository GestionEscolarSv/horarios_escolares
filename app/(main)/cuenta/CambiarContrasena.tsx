"use client";
import { useRef, useState, useTransition } from "react";
import { cambiarMiContrasena } from "./actions";

export function CambiarContrasena() {
  const [msg, setMsg] = useState<{ ok: boolean; mensaje: string } | null>(null);
  const [p, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={ref}
      className="space-y-3"
      action={(fd) => start(async () => { const r = await cambiarMiContrasena(fd); setMsg(r); if (r.ok) ref.current?.reset(); })}
    >
      <label className="block text-xs">Contraseña actual<input name="actual" type="password" required autoComplete="current-password" className="input mt-1 w-full" /></label>
      <label className="block text-xs">Nueva contraseña (mínimo 8 caracteres)<input name="nueva" type="password" required minLength={8} autoComplete="new-password" className="input mt-1 w-full" /></label>
      <label className="block text-xs">Repite la nueva contraseña<input name="repetir" type="password" required minLength={8} autoComplete="new-password" className="input mt-1 w-full" /></label>
      <button className="btn-primary" disabled={p}>{p ? "Guardando…" : "Guardar"}</button>
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.mensaje}</p>}
    </form>
  );
}
