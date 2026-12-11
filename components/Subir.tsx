"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

type Problema = { fila?: number; severidad: "error" | "advertencia"; tipo: string; mensaje: string };
type CE = { codigo: string; nombre: string; nombreCatalogo: string | null; filas: number; versionExistente: number | null };
type Reporte = { problemas: Problema[]; centros: CE[]; filas: number; aulas: number; directivos: number };
type Job = { centro: string; jobId: string; estado: string; progreso: number; error?: string | null };

const PASOS: Record<string, string> = { queued: "En cola", running: "Resolviendo", done: "Listo", error: "Error" };

export default function Subir({ ceSugerido }: { ceSugerido?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [rep, setRep] = useState<Reporte | null>(null);
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);

  const validar = async (f: File) => {
    setFile(f); setRep(null); setJobs([]); setError(null); setCargando(true);
    const fd = new FormData(); fd.append("file", f);
    const r = await fetch("/api/uploads", { method: "POST", body: fd });
    const j = await r.json();
    setCargando(false);
    if (!r.ok && !j.problemas) { setError(j.error ?? "Error al leer el archivo"); return; }
    setRep(j);
    const validos = (j.centros as CE[]).filter((c) => c.nombreCatalogo).map((c) => c.codigo);
    setElegidos(ceSugerido && validos.includes(ceSugerido) ? [ceSugerido] : validos.length === 1 ? validos : []);
  };

  const procesar = async () => {
    if (!file || !elegidos.length) return;
    const existentes = rep!.centros.filter((c) => elegidos.includes(c.codigo) && c.versionExistente);
    for (const c of existentes) if (!confirm(`Ya existe la versión ${c.versionExistente} del CE ${c.codigo}. ¿Crear una nueva versión?`)) return;
    setCargando(true);
    const fd = new FormData(); fd.append("file", file); fd.append("confirmar", "1"); fd.append("centros", elegidos.join(","));
    const r = await fetch("/api/uploads", { method: "POST", body: fd });
    const j = await r.json();
    if (!r.ok) { setError(j.error ?? "No se pudo guardar"); setCargando(false); return; }
    const nuevos: Job[] = [];
    for (const u of j.uploads as { uploadId: string; centro: string }[]) {
      const p = await fetch(`/api/uploads/${u.uploadId}/procesar`, { method: "POST" }).then((x) => x.json());
      nuevos.push({ centro: u.centro, jobId: p.jobId, estado: "queued", progreso: 0 });
    }
    setJobs(nuevos); setCargando(false);
  };

  // El cliente consulta /api/jobs/[id] cada 2 s
  useEffect(() => {
    if (!jobs.length || jobs.every((j) => j.estado === "done" || j.estado === "error")) return;
    const t = setInterval(async () => {
      const act = await Promise.all(jobs.map(async (j) => (j.estado === "done" || j.estado === "error" ? j : { ...j, ...(await fetch(`/api/jobs/${j.jobId}`).then((x) => x.json())) })));
      setJobs(act);
    }, 2000);
    return () => clearInterval(t);
  }, [jobs]);

  const errores = rep?.problemas.filter((p) => p.severidad === "error" && p.tipo !== "CE") ?? [];
  const advert = rep?.problemas.filter((p) => p.severidad === "advertencia") ?? [];

  return (
    <div className="space-y-4">
      <label className="card flex cursor-pointer flex-col items-center gap-2 border-2 border-dashed py-10 text-center hover:border-mined-500"
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void validar(f); }}>
        <span className="text-sm font-medium">{file ? file.name : "Arrastra el archivo aquí o haz clic para elegirlo"}</span>
        <span className="text-xs text-slate-500">.xlsx · .xls · .csv (UTF-8 o Latin-1, coma o punto y coma)</span>
        <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void validar(f); }} />
      </label>
      {cargando && <p className="text-sm text-slate-500">Procesando…</p>}
      {error && <p className="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-700">{error}</p>}

      {rep && (
        <div className="card space-y-3">
          <h2 className="font-semibold">Reporte de validación</h2>
          <p className="text-sm text-slate-600">{rep.filas} filas válidas · {rep.centros.length} CE detectado(s){rep.aulas ? ` · ${rep.aulas} aulas integradas` : ""}{rep.directivos ? ` · ${rep.directivos} directivos` : ""}</p>
          {errores.length > 0 && (
            <div className="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800">
              <b>Errores que bloquean:</b>
              <ul className="list-disc pl-5">{errores.map((e, i) => <li key={i}>{e.mensaje}</li>)}</ul>
            </div>
          )}
          {rep.centros.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-medium">{rep.centros.length > 1 ? "El archivo trae varios CE: elige cuáles procesar (cada uno por separado)" : "CE detectado"}</p>
              {rep.centros.map((c) => (
                <label key={c.codigo} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" disabled={!c.nombreCatalogo} checked={elegidos.includes(c.codigo)} onChange={(e) => setElegidos((s) => (e.target.checked ? [...s, c.codigo] : s.filter((x) => x !== c.codigo)))} />
                  <span className="font-mono">{c.codigo}</span> {c.nombreCatalogo ?? c.nombre} · {c.filas} filas
                  {!c.nombreCatalogo && <span className="badge bg-red-100 text-red-700">No existe en el catálogo</span>}
                  {c.versionExistente && <span className="badge bg-amber-100 text-amber-800">Ya existe la versión {c.versionExistente}</span>}
                </label>
              ))}
            </div>
          )}
          {advert.length > 0 && (
            <details open={advert.length < 15}>
              <summary className="cursor-pointer text-sm font-medium text-amber-800">{advert.length} advertencias (no bloquean)</summary>
              <table className="table mt-1"><thead><tr><th>Fila</th><th>Tipo</th><th>Detalle</th></tr></thead>
                <tbody>{advert.slice(0, 300).map((p, i) => <tr key={i}><td>{p.fila ?? ""}</td><td>{p.tipo}</td><td>{p.mensaje}</td></tr>)}</tbody></table>
            </details>
          )}
          <button className="btn-primary" disabled={!!errores.length || !elegidos.length || cargando || jobs.length > 0} onClick={procesar}>Procesar</button>
        </div>
      )}

      {jobs.length > 0 && (
        <div className="card space-y-2">
          <h2 className="font-semibold">Procesamiento</h2>
          {jobs.map((j) => (
            <div key={j.jobId} className="text-sm">
              <div className="flex justify-between"><span>CE {j.centro}</span><span>{PASOS[j.estado] ?? j.estado}</span></div>
              <div className="h-2 rounded bg-slate-100"><div className={`h-2 rounded ${j.estado === "error" ? "bg-red-500" : "bg-mined-600"}`} style={{ width: `${j.estado === "done" ? 100 : j.progreso}%` }} /></div>
              {j.error && <p className="text-xs text-red-700">{j.error}</p>}
              {j.estado === "done" && <Link className="text-xs text-mined-600 underline" href={`/ce/${j.centro}`}>Ver la propuesta →</Link>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
