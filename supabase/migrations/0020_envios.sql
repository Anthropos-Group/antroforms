-- 0020_envios.sql
-- Envíos de enlaces (encuesta o consentimiento) desde los canales oficiales de la
-- empresa (WhatsApp por API y correo), a través de un webhook de n8n. Sirve de
-- registro para protección de datos: quién envió qué, a quién y si salió.
create table if not exists envios (
  id uuid primary key default gen_random_uuid(),
  cliente_twenty_id uuid not null references clientes_cache(id_twenty) on delete cascade,
  encuestador_id uuid references encuestadores(id) on delete set null,
  tipo text not null check (tipo in ('encuesta', 'consentimiento')),
  canal text not null check (canal in ('whatsapp', 'correo')),
  destino_cifrado text not null,
  destino_visible text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'error')),
  error text,
  respuesta jsonb,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists idx_envios_cliente on envios (cliente_twenty_id, creado_en desc);
