-- 0019_consentimientos_evidencia.sql
-- Evidencia reforzada del consentimiento firmado (comité de ética de la PUCE):
--   · leido: el encuestado marcó «He leído el documento».
--   · texto_firmado: copia íntegra del texto que leyó (además de su huella).
--   · sello / sello_anterior / sello_n: sello de integridad encadenado. Cada firma se
--     sella con SHA-256 sobre todos sus datos + el sello de la firma anterior; cambiar
--     cualquier dato de cualquier firma rompe la cadena y la verificación lo muestra.
alter table consentimientos add column if not exists leido boolean;
alter table consentimientos add column if not exists texto_firmado text;
alter table consentimientos add column if not exists sello text;
alter table consentimientos add column if not exists sello_anterior text;
alter table consentimientos add column if not exists sello_n bigint;
create unique index if not exists idx_consentimientos_sello_n on consentimientos (sello_n) where sello_n is not null;
