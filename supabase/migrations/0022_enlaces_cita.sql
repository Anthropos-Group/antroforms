-- 0022_enlaces_cita.sql
-- Botón «Agendar cita» del correo de la campaña (/cita/<token>): el encuestado pide
-- que lo llamen para hacer la encuesta. Se guarda cuándo lo pidió (para medirlo) y la
-- empresa pasa al estado de cita solicitada (ver lib/enlaces.js → solicitarCitaPublico).
alter table enlaces add column if not exists cita_solicitada_en timestamptz;
