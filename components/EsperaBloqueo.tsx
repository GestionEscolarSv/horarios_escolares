"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

/** HU-06: pantalla de espera; consulta GET /lock cada 10 s y entra sola cuando queda libre. */
export default function EsperaBloqueo({ codigo, mensaje, puedeForzar }: { codigo: string; mensaje: string; puedeForzar: boolean }) {
  const router = useRouter();
  const [texto, setTexto] = useState(mensaje);
  useEffect(() => {
    const t = setInterval(async () => {
      const r = await fetch(`/api/ce/${codigo}/lock`);
      if (!r.ok) return;
      const j = await r.json();
      if (!j.bloqueado) { clearInterval(t); router.replace(`/ce/${codigo}/editar?esperaba=1`); router.refresh(); }
      else setTexto(`${j.nombre} está editando este CE desde las ${j.desde}. Podrás entrar cuando termine.`);
    }, 10_000);
    return () => clearInterval(t);
  }, [codigo, router]);
  const forzar = async () => {
    if (!confirm("¿Liberar el bloqueo? Los cambios sin guardar de la otra persona quedarán como borrador en la bitácora.")) return;
    await fetch(`/api/ce/${codigo}/lock?force=1`, { method: "DELETE" });
    router.refresh();
  };
  return (
    <div className="mx-auto mt-16 max-w-lg rounded-lg border border-blue-200 bg-blue-50 p-6 text-center">
      <div className="text-3xl">🔒</div>
      <p className="mt-2 font-medium text-blue-900">{texto}</p>
      <p className="mt-1 text-xs text-blue-700">Esta página se actualiza sola cada 10 segundos.</p>
      <div className="mt-4 flex justify-center gap-2">
        <Link href={`/ce/${codigo}`} className="btn-secondary">Ver en solo lectura</Link>
        {puedeForzar && <button onClick={forzar} className="btn-danger">Forzar liberación</button>}
      </div>
    </div>
  );
}
