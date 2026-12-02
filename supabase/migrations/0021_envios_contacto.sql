-- 0021_envios_contacto.sql
-- El envío confirmó un contacto nuevo y se guardó en la ficha de la empresa (app y CRM).
alter table envios add column if not exists contacto_actualizado boolean not null default false;
