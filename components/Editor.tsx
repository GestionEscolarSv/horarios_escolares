"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import type { RulesData } from "@/lib/rules/default";
import { nombreAsignatura, afinidad } from "@/lib/rules/helpers";
import type { DatosVersion, Seccion, Tarea, Jornada, Vacante } from "@/lib/engine/types";
import { validar, calcularIndicadores, resumen, type Violacion } from "@/lib/validate";
import { evaluar, intercambiar, asignar, horasDe, type Resultado } from "@/lib/editor/ops";
import { sugerirVacantes, proponerVacante, puedeAgregar } from "@/lib/engine/vacantes";
import { useEditor } from "@/lib/editor/store";
import { COLORES, PENDIENTE_COLOR } from "@/lib/colors";
import { guardarBorrador, asignarDocente, quitarDocente, marcarLista } from "@/app/(main)/ce/[codigo]/editar/actions";

type Props = {
  codigo: string;
  datos: DatosVersion;
  rules: RulesData;
  version: { numero: number; estado: string };
  modo: "editar" | "ver";
  token?: string;
  esperaba?: boolean;
};

const COLOR_ESTADO = { valido: "ring-2 ring-emerald-500 bg-emerald-50", advertencia: "ring-2 ring-amber-500 bg-amber-50", prohibido: "ring-2 ring-red-500 bg-red-50" } as const;

export default function Editor(p: Props) {
  const router = useRouter();
  const { datos, init, aplicar, deshacer, rehacer, pasado, futuro, sucio, cambios, limpio, setExternos } = useEditor();
  const [soloLectura, setSoloLectura] = useState(p.modo === "ver");
  const [tab, setTab] = useState<"seccion" | "docente" | "vacantes" | "reglas">("seccion");
  const [secId, setSecId] = useState<string>(p.datos.secciones[0]?.id ?? "");
  const [docId, setDocId] = useState<string>("");
  const [msg, setMsg] = useState<{ t: "ok" | "warn" | "error" | "info"; m: string } | null>(p.esperaba ? { t: "ok", m: "Ya puedes editar" } : null);
  const [guardado, setGuardado] = useState<string>("");
  const [arrastre, setArrastre] = useState<{ id: string; label: string } | null>(null);
  const [mapa, setMapa] = useState<Map<string, Resultado>>(new Map());
  const [sel, setSel] = useState<{ dia: number; bloque: number } | null>(null);
  const [foco, setFoco] = useState<{ dia: number; bloque: number }>({ dia: 0, bloque: 1 });
  const [descarga, setDescarga] = useState<number | null>(null);
  const [busca, setBusca] = useState("");
  const tokenRef = useRef(p.token);

  useEffect(() => { init(p.datos); }, [p.datos, init]);
  const d = datos ?? p.datos;
  const rd = p.rules;
  const fase = d.centro.fase;
  const N = useCallback((a: string) => nombreAsignatura(a as never, fase, rd), [fase, rd]);

  /* ───── derivados ───── */
  const secMap = useMemo(() => new Map(d.secciones.map((s) => [s.id, s])), [d.secciones]);
  const tarMap = useMemo(() => new Map(d.tareas.map((t) => [t.id, t])), [d.tareas]);
  const docMap = useMemo(() => new Map(d.docentes.map((x) => [x.id, x])), [d.docentes]);
  const violaciones = useMemo(() => validar(d, rd), [d, rd]);
  const res = useMemo(() => resumen(violaciones), [violaciones]);
  const vacantes = useMemo<Vacante[]>(() => {
    const equipo = d.vacantes.filter((v) => v.origen === "equipo");
    return [...equipo, ...sugerirVacantes({ ...d, vacantes: equipo }, rd)];
  }, [d, rd]);
  const ind = useMemo(() => calcularIndicadores({ ...d, vacantes }, rd), [d, vacantes, rd]);
  const seccion = secMap.get(secId);
  const celdaDe = useCallback((sid: string, dia: number, bloque: number) => d.plan.find((c) => c.seccionId === sid && c.dia === dia && c.bloque === bloque), [d.plan]);
  const horasDoc = useMemo(() => {
    const m = new Map<string, { M: number; V: number }>();
    for (const x of d.docentes) m.set(x.id, { M: 0, V: 0 });
    const vistos = new Set<string>();
    for (const c of d.plan) {
      const t = tarMap.get(c.tareaId);
      const s = secMap.get(c.seccionId);
      if (!t?.docenteId || !s) continue;
      const k = `${t.docenteId}|${s.jornada}|${c.dia}|${c.bloque}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      const h = m.get(t.docenteId);
      if (h) h[s.jornada]++;
    }
    for (const e of d.externos) { const h = m.get(e.docenteId); if (h) h[e.jornada]++; }
    return m;
  }, [d, tarMap, secMap]);

  const datosParaGuardar = useCallback(() => ({ ...useEditor.getState().datos, vacantes }), [vacantes]);

  /* ───── guardado, latido, disponibilidad ───── */
  const perderBloqueo = useCallback((m: string) => { setSoloLectura(true); setMsg({ t: "error", m }); }, []);
  const guardar = useCallback(async () => {
    if (soloLectura || !tokenRef.current) return true;
    const st = useEditor.getState();
    const r = await guardarBorrador(p.codigo, tokenRef.current, datosParaGuardar(), st.cambios);
    if (!r.ok) { if (r.status === 409) perderBloqueo(r.mensaje); else setMsg({ t: "error", m: r.mensaje }); return false; }
    limpio();
    setGuardado(new Date().toLocaleTimeString("es-SV", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    if (r.conflictos.length) setMsg({ t: "error", m: r.conflictos[0] });
    return true;
  }, [p.codigo, soloLectura, datosParaGuardar, limpio, perderBloqueo]);

  useEffect(() => {
    if (soloLectura) return;
    const auto = setInterval(() => { if (useEditor.getState().sucio) void guardar(); }, 20_000);
    const latido = setInterval(async () => {
      const r = await fetch(`/api/ce/${p.codigo}/lock`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: tokenRef.current }) });
      if (r.status === 409) perderBloqueo("Perdiste el bloqueo de este CE (coordinación lo liberó o venció). El editor pasa a solo lectura; tu borrador quedó en la bitácora.");
    }, 30_000);
    const liberar = () => {
      if (useEditor.getState().sucio) void guardar();
      navigator.sendBeacon(`/api/ce/${p.codigo}/lock?release=1`, JSON.stringify({ token: tokenRef.current }));
    };
    window.addEventListener("pagehide", liberar);
    return () => { clearInterval(auto); clearInterval(latido); window.removeEventListener("pagehide", liberar); };
  }, [soloLectura, guardar, p.codigo, perderBloqueo]);

  useEffect(() => {
    const t = setInterval(async () => {
      const r = await fetch(`/api/ce/${p.codigo}/externos`);
      if (r.ok) setExternos(await r.json());
    }, 15_000);
    return () => clearInterval(t);
  }, [p.codigo, setExternos]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (soloLectura || !(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); deshacer(); }
      if (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey)) { e.preventDefault(); rehacer(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [soloLectura, deshacer, rehacer]);

  /* ───── operaciones ───── */
  const moverClase = useCallback((sid: string, a: { dia: number; bloque: number }, b: { dia: number; bloque: number }) => {
    const r = evaluar(d, intercambiar(d, sid, a, b), rd, violaciones);
    if (r.estado === "prohibido") { setMsg({ t: "error", m: r.motivo! }); return; }
    aplicar(r.datos, `intercambiar ${secMap.get(sid)?.label} ${a.dia}.${a.bloque}↔${b.dia}.${b.bloque}`);
    setMsg(r.estado === "advertencia" ? { t: "warn", m: r.motivo! } : null);
  }, [d, rd, violaciones, aplicar, secMap]);

  const ponerDocente = useCallback(async (tareaId: string, docenteId: string) => {
    const r = evaluar(d, asignar(d, tareaId, docenteId), rd, violaciones);
    if (r.estado === "prohibido") { setMsg({ t: "error", m: r.motivo! }); return; }
    const t = tarMap.get(tareaId)!;
    if (t.docenteId && t.docenteId !== docenteId) await quitarDocente(p.codigo, tokenRef.current!, d, tareaId);
    const s = await asignarDocente(p.codigo, tokenRef.current!, r.datos, tareaId, docenteId);
    if (!s.ok) { if (s.status === 409 && s.mensaje.startsWith("Perdiste")) perderBloqueo(s.mensaje); else setMsg({ t: "error", m: s.mensaje }); return; }
    aplicar(r.datos, `asignar ${docMap.get(docenteId)?.nombre} → ${tareaId}`);
    setMsg(r.estado === "advertencia" ? { t: "warn", m: r.motivo! } : { t: "ok", m: `${docMap.get(docenteId)?.nombre} asignado a ${N(t.asignatura)} (${t.horas} h)` });
  }, [d, rd, violaciones, tarMap, docMap, p.codigo, aplicar, N, perderBloqueo]);

  const sacarDocente = useCallback(async (tareaId: string) => {
    const r = evaluar(d, asignar(d, tareaId, null), rd, violaciones);
    await quitarDocente(p.codigo, tokenRef.current!, d, tareaId);
    aplicar(r.datos, `quitar docente ${tareaId}`);
    setMsg(r.estado === "advertencia" ? { t: "warn", m: r.motivo! } : { t: "info", m: "La tarea queda como Docente pendiente" });
  }, [d, rd, violaciones, p.codigo, aplicar]);

  const agregarAVacante = useCallback((vacId: string, tareaId: string) => {
    const v = vacantes.find((x) => x.id === vacId);
    if (!v) return;
    const err = puedeAgregar(d, rd, v, tareaId);
    if (err) { setMsg({ t: "error", m: err }); return; }
    const equipo = d.vacantes.filter((x) => x.origen === "equipo");
    const base = v.origen === "equipo" ? equipo : [...equipo, { ...v, origen: "equipo" as const, id: `eq-${v.id}-${Date.now().toString(36)}`, nombre: v.nombre }];
    const destinoId = v.origen === "equipo" ? v.id : base[base.length - 1].id;
    const nuevas = base.map((x) => (x.id === destinoId ? { ...x, tareaIds: [...x.tareaIds, tareaId], horas: horasDe(d, [...x.tareaIds, tareaId]) } : { ...x, tareaIds: x.tareaIds.filter((y) => y !== tareaId), horas: horasDe(d, x.tareaIds.filter((y) => y !== tareaId)) })).filter((x) => x.tareaIds.length);
    aplicar({ ...d, vacantes: nuevas }, `agregar ${tareaId} a vacante`);
  }, [d, rd, vacantes, aplicar]);

  const proponer = useCallback((tareaId: string) => {
    const v = proponerVacante({ ...d, vacantes: d.vacantes.filter((x) => x.origen === "equipo") }, rd, tareaId);
    if (!v) return;
    aplicar({ ...d, vacantes: [...d.vacantes.filter((x) => x.origen === "equipo"), v] }, `proponer ${v.nombre}`);
    setMsg({ t: "ok", m: `${v.nombre}: ${v.horas} h, ${v.tareaIds.length} tareas` });
    setTab("vacantes");
  }, [d, rd, aplicar]);

  /* ───── arrastrar y soltar ───── */
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }));
  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    const [tipo, ...rest] = id.split("::");
    const m = new Map<string, Resultado>();
    if (tipo === "cell") {
      const [sid, di, bi] = [rest[0], +rest[1], +rest[2]];
      const t = tarMap.get(celdaDe(sid, di, bi)?.tareaId ?? "");
      setArrastre({ id, label: t ? N(t.asignatura) : "" });
      for (let dia = 0; dia < 5; dia++) for (let b = 1; b <= 5; b++) m.set(`cell::${sid}::${dia}::${b}`, evaluar(d, intercambiar(d, sid, { dia: di, bloque: bi }, { dia, bloque: b }), rd, violaciones));
    } else if (tipo === "doc") {
      setArrastre({ id, label: docMap.get(rest.join("::"))?.nombre ?? "" });
      for (const t of d.tareas.filter((x) => x.seccionId === secId)) m.set(`tarea-drop::${t.id}`, evaluar(d, asignar(d, t.id, rest.join("::")), rd, violaciones));
    } else if (tipo === "tarea") {
      const t = tarMap.get(rest.join("::"));
      setArrastre({ id, label: t ? `${secMap.get(t.seccionId)?.label} · ${N(t.asignatura)}` : "" });
    } else if (tipo === "asig") {
      const t = tarMap.get(rest.join("::"));
      setArrastre({ id, label: `${t?.docenteId ? docMap.get(t.docenteId)?.nombre : ""}` });
    }
    setMapa(m);
  };
  const onDragEnd = async (e: DragEndEvent) => {
    const a = String(e.active.id);
    const o = e.over ? String(e.over.id) : null;
    setArrastre(null);
    setMapa(new Map());
    if (!o || soloLectura) return;
    const [ta, ...ra] = a.split("::");
    const [to, ...ro] = o.split("::");
    if (ta === "cell" && to === "cell" && ra[0] === ro[0]) moverClase(ra[0], { dia: +ra[1], bloque: +ra[2] }, { dia: +ro[1], bloque: +ro[2] });
    else if (ta === "doc" && to === "tarea-drop") await ponerDocente(ro.join("::"), ra.join("::"));
    else if (ta === "asig" && to === "sin-docente") await sacarDocente(ra.join("::"));
    else if (ta === "tarea" && to === "vac") agregarAVacante(ro.join("::"), ra.join("::"));
  };

  /* ───── teclado en la cuadrícula ───── */
  const onGridKey = (e: React.KeyboardEvent) => {
    if (!seccion) return;
    const mv: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (mv[e.key]) {
      e.preventDefault();
      setFoco((f) => ({ dia: Math.min(4, Math.max(0, f.dia + mv[e.key][0])), bloque: Math.min(5, Math.max(1, f.bloque + mv[e.key][1])) }));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (soloLectura) return;
      if (!sel) setSel(foco);
      else { moverClase(seccion.id, sel, foco); setSel(null); }
    } else if (e.key === "Escape") setSel(null);
  };
  useEffect(() => {
    const el = document.querySelector<HTMLElement>(`[data-celda="${foco.dia}-${foco.bloque}"]`);
    if (el && document.activeElement?.closest("[data-grid]")) el.focus();
  }, [foco]);
  // Vista previa de colores al mover con teclado
  const mapaTeclado = useMemo(() => {
    if (!sel || !seccion) return null;
    const m = new Map<string, Resultado>();
    for (let dia = 0; dia < 5; dia++) for (let b = 1; b <= 5; b++) m.set(`cell::${seccion.id}::${dia}::${b}`, evaluar(d, intercambiar(d, seccion.id, sel, { dia, bloque: b }), rd, violaciones));
    return m;
  }, [sel, seccion, d, rd, violaciones]);

  /* ───── acciones de barra ───── */
  const terminar = async () => {
    if (!(await guardar())) return;
    await fetch(`/api/ce/${p.codigo}/lock`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: tokenRef.current }) });
    router.push(`/ce/${p.codigo}`);
  };
  const lista = async () => {
    const r = await marcarLista(p.codigo, tokenRef.current!, datosParaGuardar());
    if (!r.ok) { setMsg({ t: "error", m: r.mensaje }); return; }
    limpio();
    setSoloLectura(true);
    setDescarga(r.numero);
  };

  const viols = violaciones;
  const violSec = (sid: string) => viols.filter((v) => v.seccionId === sid && v.severidad === "dura").length;

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => { setArrastre(null); setMapa(new Map()); }}>
      <div className="space-y-3">
        {/* Resumen (HU-03) */}
        <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
          <Kpi l="Horas sin docente" v={ind.horasPendientes} tone={ind.horasPendientes ? "warn" : "ok"} />
          <Kpi l="Cobertura" v={`${ind.cobertura} %`} />
          <Kpi l="Plazas vacantes" v={`${ind.plazas}`} sub={`${vacantes.length} sin reorganizar`} />
          <Kpi l="Choques" v={res.choques} tone={res.choques ? "bad" : "ok"} />
          <Kpi l="Obligaciones no cumplidas" v={res.obligaciones} tone={res.obligaciones ? "warn" : "ok"} />
          <Kpi l="Violaciones duras" v={res.duras} tone={res.duras ? "bad" : "ok"} />
        </div>

        {/* Barra */}
        <div className="card flex flex-wrap items-center gap-2 py-2">
          {p.modo === "editar" && !soloLectura ? (
            <>
              <button className="btn-secondary" onClick={deshacer} disabled={!pasado.length} title="Ctrl+Z">↶ Deshacer</button>
              <button className="btn-secondary" onClick={rehacer} disabled={!futuro.length} title="Ctrl+Y">↷ Rehacer</button>
              <button className="btn-secondary" onClick={() => void guardar()} disabled={!sucio}>Guardar borrador</button>
              <button className="btn-secondary" onClick={terminar}>Terminar edición</button>
              <button className="btn-primary" onClick={lista} disabled={res.duras > 0} title={res.duras ? "Corrige las violaciones duras para habilitar" : ""}>Marcar como lista</button>
              <span className="text-xs text-slate-500">{sucio ? `Cambios sin guardar (${cambios.length})` : guardado ? `Guardado ${guardado}` : ""}</span>
            </>
          ) : (
            <span className="badge bg-slate-100 text-slate-700">Solo lectura</span>
          )}
          <span className="ml-auto text-xs text-slate-500">Versión {p.version.numero} · {p.version.estado === "lista" ? "Lista" : "Borrador"}</span>
        </div>
        {msg && (
          <div role="status" className={`rounded-md border px-3 py-2 text-sm ${msg.t === "error" ? "border-red-200 bg-red-50 text-red-800" : msg.t === "warn" ? "border-amber-200 bg-amber-50 text-amber-800" : msg.t === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white"}`}>
            {msg.m} <button className="float-right text-xs opacity-60" onClick={() => setMsg(null)}>✕</button>
          </div>
        )}

        <div className="flex gap-1 border-b border-slate-200 text-sm">
          {([["seccion", "Por sección"], ["docente", "Por docente"], ["vacantes", `Vacantes (${vacantes.length})`], ["reglas", `Reglas y alertas (${viols.length + d.alertas.length})`]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-3 py-2 ${tab === k ? "border-mined-600 font-medium text-mined-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{l}</button>
          ))}
        </div>

        {tab === "seccion" && seccion && (
          <div className="grid grid-cols-12 gap-3">
            <aside className="col-span-12 max-h-[70vh] overflow-y-auto rounded-lg border bg-white md:col-span-2">
              {(["M", "V"] as Jornada[]).map((j) => {
                const ss = d.secciones.filter((s) => s.jornada === j && (!s.aula || d.secciones.find((x) => x.aula === s.aula) === s));
                if (!ss.length) return null;
                return (
                  <div key={j}>
                    <div className="sticky top-0 bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">{j === "M" ? "Mañana" : "Tarde"}</div>
                    {ss.map((s) => {
                      const pend = d.tareas.filter((t) => t.seccionId === s.id && !t.docenteId).reduce((a, t) => a + t.horas, 0);
                      return (
                        <button key={s.id} onClick={() => { setSecId(s.id); setSel(null); }} className={`block w-full border-b px-2 py-1.5 text-left text-xs hover:bg-slate-50 ${s.id === secId ? "bg-mined-50 font-medium" : ""}`}>
                          {s.aula ? `Aula ${s.aula} (${d.secciones.filter((x) => x.aula === s.aula).map((x) => `${x.grado}°`).join("/")})` : s.label}
                          <span className="float-right flex gap-1">
                            {pend > 0 && <span className="badge bg-amber-100 text-amber-800">{pend}h</span>}
                            {violSec(s.id) > 0 && <span className="badge bg-red-100 text-red-700">{violSec(s.id)}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </aside>

            <section className="col-span-12 md:col-span-7">
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-semibold">{seccion.label}</h2>
                <span className="text-xs text-slate-500">Tipología {seccion.tipologia} · {seccion.jornada === "M" ? "Mañana" : "Tarde"}{seccion.titular ? (seccion.aula ? " · Multigrado (mismo horario en el aula)" : " · Grado único") : " · Especialistas"}</span>
              </div>
              <div data-grid onKeyDown={onGridKey} role="grid" aria-label={`Horario de ${seccion.label}`}>
                <Cuadricula jornada={seccion.jornada} rd={rd} render={(dia, b) => {
                  const c = celdaDe(seccion.id, dia, b);
                  const t = c ? tarMap.get(c.tareaId) : undefined;
                  const id = `cell::${seccion.id}::${dia}::${b}`;
                  const ev = (mapaTeclado ?? mapa).get(id);
                  const choque = viols.some((v) => v.codigo === "CHOQUE" && v.seccionId === seccion.id && v.dia === dia && v.bloque === b);
                  return (
                    <CeldaDnD key={id} id={id} disabled={soloLectura} estado={ev?.estado} titulo={ev?.motivo}
                      seleccionada={!!sel && sel.dia === dia && sel.bloque === b} foco={foco.dia === dia && foco.bloque === b} dataCelda={`${dia}-${b}`}
                      onFocus={() => setFoco({ dia, bloque: b })}>
                      {t ? <ContenidoCelda nombre={N(t.asignatura)} asig={t.asignatura} docente={t.docenteId ? docMap.get(t.docenteId)?.nombre ?? "" : null} choque={choque} fijado={c!.fijado} /> : <span className="text-xs text-red-500">Vacío</span>}
                    </CeldaDnD>
                  );
                }} />
              </div>
              {!soloLectura && <p className="mt-2 text-xs text-slate-500">Arrastra una clase sobre otra para intercambiarlas. Con teclado: Enter para tomar, flechas para mover, Enter para soltar, Esc para cancelar.</p>}
            </section>

            <aside className="col-span-12 space-y-3 md:col-span-3">
              <div className="rounded-lg border bg-white p-2">
                <h3 className="mb-1 text-sm font-semibold">Tareas de la sección</h3>
                {d.tareas.filter((t) => t.seccionId === seccion.id).map((t) => (
                  <TareaDrop key={t.id} id={`tarea-drop::${t.id}`} estado={mapa.get(`tarea-drop::${t.id}`)?.estado} titulo={mapa.get(`tarea-drop::${t.id}`)?.motivo}>
                    <div className="flex items-center gap-2">
                      <span className="h-3 w-3 rounded-sm" style={{ background: COLORES[t.asignatura].bg, border: `1px solid ${COLORES[t.asignatura].fg}` }} />
                      <span className="flex-1 text-xs">{N(t.asignatura)} · {t.horas} h</span>
                      {!soloLectura && !t.docenteId && <button className="text-[10px] text-mined-600 hover:underline" onClick={() => proponer(t.id)}>Proponer vacante</button>}
                    </div>
                    {t.docenteId ? (
                      <Arrastrable id={`asig::${t.id}`} disabled={soloLectura} className="mt-0.5 cursor-grab rounded bg-slate-100 px-1.5 py-0.5 text-xs">{docMap.get(t.docenteId)?.nombre}</Arrastrable>
                    ) : (
                      <Arrastrable id={`tarea::${t.id}`} disabled={soloLectura} className="mt-0.5 cursor-grab rounded border border-dashed border-amber-400 bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">Docente pendiente</Arrastrable>
                    )}
                  </TareaDrop>
                ))}
                {!soloLectura && <SinDocente />}
              </div>

              <div className="rounded-lg border bg-white p-2">
                <h3 className="mb-1 text-sm font-semibold">Docentes</h3>
                <input className="input mb-2 w-full" placeholder="Buscar docente o área" value={busca} onChange={(e) => setBusca(e.target.value)} />
                <div className="max-h-80 space-y-1 overflow-y-auto">
                  {d.docentes
                    .filter((x) => !busca || `${x.nombre} ${x.areas.join(" ")}`.toLowerCase().includes(busca.toLowerCase()))
                    .sort((a, b) => {
                      const afA = Math.max(0, ...d.tareas.filter((t) => t.seccionId === seccion.id).map((t) => afinidad(a.areas, t.asignatura, rd)));
                      const afB = Math.max(0, ...d.tareas.filter((t) => t.seccionId === seccion.id).map((t) => afinidad(b.areas, t.asignatura, rd)));
                      return afB - afA || a.nombre.localeCompare(b.nombre);
                    })
                    .map((x) => {
                      const h = horasDoc.get(x.id) ?? { M: 0, V: 0 };
                      const full = h[seccion.jornada] >= rd.limites.horasPorJornada;
                      return (
                        <Arrastrable key={x.id} id={`doc::${x.id}`} disabled={soloLectura} className={`cursor-grab rounded border px-2 py-1 text-xs ${full ? "border-slate-200 bg-slate-50 text-slate-400" : "border-slate-200 bg-white hover:border-mined-500"}`}>
                          <div className="flex justify-between"><span className="font-medium">{x.nombre}</span><button className="text-[10px] text-mined-600" onPointerDown={(e) => e.stopPropagation()} onClick={() => { setDocId(x.id); setTab("docente"); }}>horario</button></div>
                          <div className="flex justify-between text-[10px] text-slate-500"><span>{x.areas.join(", ") || "—"}{x.titular2026 ? " · titular 2026" : ""}</span><span>M {h.M}/25 · T {h.V}/25</span></div>
                        </Arrastrable>
                      );
                    })}
                </div>
              </div>
            </aside>
          </div>
        )}

        {tab === "docente" && (
          <VistaDocente d={d} rd={rd} docId={docId || d.docentes[0]?.id} setDocId={setDocId} N={N} horas={horasDoc} />
        )}

        {tab === "vacantes" && (
          <VistaVacantes d={d} rd={rd} vacantes={vacantes} N={N} codigo={p.codigo} soloLectura={soloLectura} secMap={secMap} tarMap={tarMap}
            onProponer={proponer} onQuitar={(id) => aplicar({ ...d, vacantes: d.vacantes.filter((v) => v.id !== id) }, `eliminar vacante ${id}`)} />
        )}

        {tab === "reglas" && <VistaReglas viols={viols} alertas={d.alertas} onIr={(sid) => { if (sid) { setSecId(sid); setTab("seccion"); } }} />}
      </div>

      <DragOverlay>{arrastre ? <div className="rounded bg-mined-600 px-2 py-1 text-xs text-white shadow-lg">{arrastre.label}</div> : null}</DragOverlay>

      {descarga && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold">Propuesta marcada como lista</h2>
            <p className="mt-1 text-sm text-slate-600">Se creó la versión {descarga} (inmutable) y se liberó el bloqueo. Descarga la propuesta:</p>
            <div className="mt-4 flex gap-2">
              <a className="btn-primary" href={`/api/ce/${p.codigo}/export?formato=pdf&version=${descarga}`}>PDF</a>
              <a className="btn-primary" href={`/api/ce/${p.codigo}/export?formato=xlsx&version=${descarga}`}>Excel</a>
              <a className="btn-primary" href={`/api/ce/${p.codigo}/export?formato=csv&version=${descarga}`}>CSV (.zip)</a>
            </div>
            <div className="mt-6 text-right"><Link className="btn-secondary" href={`/ce/${p.codigo}`}>Cerrar</Link></div>
          </div>
        </div>
      )}
    </DndContext>
  );
}

/* ───────────── componentes ───────────── */
function Kpi({ l, v, tone, sub }: { l: string; v: string | number; tone?: "ok" | "warn" | "bad"; sub?: string }) {
  const c = tone === "bad" ? "text-red-700" : tone === "warn" ? "text-amber-700" : tone === "ok" ? "text-emerald-700" : "";
  return <div className="card py-2"><div className="text-[11px] text-slate-500">{l}</div><div className={`text-xl font-semibold ${c}`}>{v}</div>{sub && <div className="text-[10px] text-slate-400">{sub}</div>}</div>;
}

export function Cuadricula({ jornada, rd, render }: { jornada: Jornada; rd: RulesData; render: (dia: number, bloque: number) => React.ReactNode }) {
  const J = rd.jornadas[jornada];
  return (
    <div className="overflow-x-auto rounded-lg border bg-white">
      <div className="grid min-w-[640px] grid-cols-[80px_repeat(5,1fr)] text-xs">
        <div className="border-b bg-slate-50 p-1.5 font-semibold">Hora</div>
        {rd.dias.map((d) => <div key={d} className="border-b border-l bg-slate-50 p-1.5 text-center font-semibold">{d}</div>)}
        {[1, 2, 3, 4, 5].map((b) => (
          <div key={b} className="contents">
            {(b === 2 || b === 4) && <div className="col-span-6 bg-slate-50 py-0.5 text-center text-[10px] text-slate-400">Receso {J.recesos[b === 2 ? 0 : 1].join("–")}</div>}
            <div className="border-t bg-slate-50 p-1.5 text-[11px] text-slate-600"><div className="font-semibold">{b}.ª</div>{J.bloques[b - 1].inicio}–{J.bloques[b - 1].fin}</div>
            {[0, 1, 2, 3, 4].map((dia) => <div key={dia} className="border-l border-t p-0.5">{render(dia, b)}</div>)}
          </div>
        ))}
      </div>
    </div>
  );
}

function ContenidoCelda({ nombre, asig, docente, choque, fijado, gris }: { nombre: string; asig: keyof typeof COLORES; docente: string | null; choque?: boolean; fijado?: boolean; gris?: boolean }) {
  const col = gris ? { bg: "#e5e7eb", fg: "#6b7280" } : docente === null ? { ...PENDIENTE_COLOR } : COLORES[asig];
  const rayado = COLORES[asig]?.rayado;
  return (
    <div className={`h-full min-h-[52px] rounded p-1 leading-tight ${choque ? "outline outline-2 outline-red-500" : ""}`}
      style={{ background: rayado && !gris ? `repeating-linear-gradient(45deg, ${col.bg}, ${col.bg} 6px, #ffffff 6px, #ffffff 9px)` : col.bg, color: col.fg }}>
      <div className="font-semibold">{nombre}{fijado ? " •" : ""}</div>
      <div className="text-[10px] opacity-80">{docente === null ? "Docente pendiente" : docente}</div>
    </div>
  );
}

function CeldaDnD({ id, disabled, estado, titulo, seleccionada, foco, children, dataCelda, onFocus }: { id: string; disabled: boolean; estado?: Resultado["estado"]; titulo?: string; seleccionada: boolean; foco: boolean; children: React.ReactNode; dataCelda: string; onFocus: () => void }) {
  const drag = useDraggable({ id, disabled });
  const drop = useDroppable({ id, disabled });
  return (
    <div
      ref={(n) => { drag.setNodeRef(n); drop.setNodeRef(n); }}
      {...drag.listeners}
      {...drag.attributes}
      role="gridcell"
      tabIndex={foco ? 0 : -1}
      data-celda={dataCelda}
      onFocus={onFocus}
      title={titulo}
      aria-selected={seleccionada}
      className={`rounded outline-none focus-visible:ring-2 focus-visible:ring-mined-500 ${estado ? COLOR_ESTADO[estado] : ""} ${seleccionada ? "ring-2 ring-mined-600" : ""} ${drag.isDragging ? "opacity-40" : ""} ${disabled ? "" : "cursor-grab"}`}
    >
      {children}
    </div>
  );
}

function Arrastrable({ id, disabled, className, children }: { id: string; disabled: boolean; className: string; children: React.ReactNode }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id, disabled });
  return <div ref={setNodeRef} {...listeners} {...attributes} className={`${className} ${isDragging ? "opacity-40" : ""}`}>{children}</div>;
}

function TareaDrop({ id, estado, titulo, children }: { id: string; estado?: Resultado["estado"]; titulo?: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <div ref={setNodeRef} title={titulo} className={`mb-1 rounded p-1 ${estado ? COLOR_ESTADO[estado] : ""} ${isOver ? "bg-slate-100" : ""}`}>{children}</div>;
}

function SinDocente() {
  const { setNodeRef, isOver } = useDroppable({ id: "sin-docente" });
  return <div ref={setNodeRef} className={`mt-2 rounded border-2 border-dashed p-2 text-center text-xs ${isOver ? "border-amber-500 bg-amber-50" : "border-slate-300 text-slate-500"}`}>Suelta aquí un docente para dejar la tarea “Sin docente”</div>;
}

function VacanteDrop({ id, children }: { id: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `vac::${id}` });
  return <div ref={setNodeRef} className={`card ${isOver ? "ring-2 ring-mined-500" : ""}`}>{children}</div>;
}

function VistaDocente({ d, rd, docId, setDocId, N, horas }: { d: DatosVersion; rd: RulesData; docId?: string; setDocId: (s: string) => void; N: (a: string) => string; horas: Map<string, { M: number; V: number }> }) {
  const x = d.docentes.find((y) => y.id === docId);
  const tar = new Map(d.tareas.map((t) => [t.id, t]));
  const sec = new Map(d.secciones.map((s) => [s.id, s]));
  return (
    <div className="space-y-3">
      <select className="input w-96" value={docId} onChange={(e) => setDocId(e.target.value)}>
        {[...d.docentes].sort((a, b) => a.nombre.localeCompare(b.nombre)).map((y) => <option key={y.id} value={y.id}>{y.nombre} — {y.areas.join(", ")}</option>)}
      </select>
      {x && (
        <>
          <p className="text-sm text-slate-600">Áreas 2026: <b>{x.areas.join(", ") || "—"}</b>{x.titular2026 ? " · fue titular en 2026" : ""} · Turnos 2026: {x.turnos.join(", ").toLowerCase()} · Mañana {horas.get(x.id)?.M ?? 0}/25 h · Tarde {horas.get(x.id)?.V ?? 0}/25 h</p>
          {(["M", "V"] as Jornada[]).map((j) => (
            <div key={j}>
              <h3 className="mb-1 font-semibold">{j === "M" ? "Mañana" : "Tarde"}</h3>
              <Cuadricula jornada={j} rd={rd} render={(dia, b) => {
                const c = d.plan.find((p) => p.dia === dia && p.bloque === b && tar.get(p.tareaId)?.docenteId === x.id && sec.get(p.seccionId)?.jornada === j);
                if (c) { const t = tar.get(c.tareaId)!; return <ContenidoCelda nombre={N(t.asignatura)} asig={t.asignatura} docente={sec.get(c.seccionId)!.label} />; }
                const e = d.externos.find((z) => z.docenteId === x.id && z.jornada === j && z.dia === dia && z.bloque === b);
                if (e) return <ContenidoCelda nombre={`CE ${e.centro}`} asig="LEN" docente={`Otro centro${e.usuario ? ` · ${e.usuario}` : ""}`} gris />;
                return null;
              }} />
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function VistaVacantes({ d, rd, vacantes, N, codigo, soloLectura, secMap, tarMap, onProponer, onQuitar }: {
  d: DatosVersion; rd: RulesData; vacantes: Vacante[]; N: (a: string) => string; codigo: string; soloLectura: boolean;
  secMap: Map<string, Seccion>; tarMap: Map<string, Tarea>; onProponer: (id: string) => void; onQuitar: (id: string) => void;
}) {
  const [cand, setCand] = useState<Record<string, { cargando: boolean; lista: { nombre: string; texto: string; areas: string[]; horasLibres: number }[] }>>({});
  const enEquipo = new Set(d.vacantes.filter((v) => v.origen === "equipo").flatMap((v) => v.tareaIds));
  const pendientes = d.tareas.filter((t) => !t.docenteId && !secMap.get(t.seccionId)?.titular);
  const ver = async (v: Vacante) => {
    setCand((c) => ({ ...c, [v.id]: { cargando: true, lista: [] } }));
    const gu = v.nombre.includes("Grado único") || v.nombre.includes("multigrado") ? 1 : 0;
    const r = await fetch(`/api/ce/${codigo}/candidatos?area=${v.area}&jornada=${v.jornada}&gu=${gu}`);
    const j = r.ok ? await r.json() : { candidatos: [] };
    setCand((c) => ({ ...c, [v.id]: { cargando: false, lista: j.candidatos } }));
  };
  return (
    <div className="grid grid-cols-12 gap-3">
      <aside className="col-span-12 md:col-span-3">
        <div className="rounded-lg border bg-white p-2">
          <h3 className="mb-1 text-sm font-semibold">Tareas pendientes ({pendientes.reduce((a, t) => a + t.horas, 0)} h)</h3>
          <p className="mb-2 text-[11px] text-slate-500">Arrastra una tarea a una vacante para agregarla.</p>
          <div className="max-h-[65vh] space-y-1 overflow-y-auto">
            {pendientes.map((t) => (
              <Arrastrable key={t.id} id={`tarea::${t.id}`} disabled={soloLectura} className="cursor-grab rounded border bg-white px-2 py-1 text-xs">
                <div className="flex justify-between"><span>{secMap.get(t.seccionId)?.label}</span><span className="font-medium">{t.horas} h</span></div>
                <div className="flex justify-between text-slate-500"><span>{N(t.asignatura)}</span>{enEquipo.has(t.id) ? <span className="text-emerald-700">en plaza</span> : !soloLectura && <button className="text-mined-600" onPointerDown={(e) => e.stopPropagation()} onClick={() => onProponer(t.id)}>Proponer vacante</button>}</div>
              </Arrastrable>
            ))}
          </div>
        </div>
      </aside>
      <section className="col-span-12 grid grid-cols-1 gap-3 md:col-span-9 lg:grid-cols-2">
        {vacantes.map((v) => {
          const slots = d.plan.filter((c) => v.tareaIds.includes(c.tareaId));
          return (
            <VacanteDrop key={v.id} id={v.id}>
              <div className="flex items-start justify-between">
                <div>
                  <span className="tag-propuesta mr-2">Propuesta</span>
                  <span className="badge bg-slate-100 text-slate-600">{v.origen === "equipo" ? "Del equipo" : "Sugerida"}</span>
                  <h3 className="mt-1 font-semibold">{v.nombre}</h3>
                  <p className="text-xs text-slate-500">{v.jornada === "M" ? "Mañana" : "Tarde"} · {v.horas} h · {new Set(v.tareaIds.map((id) => tarMap.get(id)?.seccionId)).size} secciones</p>
                </div>
                {!soloLectura && v.origen === "equipo" && <button className="text-xs text-red-600" onClick={() => onQuitar(v.id)}>Quitar</button>}
              </div>
              <div className="mt-2 grid grid-cols-5 gap-0.5 text-[9px]">
                {rd.dias.map((dn, di) => (
                  <div key={dn}>
                    <div className="text-center font-semibold text-slate-500">{dn.slice(0, 2)}</div>
                    {[1, 2, 3, 4, 5].map((b) => {
                      const c = slots.find((x) => x.dia === di && x.bloque === b);
                      const t = c && tarMap.get(c.tareaId);
                      return <div key={b} className="mt-0.5 h-6 truncate rounded px-0.5" style={{ background: t ? COLORES[t.asignatura].bg : "#f8fafc", color: t ? COLORES[t.asignatura].fg : undefined }}>{t ? `${secMap.get(t.seccionId)?.grado}° ${secMap.get(t.seccionId)?.letra} ${N(t.asignatura).slice(0, 8)}` : ""}</div>;
                    })}
                  </div>
                ))}
              </div>
              <div className="mt-2">
                <button className="text-xs text-mined-600 hover:underline" onClick={() => ver(v)}>Ver candidatos de otros CE del distrito</button>
                {cand[v.id]?.cargando && <p className="text-xs text-slate-500">Buscando…</p>}
                {cand[v.id] && !cand[v.id].cargando && (
                  <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-xs">
                    {cand[v.id].lista.length === 0 && <li className="text-slate-500">Sin candidatos con el turno contrario libre y área compatible.</li>}
                    {cand[v.id].lista.map((c, i) => <li key={i} className="rounded bg-slate-50 p-1"><b>{c.nombre}</b> <span className="tag-propuesta">Propuesta</span><br />{c.texto} · {c.horasLibres} h libres</li>)}
                  </ul>
                )}
              </div>
            </VacanteDrop>
          );
        })}
        {!vacantes.length && <p className="text-sm text-slate-500">No hay tareas pendientes: no se proponen vacantes.</p>}
      </section>
    </div>
  );
}

function VistaReglas({ viols, alertas, onIr }: { viols: Violacion[]; alertas: { tipo: string; mensaje: string; ref?: string }[]; onIr: (sid?: string) => void }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="card">
        <h3 className="mb-2 font-semibold">Validación en vivo ({viols.length})</h3>
        <ul className="max-h-[60vh] space-y-1 overflow-y-auto text-sm">
          {viols.length === 0 && <li className="text-emerald-700">Sin violaciones.</li>}
          {viols.map((v, i) => (
            <li key={i} className={`cursor-pointer rounded px-2 py-1 ${v.severidad === "dura" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-800"}`} onClick={() => onIr(v.seccionId)}>
              <b>{v.severidad === "dura" ? "Bloquea" : "Advertencia"}:</b> {v.mensaje}
            </li>
          ))}
        </ul>
      </div>
      <div className="card">
        <h3 className="mb-2 font-semibold">Alertas del procesamiento ({alertas.length})</h3>
        <ul className="max-h-[60vh] space-y-1 overflow-y-auto text-sm">
          {alertas.map((a, i) => <li key={i} className="rounded bg-slate-50 px-2 py-1"><span className="badge mr-1 bg-slate-200">{a.tipo}</span>{a.mensaje}</li>)}
        </ul>
      </div>
    </div>
  );
}
