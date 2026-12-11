import Link from "next/link";
export default function SinPermiso() {
  return (
    <main className="mx-auto max-w-lg p-10 text-center">
      <h1 className="text-xl font-semibold">No tienes permiso para ver esta página</h1>
      <p className="mt-2 text-slate-600">Si crees que es un error, pide a un administrador que revise tu rol.</p>
      <Link href="/ce" className="btn-primary mt-6">Volver al tablero</Link>
    </main>
  );
}
