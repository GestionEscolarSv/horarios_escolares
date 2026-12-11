# Generador de Horarios 2027 · Coordinación de Gestión Escolar

Aplicación web en **Next.js 15 (App Router, TypeScript)** con **PostgreSQL en Neon** y **Drizzle ORM**. Recibe la planta docente 2026 de cada centro escolar (CE), genera la propuesta de asignación docente y horario 2027 con las reglas del Ministerio, permite ajustarla con arrastrar y soltar y la exporta a PDF, Excel o CSV.

Todo corre en Next.js: el motor está escrito en TypeScript (`lib/engine/motor.ts`). No hay servicio Python.

---

## 1. Puesta en marcha

### Requisitos
- Node.js 20 o superior
- Una base de datos en Neon (o PostgreSQL 16 local para desarrollo)

### Pasos

```bash
npm install
cp .env.example .env          # completa las variables (ver abajo)
npm run db:migrate            # crea las tablas (drizzle/)
npm run db:seed               # carga usuarios, catálogo de centros y reglas v1
npm run user:password -- tu.correo@edu.gob.sv --admin   # primer administrador (muestra una contraseña temporal)
npm run dev                   # http://localhost:3000
```

### Variables de entorno

| Variable | Para qué |
|---|---|
| `DATABASE_URL` | Cadena de conexión de Neon (`...?sslmode=require`). Si apunta a `localhost`, se usa `pg` en lugar del driver de Neon. |
| `AUTH_SECRET` | Secreto de Auth.js. Genera uno con `npx auth secret`. |
| `AUTH_ALLOWED_DOMAIN` | Dominio permitido (por defecto `edu.gob.sv`). |
| `ADMIN_EMAILS` | Correos que siempre entran como administrador (separados por coma). Igual necesitan contraseña asignada. |
| `DUI_SALT` | Sal del hash SHA-256 del DUI (solo se usa como llave interna cuando no hay correo). |
| `SOLVER_SECRET` / `CRON_SECRET` | Protegen la tarea programada `/api/cron/jobs`. |

### Inicio de sesión con usuario y contraseña (HU-01)

- El usuario es el correo institucional `@edu.gob.sv` (se puede escribir solo la parte antes de la @).
- Solo entra quien existe en `users` **y** tiene contraseña asignada. Las contraseñas se guardan con scrypt (`lib/password.ts`).
- El primer administrador se crea desde la consola: `npm run user:password -- correo@edu.gob.sv --admin`. Después, el administrador asigna o restablece contraseñas en *Administración → Usuarios*, y cada usuario cambia la suya en *Mi cuenta*.
- Tras 5 intentos fallidos el usuario se bloquea 15 minutos (en memoria de cada instancia).
- Un usuario inactivo entra solo con lectura. Si el admin le quita la contraseña o lo elimina, su sesión se cierra en la siguiente revisión.
- La sesión dura **8 horas** (JWT). El rol se refresca cada 10 minutos, así un cambio de rol se aplica sin volver a entrar.
- El middleware exige sesión en todas las rutas salvo `/login`; cada Server Action y Route Handler revisa el rol.

---

## 2. Datos iniciales (semillas)

Los archivos que enviaste se convirtieron en `data/usuarios.json` y `data/centros.json`. Para regenerarlos con versiones nuevas, coloca los CSV en `data/` y ejecuta `npm run seed:build`:

| Archivo fuente | Destino | Lógica |
|---|---|---|
| `data/personal_cge.csv` (Personal CGE 2026) | tabla **users** — 91 usuarios | Solo filas con correo @edu.gob.sv; sin duplicados. **Roles:** CGE → `admin`, SGE → `coordinacion`, demás cargos (TGE, TF, TSDP) → `tecnico`. Estado distinto de “Activo” → `activo = false`. No se guardan teléfonos, DUI, placas ni correos personales. |
| `data/archivo_maestro.csv` (Archivo Maestro) | tabla **centros** — 3,200 CE | Código, nombre, grupo (BLOQUE B1–B16), zona, departamento, municipio, distrito, turno, matrícula, aulas integradas, director (sin teléfonos). **Tipo** por el nombre (Centro escolar / Complejo / Instituto; el motor lo corrige con los grados). **Fase:** G3–G5 → Fase 2; G1/G2 y demás → columna “Fase” (F1–F3) o Fase 2 con alerta. **Técnico asignado:** se enlaza “NOMBRE DEL TGE” con el usuario (1,936 CE enlazados). |

Nombres de TGE del maestro que no están en el archivo de personal (quedan como texto, sin usuario): Zahaira Trillos, Matias Gutierrez, Ethel Gutierrez, Paolo Gonzalez. Cuando se agreguen como usuarios, vuelve a importar el maestro desde *Catálogo de centros*.

Desde la aplicación, Administración permite volver a importar el **Personal CGE**, el **Archivo Maestro** y la **Clasificación de centros** (fase de G1 y G2) sin tocar las propuestas.

> Los CSV originales contienen datos personales (teléfonos, DUI, placas). Están en `.gitignore`; no los subas al repositorio.

---

## 3. Qué incluye

| Historia | Dónde |
|---|---|
| HU-01 Login usuario y contraseña | `/login`, `auth.ts` |
| HU-02 Subir archivo (xlsx/xls/csv, UTF-8 o Latin-1, `,` o `;`, varios CE, reporte por fila) | `/subir`, `lib/import/planta.ts`, `POST /api/uploads` |
| HU-03 Ver propuesta (sección / docente, recesos, colores, resumen) | `/ce/[codigo]`, `components/Editor.tsx` |
| HU-04 Arrastrar y soltar (intercambiar clases, asignar/quitar docentes, deshacer/rehacer 100 pasos, teclado) | `/ce/[codigo]/editar` |
| HU-05 Validación en vivo (duras / advertencias) | `lib/validate/index.ts` (misma función en navegador y servidor) |
| HU-06 Bloqueo por CE (2 min, latido 30 s, espera con sondeo 10 s, forzar, máx. 3 CE) | `lib/lock.ts`, `/api/ce/[codigo]/lock` |
| HU-07 Disponibilidad entre CE (reserva en transacción, PK `reservas_docente`) | `lib/reservas.ts` |
| HU-08 Vacantes (proponer, sugeridas, ≤ 25 h sin choques) | `lib/engine/vacantes.ts` |
| HU-09 Candidatos de otros CE del distrito (solo lectura) | `lib/candidatos.ts` |
| HU-10 Autoguardado 20 s, marcar como lista (0 violaciones duras) | `editar/actions.ts` |
| HU-11 Exportes PDF / Excel / CSV (.zip), sin DUI ni teléfono, marca BORRADOR | `lib/export/*`, `/api/ce/[codigo]/export` |
| HU-12 Versiones, comparar, restaurar, bitácora | `/ce/[codigo]/versiones` |
| HU-13 Tablero filtrable + totales de vacantes exportables | `/ce`, `/vacantes` |
| HU-14 Tabla de reglas versionada | `/admin/reglas` |
| Administración de usuarios y catálogo de centros | `/admin/usuarios`, `/admin/centros` |

### El motor en TypeScript

`lib/engine/motor.ts` sigue los seis pasos de la sección 3 del requerimiento, leyendo siempre la tabla de reglas:

1. Modelo del CE (secciones, tipo de centro, fase, multigrado, historial del docente en todos sus CE).
2. Tareas por tipología (2.6).
3. Asignación: titulares por peso 12/8/1 + bonos; obligatorias LEN/MAT/ING; especialistas por escasez y afinidad × horas + continuidad; límites de 25 h por jornada, *share* entre CE y regla Fase 1.
4. Horario: construcción aleatorizada con bloques dobles, máximo por día, bloqueos de otros CE, búsqueda local y rondas de “deshacer y rehacer” para quitar choques.
5. Reparación: si una tarea sigue chocando se intenta pasarla a otro docente permitido libre en esos bloques; si no, queda “Docente pendiente” con alerta.
6. Vacantes (plazas de 25 h por área y jornada) y ambas cifras: *sin reorganizar* y *reorganizando*.

Reemplaza los modelos CP-SAT por heurísticas: no garantiza el óptimo, pero el validador independiente revisa cada resultado. En una prueba con 70 secciones y 87 docentes tardó ~1.3 s, con 98 % de cobertura y 0 violaciones duras.

**Pendiente o simplificado respecto al requerimiento:**
- El *horario tipo* (+3 por bloque) no se usa todavía porque no hay archivo de horario tipo; el peso ya existe en reglas.
- Los directivos con carga que no vienen en el archivo generan una alerta, pero no se agregan solos (no traen correo).
- El archivo original se guarda en la base (base64) para auditoría; si prefieres Vercel Blob o S3, cambia `uploads.blobUrl`.
- El tiempo real es por sondeo (15 s disponibilidad, 10 s espera de bloqueo, 2 s trabajos), como en la v1 del requerimiento.

---

## 4. Pruebas

```bash
npm test          # Vitest: reglas 2.6/2.7/2.8, motor, validador, editor y vacantes
npm run typecheck
```

Casos cubiertos: TF-08, TF-10, TF-12, TF-13, TF-14, TF-15, TF-16, TF-19, TF-21, TF-23–TF-27, TF-39, TF-40. Además se probaron a mano TF-03 (CSV Latin-1 con `;`), TF-05, TF-06, TF-09, TF-31, TF-36 y TF-37.

---

## 5. Despliegue en Vercel

1. Importa el repositorio en Vercel y agrega las variables de entorno.
2. Usa una rama de Neon para *preview* y otra para *producción*.
3. Antes del primer despliegue ejecuta `npm run db:migrate && npm run db:seed` contra la base de producción y crea el primer administrador con `npm run user:password -- correo@edu.gob.sv --admin`.
4. `vercel.json` programa `/api/cron/jobs` una vez al día (08:00 UTC = 02:00 en El Salvador), por el límite del plan Hobby. Es un respaldo: la consulta de estado de cada trabajo (`/api/jobs/[id]`, cada 2 s) ya relanza los que quedan en cola más de 5 minutos y marca como error los que pasan de 6 minutos. Con plan Pro se puede volver a `*/5 * * * *`.
5. El procesamiento corre en segundo plano con `after()` (`maxDuration = 300`).

## 6. Estructura

```
app/(auth)/login            inicio de sesión
app/(main)/ce               tablero, vista, editor con bloqueo, versiones
app/(main)/subir            carga de archivos
app/(main)/vacantes         totales nacionales
app/(main)/admin            usuarios, catálogo de centros, reglas
app/api/...                 uploads, jobs, lock, export, candidatos, disponibilidad, reglas, cron
lib/db                      esquema Drizzle y cliente (Neon / pg)
lib/engine                  motor y vacantes
lib/validate                validador compartido
lib/import                  lectura del archivo del CE y de catálogos
lib/export                  Excel, CSV, PDF
data/                       semillas (usuarios.json, centros.json)
drizzle/                    migraciones
tests/unit                  pruebas
```
