/**
 * Configuración inicial de reglas (sección 2 del requerimiento, confirmada por coordinación al 28-nov-2026).
 * Se guarda en la tabla `rules` (jsonb) y se edita desde /admin/reglas: el código solo lee de ahí.
 */
export const AREAS = ["LEN", "MAT", "CIE", "SOC", "ART", "EF", "ING", "INF", "ESP", "PV", "OTRA"] as const;
export type Area = (typeof AREAS)[number];

export const ASIGNATURAS = [
  "LEN", "REM_LEN", "MAT", "REM_MAT", "CIE", "TEC", "DP", "SOC", "ART", "EF", "EF_ART", "ING",
] as const;
export type Asignatura = (typeof ASIGNATURAS)[number];

export const TIPOLOGIAS = ["A", "B", "C", "D", "E", "F", "G"] as const;
export type Tipologia = (typeof TIPOLOGIAS)[number];

export interface Bloque { inicio: string; fin: string }
export interface RulesData {
  jornadas: Record<"M" | "V", { bloques: Bloque[]; recesos: [string, string][] }>;
  dias: string[];
  nombresAsignatura: Record<Asignatura, { fase2: string; fase3: string }>;
  horas: Record<Tipologia, Partial<Record<Asignatura, number>>>;
  /** Matriz 2026→2027: peso por área; ausente = prohibida. "*" = cualquier otra. */
  matriz: Record<Asignatura, { pesos: Partial<Record<Area | "*", number>>; obligatoria?: boolean; soloBachillerato?: boolean }>;
  titular: { pesoTitular2026: number; pesoBasico: number; pesoRespaldo: number; bonoSeccion: number; bonoAulaIntegrada: number };
  pesos: { continuidad: number; preferenciaLenMat: number; pendientePorHora: number; obligacionIncumplida: number; horarioTipo: number; choque: number };
  limites: { horasPorJornada: number; horasSeccion: number; fase1Dobles: number; maxPorDiaFactor: number };
  bloquesDobles: { asignaturas: Asignatura[]; tipologias: Tipologia[] };
  gradoUnico: { centroEscolar: [number, number]; complejo: [number, number] };
  areaMap: Record<string, Area>;
}

export const DEFAULT_RULES: RulesData = {
  jornadas: {
    M: {
      bloques: [
        { inicio: "07:00", fin: "07:55" }, { inicio: "08:10", fin: "09:05" }, { inicio: "09:05", fin: "10:00" },
        { inicio: "10:10", fin: "11:05" }, { inicio: "11:05", fin: "12:00" },
      ],
      recesos: [["07:55", "08:10"], ["10:00", "10:10"]],
    },
    V: {
      bloques: [
        { inicio: "13:00", fin: "13:55" }, { inicio: "14:10", fin: "15:05" }, { inicio: "15:05", fin: "16:00" },
        { inicio: "16:10", fin: "17:05" }, { inicio: "17:05", fin: "18:00" },
      ],
      recesos: [["13:55", "14:10"], ["16:00", "16:10"]],
    },
  },
  dias: ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"],
  nombresAsignatura: {
    LEN: { fase2: "Lenguaje", fase3: "Lenguaje" },
    REM_LEN: { fase2: "Remediación Lenguaje", fase3: "Refuerzo Lenguaje" },
    MAT: { fase2: "Matemática", fase3: "Matemática" },
    REM_MAT: { fase2: "Remediación Matemática", fase3: "Refuerzo Matemática" },
    CIE: { fase2: "Ciencias", fase3: "Ciencias" },
    TEC: { fase2: "Tecnología (IA)", fase3: "Tecnología (IA)" },
    DP: { fase2: "Desarrollo del Pensamiento", fase3: "Desarrollo del Pensamiento" },
    SOC: { fase2: "Sociales", fase3: "Sociales" },
    ART: { fase2: "Artes", fase3: "Artes" },
    EF: { fase2: "Ed. Física", fase3: "Ed. Física" },
    EF_ART: { fase2: "Ed. Física / Artes", fase3: "Ed. Física / Artes" },
    ING: { fase2: "Inglés", fase3: "Inglés" },
  },
  horas: {
    A: { LEN: 10, MAT: 10, CIE: 2, TEC: 1, SOC: 1, EF: 1 },
    B: { LEN: 10, MAT: 10, CIE: 2, SOC: 1, ART: 1, EF: 1 },
    C: { LEN: 10, MAT: 10, CIE: 3, SOC: 1, EF_ART: 1 },
    D: { LEN: 5, REM_LEN: 4, MAT: 5, REM_MAT: 3, CIE: 2, TEC: 1, SOC: 2, ART: 1, EF: 2 },
    E: { LEN: 5, REM_LEN: 3, MAT: 5, REM_MAT: 2, CIE: 3, TEC: 1, DP: 4, SOC: 1, EF_ART: 1 },
    F: { LEN: 5, REM_LEN: 1, MAT: 5, REM_MAT: 1, CIE: 6, SOC: 2, EF: 1, ING: 4 },
    G: { LEN: 5, REM_LEN: 1, MAT: 5, REM_MAT: 1, CIE: 6, SOC: 2, EF: 1, ING: 4 },
  },
  matriz: {
    LEN: { pesos: { LEN: 10 }, obligatoria: true },
    MAT: { pesos: { MAT: 10 }, obligatoria: true },
    CIE: { pesos: { CIE: 10 } },
    SOC: { pesos: { SOC: 10 } },
    ART: { pesos: { ART: 10 } },
    ING: { pesos: { ING: 10 }, obligatoria: true, soloBachillerato: true },
    DP: { pesos: { LEN: 8, MAT: 8, CIE: 8 } },
    TEC: { pesos: { CIE: 10, "*": 5 } },
    EF: { pesos: { EF: 10, "*": 5 } },
    EF_ART: { pesos: { EF: 10, ART: 9, "*": 5 } },
    REM_LEN: { pesos: { LEN: 10, ING: 7, EF: 7, "*": 5 } },
    REM_MAT: { pesos: { MAT: 10, ING: 7, EF: 7, "*": 5 } },
  },
  titular: { pesoTitular2026: 12, pesoBasico: 8, pesoRespaldo: 1, bonoSeccion: 40, bonoAulaIntegrada: 60 },
  pesos: { continuidad: 15, preferenciaLenMat: 3, pendientePorHora: 1000, obligacionIncumplida: 800, horarioTipo: 3, choque: 500 },
  limites: { horasPorJornada: 25, horasSeccion: 25, fase1Dobles: 15, maxPorDiaFactor: 5 },
  bloquesDobles: { asignaturas: ["LEN", "MAT"], tipologias: ["A", "B", "C"] },
  gradoUnico: { centroEscolar: [2, 6], complejo: [2, 4] },
  areaMap: {
    LENGUAJE: "LEN", "LENGUAJE Y LITERATURA": "LEN", LECTURA: "LEN",
    MATEMATICA: "MAT", MATEMATICAS: "MAT",
    CIENCIAS: "CIE", "CIENCIA Y TECNOLOGIA": "CIE", "CIENCIAS NATURALES": "CIE", "CIENCIA, SALUD Y MEDIO AMBIENTE": "CIE", FISICA: "CIE", QUIMICA: "CIE", BIOLOGIA: "CIE",
    SOCIALES: "SOC", "ESTUDIOS SOCIALES": "SOC", MORAL: "SOC", "MORAL, URBANIDAD Y CIVICA": "SOC", "ESTUDIOS SOCIALES Y CIVICA": "SOC",
    ARTISTICA: "ART", "EDUCACION ARTISTICA": "ART", ARTES: "ART",
    "EDUCACION FISICA": "EF", "ED. FISICA": "EF", "EDUCACION FISICA Y DEPORTES": "EF",
    INGLES: "ING", "IDIOMA EXTRANJERO": "ING",
    INFORMATICA: "INF", COMPUTACION: "INF",
    "EDUCACION ESPECIAL": "ESP",
    "PROYECTO DE VIDA": "PV", "HABILIDADES PARA LA VIDA": "PV",
  },
};
