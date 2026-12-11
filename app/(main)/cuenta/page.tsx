import { requireUser } from "@/lib/session";
import { CambiarContrasena } from "./CambiarContrasena";

export default async function Cuenta() {
  const u = await requireUser();
  return (
    <div className="max-w-md space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Mi cuenta</h1>
        <p className="text-sm text-slate-500">{u.name} · {u.email}</p>
      </div>
      <div className="card">
        <h2 className="mb-3 font-semibold">Cambiar contraseña</h2>
        <CambiarContrasena />
      </div>
    </div>
  );
}
