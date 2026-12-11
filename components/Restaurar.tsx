"use client";
import { useRouter } from "next/navigation";
import { restaurarVersion } from "@/app/(main)/ce/[codigo]/editar/actions";

export default function Restaurar({ codigo, numero }: { codigo: string; numero: number }) {
  const router = useRouter();
  return (
    <button className="text-mined-600 hover:underline" onClick={async () => {
      if (!confirm(`¿Restaurar la versión ${numero}? Se creará una versión nueva con su contenido.`)) return;
      const r = await restaurarVersion(codigo, numero);
      if (!r.ok) alert(r.mensaje); else router.refresh();
    }}>Restaurar</button>
  );
}
