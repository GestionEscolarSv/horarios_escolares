-- Inicio de sesión con usuario y contraseña
ALTER TABLE "users" ADD COLUMN "password_hash" text;
