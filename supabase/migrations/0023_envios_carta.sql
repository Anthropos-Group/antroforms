-- 0023_envios_carta.sql
-- Envío de la carta de presentación (p. ej. la del Decanato FEGE-PUCE) por correo desde
-- el menú «Enviar» del encuestador: sola («carta») o junto con el enlace de la encuesta
-- («encuesta_carta»). Ver lib/envios.js.
alter table envios drop constraint if exists envios_tipo_check;
alter table envios add constraint envios_tipo_check
  check (tipo in ('encuesta', 'consentimiento', 'carta', 'encuesta_carta'));
