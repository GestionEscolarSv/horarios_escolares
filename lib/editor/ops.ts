/**
 * Operaciones del editor (5.6), puras e inmutables: se validan con lib/validate antes de aplicarse.
 */
import type { RulesData } from "@/lib/rules/default";
import type { DatosVersion, Celda } from "@/lib/engine/types";
import { validar, type Violacion } from "@/lib/validate";

export type Resultado = { estado: "valido" | "advertencia" | "prohibido"; datos: DatosVersion; motivo?: string; nuevas: Violacion[] };

const clave = (v: Violacion) => `${v.codigo}|${v.mensaje}`;

/** Compara violaciones antes/después: lo que introduce el cambio decide verde/ámbar/rojo. */
export function evaluar(antes: DatosVersion, despues: DatosVersion, rd: RulesData, previas?: Violacion[]): Resultado {
  const a = new Set((previas ?? validar(antes, rd)).map(clave));
  const nuevas = validar(despues, rd).filter((v) => !a.has(clave(v)));
  const dura = nuevas.find((v) => v.severidad === "dura");
  if (dura) return { estado: "prohibido", datos: antes, motivo: dura.mensaje, nuevas };
  const adv = nuevas.find((v) => v.severidad === "advertencia");
  return { estado: adv ? "advertencia" : "valido", datos: despues, motivo: adv?.mensaje, nuevas };
}

function seccionesDeUnidad(d: DatosVersion, seccionId: string) {
  const s = d.secciones.find((x) => x.id === seccionId);
  return s?.aula ? d.secciones.filter((x) => x.aula === s.aula).map((x) => x.id) : [seccionId];
}

/** Arrastrar una celda sobre otra de la misma sección intercambia las dos clases (multigrado: en toda el aula). */
export function intercambiar(d: DatosVersion, seccionId: string, a: { dia: number; bloque: number }, b: { dia: number; bloque: number }): DatosVersion {
  if (a.dia === b.dia && a.bloque === b.bloque) return d;
  const secs = new Set(seccionesDeUnidad(d, seccionId));
  const plan: Celda[] = d.plan.map((c) => {
    if (!secs.has(c.seccionId)) return c;
    if (c.dia === a.dia && c.bloque === a.bloque) return { ...c, dia: b.dia, bloque: b.bloque, fijado: true };
    if (c.dia === b.dia && c.bloque === b.bloque) return { ...c, dia: a.dia, bloque: a.bloque, fijado: true };
    return c;
  });
  return { ...d, plan };
}

/** Tareas afectadas al asignar/quitar: en grado único o multigrado, toda la unidad. */
export function tareasDeUnidad(d: DatosVersion, tareaId: string) {
  const t = d.tareas.find((x) => x.id === tareaId);
  const s = d.secciones.find((x) => x.id === t?.seccionId);
  if (!t || !s) return [];
  if (!s.titular) return [t.id];
  const secs = new Set(seccionesDeUnidad(d, s.id));
  return d.tareas.filter((x) => secs.has(x.seccionId)).map((x) => x.id);
}

export function asignar(d: DatosVersion, tareaId: string, docenteId: string | null): DatosVersion {
  const ids = new Set(tareasDeUnidad(d, tareaId));
  return {
    ...d,
    tareas: d.tareas.map((t) => (ids.has(t.id) ? { ...t, docenteId, fijado: true } : t)),
    // si la tarea estaba en una vacante y ahora tiene docente, sale de la vacante
    vacantes: docenteId
      ? d.vacantes
          .map((v) => { const tareaIds = v.tareaIds.filter((x) => !ids.has(x)); return { ...v, tareaIds, horas: horasDe(d, tareaIds) }; })
          .filter((v) => v.tareaIds.length)
      : d.vacantes,
  };
}

export function horasDe(d: DatosVersion, tareaIds: string[]) {
  const set = new Set(tareaIds);
  return Math.min(d.tareas.filter((t) => set.has(t.id)).reduce((a, t) => a + t.horas, 0), 25);
}

/** Validación específica de Inglés con mensaje de TF-26. */
export function mensajeAsignacion(r: Resultado) {
  return r.motivo ?? "";
}
