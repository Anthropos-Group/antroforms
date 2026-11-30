-- 0017_enlaces.sql
-- Enlace para que el encuestado llene la encuesta por su cuenta (cuando no tiene
-- tiempo en la llamada). Solo lo usan los clientes con `enlaceAutoadministrado` en
-- su configuración; en los demás la tabla queda vacía.
--
-- Un enlace por empresa a la vez: lo crea un encuestador, el encuestado avanza
-- (el borrador se guarda aquí) y al enviarla se registra como una encuesta más a
-- nombre de ese encuestador. El token no se guarda en claro: `token_hash` (SHA-256)
-- sirve para encontrarlo y `token_cifrado` (AES-256-GCM) para volver a mostrar el
-- mismo enlace al encuestador.
create table if not exists enlaces (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  token_cifrado text not null,
  cliente_twenty_id uuid not null references clientes_cache(id_twenty) on delete cascade,
  encuestador_id uuid not null references encuestadores(id),
  cuestionario_id uuid not null references cuestionarios(id),
  borrador jsonb not null default '{}'::jsonb,
  avance int not null default 0,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  vence_en timestamptz not null,
  abierto_en timestamptz,
  enviado_en timestamptz,
  encuesta_id uuid references encuestas(id) on delete set null,
  revocado_en timestamptz
);

create index if not exists idx_enlaces_cliente on enlaces (cliente_twenty_id, creado_en desc);
