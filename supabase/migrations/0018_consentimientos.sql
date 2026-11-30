-- 0018_consentimientos.sql
-- Consentimiento informado firmado digitalmente (requisito del comité de ética de la
-- PUCE): el encuestado abre un enlace, escribe su nombre y cédula y elige «Autorizo» o
-- «No autorizo». Se guarda la evidencia: fecha, IP, navegador, ubicación (si la
-- permite) y la huella del texto exacto que leyó. Solo lo usan los clientes con
-- `consentimientoFirmado`; en los demás la tabla queda vacía.
--
-- La cédula se guarda cifrada (AES-256-GCM, `cedula_cifrada`) y con sus 4 últimos
-- dígitos aparte para mostrarla enmascarada.
create table if not exists consentimientos (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  token_cifrado text not null,
  cliente_twenty_id uuid not null references clientes_cache(id_twenty) on delete cascade,
  encuestador_id uuid references encuestadores(id),
  enlace_id uuid references enlaces(id) on delete set null,
  origen text not null default 'enlace_consentimiento',
  creado_en timestamptz not null default now(),
  vence_en timestamptz not null,
  revocado_en timestamptz,
  abierto_en timestamptz,
  firmado_en timestamptz,
  decision text check (decision in ('AUTORIZA', 'NO_AUTORIZA')),
  nombre text,
  cedula_cifrada text,
  cedula_final text,
  tipo_documento text,
  ip text,
  user_agent text,
  ubicacion jsonb,
  red jsonb,
  texto_version text,
  texto_huella text
);

create index if not exists idx_consentimientos_cliente on consentimientos (cliente_twenty_id, creado_en desc);
