"use client";
import { create } from "zustand";
import type { DatosVersion, ReservaExterna } from "@/lib/engine/types";

/** Estado del editor con historial propio (deshacer/rehacer ≥ 50 pasos). */
const LIMITE = 100;

interface EditorState {
  datos: DatosVersion;
  pasado: DatosVersion[];
  futuro: DatosVersion[];
  cambios: string[]; // resumen para la bitácora
  sucio: boolean;
  init: (d: DatosVersion) => void;
  aplicar: (d: DatosVersion, descripcion: string) => void;
  deshacer: () => void;
  rehacer: () => void;
  setExternos: (e: ReservaExterna[]) => void;
  limpio: () => void;
}

export const useEditor = create<EditorState>((set) => ({
  datos: null as unknown as DatosVersion,
  pasado: [],
  futuro: [],
  cambios: [],
  sucio: false,
  init: (datos) => set({ datos, pasado: [], futuro: [], cambios: [], sucio: false }),
  aplicar: (d, descripcion) =>
    set((s) => ({ datos: d, pasado: [...s.pasado, s.datos].slice(-LIMITE), futuro: [], cambios: [...s.cambios, descripcion], sucio: true })),
  deshacer: () =>
    set((s) => (s.pasado.length ? { datos: s.pasado[s.pasado.length - 1], pasado: s.pasado.slice(0, -1), futuro: [s.datos, ...s.futuro], cambios: [...s.cambios, "deshacer"], sucio: true } : s)),
  rehacer: () =>
    set((s) => (s.futuro.length ? { datos: s.futuro[0], futuro: s.futuro.slice(1), pasado: [...s.pasado, s.datos], cambios: [...s.cambios, "rehacer"], sucio: true } : s)),
  setExternos: (externos) => set((s) => ({ datos: { ...s.datos, externos } })),
  limpio: () => set({ sucio: false, cambios: [] }),
}));
