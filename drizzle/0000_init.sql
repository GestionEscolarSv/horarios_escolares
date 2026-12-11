CREATE TABLE "bitacora" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"centro" text NOT NULL,
	"user_id" uuid NOT NULL,
	"accion" text NOT NULL,
	"antes" jsonb,
	"despues" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "candidatos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vacante_id" uuid NOT NULL,
	"docente_id" text NOT NULL,
	"centro_origen" text NOT NULL,
	"turno_libre" text NOT NULL,
	"afinidad" smallint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ce_locks" (
	"centro" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"token" uuid NOT NULL,
	"acquired_at" timestamp NOT NULL,
	"expires_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "centros" (
	"codigo" text PRIMARY KEY NOT NULL,
	"nombre" text NOT NULL,
	"grupo" text,
	"zona" text,
	"departamento" text,
	"municipio" text,
	"distrito" text NOT NULL,
	"area" text,
	"direccion" text,
	"coordenadas" text,
	"turno" text,
	"secciones" integer,
	"docentes_num" integer,
	"aulas" integer,
	"matricula" integer,
	"aulas_integradas" text,
	"plataforma" text,
	"fase_origen" text,
	"fase" smallint DEFAULT 2 NOT NULL,
	"fase_alerta" boolean DEFAULT false NOT NULL,
	"tipo" text,
	"director_nombre" text,
	"director_correo" text,
	"tecnico_nombre" text,
	"estado" text DEFAULT 'sin_archivo' NOT NULL,
	"tecnico_id" uuid,
	"version_actual_id" uuid,
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "docente_centro" (
	"docente_id" text NOT NULL,
	"centro" text NOT NULL,
	"turno_2026" text NOT NULL,
	"share" real NOT NULL,
	"directivo" boolean DEFAULT false NOT NULL,
	CONSTRAINT "docente_centro_docente_id_centro_turno_2026_pk" PRIMARY KEY("docente_id","centro","turno_2026")
);
--> statement-breakpoint
CREATE TABLE "docentes" (
	"id" text PRIMARY KEY NOT NULL,
	"nombre" text NOT NULL,
	"nip" text,
	"areas_2026" text[] NOT NULL,
	"titular_2026" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"centro" text NOT NULL,
	"upload_id" uuid,
	"estado" text NOT NULL,
	"progreso" smallint DEFAULT 0,
	"error" text,
	"rules_version" integer NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"started_at" timestamp,
	"finished_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "planta_2026" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"upload_id" uuid NOT NULL,
	"centro" text NOT NULL,
	"docente_id" text NOT NULL,
	"turno" text NOT NULL,
	"grado" smallint NOT NULL,
	"opcion" text,
	"especializacion" text,
	"seccion" text NOT NULL,
	"asignatura" text NOT NULL,
	"area" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reservas_docente" (
	"docente_id" text NOT NULL,
	"jornada" text NOT NULL,
	"dia" smallint NOT NULL,
	"bloque" smallint NOT NULL,
	"centro" text NOT NULL,
	"seccion_id" text NOT NULL,
	"asignatura" text NOT NULL,
	"user_id" uuid NOT NULL,
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "reservas_docente_docente_id_jornada_dia_bloque_pk" PRIMARY KEY("docente_id","jornada","dia","bloque")
);
--> statement-breakpoint
CREATE TABLE "rules" (
	"version" serial PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"autor_id" uuid,
	"created_at" timestamp DEFAULT now(),
	"activa" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"centro" text NOT NULL,
	"nombre_archivo" text,
	"blob_url" text NOT NULL,
	"original" text,
	"filas" integer,
	"errores" jsonb,
	"user_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"nombre_corto" text,
	"cargo" text,
	"movimiento" text,
	"supervisor" text,
	"modalidad" text,
	"role" text DEFAULT 'lectura' NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "vacantes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"centro" text NOT NULL,
	"jornada" text NOT NULL,
	"area" text NOT NULL,
	"horas" smallint NOT NULL,
	"tareas" jsonb NOT NULL,
	"origen" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "versiones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"centro" text NOT NULL,
	"numero" integer NOT NULL,
	"estado" text NOT NULL,
	"rules_version" integer NOT NULL,
	"datos" jsonb NOT NULL,
	"indicadores" jsonb NOT NULL,
	"autor_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "versiones_centro_numero_unique" UNIQUE("centro","numero")
);
--> statement-breakpoint
ALTER TABLE "centros" ADD CONSTRAINT "centros_tecnico_id_users_id_fk" FOREIGN KEY ("tecnico_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docente_centro" ADD CONSTRAINT "docente_centro_docente_id_docentes_id_fk" FOREIGN KEY ("docente_id") REFERENCES "public"."docentes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docente_centro" ADD CONSTRAINT "docente_centro_centro_centros_codigo_fk" FOREIGN KEY ("centro") REFERENCES "public"."centros"("codigo") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bitacora_centro_idx" ON "bitacora" USING btree ("centro","created_at");--> statement-breakpoint
CREATE INDEX "centros_distrito_idx" ON "centros" USING btree ("distrito");--> statement-breakpoint
CREATE INDEX "centros_tecnico_idx" ON "centros" USING btree ("tecnico_id");--> statement-breakpoint
CREATE INDEX "dc_centro_idx" ON "docente_centro" USING btree ("centro");--> statement-breakpoint
CREATE INDEX "planta_centro_idx" ON "planta_2026" USING btree ("centro");--> statement-breakpoint
CREATE INDEX "planta_docente_idx" ON "planta_2026" USING btree ("docente_id");--> statement-breakpoint
CREATE INDEX "reservas_centro_idx" ON "reservas_docente" USING btree ("centro");--> statement-breakpoint
CREATE INDEX "versiones_centro_idx" ON "versiones" USING btree ("centro","numero");