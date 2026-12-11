import type { Asignatura } from "@/lib/rules/default";

/** Colores por asignatura: iguales en pantalla y PDF (5.1). */
export const COLORES: Record<Asignatura, { bg: string; fg: string; rayado?: boolean }> = {
  LEN: { bg: "#dbeafe", fg: "#1e3a8a" },
  REM_LEN: { bg: "#eff6ff", fg: "#1e40af", rayado: true },
  MAT: { bg: "#fee2e2", fg: "#7f1d1d" },
  REM_MAT: { bg: "#fef2f2", fg: "#991b1b", rayado: true },
  CIE: { bg: "#dcfce7", fg: "#14532d" },
  TEC: { bg: "#e0e7ff", fg: "#312e81" },
  DP: { bg: "#fae8ff", fg: "#701a75" },
  SOC: { bg: "#fef3c7", fg: "#78350f" },
  ART: { bg: "#fce7f3", fg: "#831843" },
  EF: { bg: "#ccfbf1", fg: "#134e4a" },
  EF_ART: { bg: "#e0f2f1", fg: "#134e4a" },
  ING: { bg: "#ede9fe", fg: "#4c1d95" },
};

export const PENDIENTE_COLOR = { bg: "#f1f5f9", fg: "#475569" };
