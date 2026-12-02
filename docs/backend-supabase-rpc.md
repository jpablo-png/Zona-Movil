# Operaciones transaccionales de pedidos en Supabase

El backend Express puede usar las funciones RPC de `supabase/rpc.sql` para crear pedidos y cambiar sus estados en PostgreSQL.

## Requisitos

1. Haber ejecutado `supabase/schema.sql` y `supabase/rpc.sql` en el SQL Editor del proyecto Supabase.
2. Tener `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` configuradas solo en el `.env` del servidor.
3. Probar la conexión con `npm run test:supabase`.

## Activar

Agrega al `.env` del servidor:

```env
SUPABASE_ORDERS=true
```

Con esta variable activa:

- `POST /api/orders` llama `zm_create_order`. La función consolida líneas repetidas, comprueba y bloquea inventario, registra cliente, pedido, detalles y notificación, y descuenta existencias en una sola transacción.
- `PATCH /api/orders/:id/status` llama `zm_change_order_status`. La función valida las transiciones y devuelve inventario al cancelar.

Con `SUPABASE_ORDERS` ausente o en `false`, ambas rutas conservan el comportamiento SQLite para pruebas locales.

## Importante: operaciones aún locales

Esta integración no migra automáticamente pagos, autenticación, listado administrativo de pedidos, notificaciones ni actualización manual de inventario. Esas rutas todavía usan SQLite y deben migrarse antes de considerar completa la arquitectura cloud. No exponer jamás la service role key al navegador.
