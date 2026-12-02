# Estado de implementación frente al informe de evaluación

Actualizado: 30 de noviembre de 2026.

## Implementado en la aplicación local (SQLite)

- Registro de clientes y checkout como invitado.
- Catálogo, carrito y creación de pedidos.
- Tablas de clientes, productos, inventario, pedidos, líneas, pagos y notificaciones.
- `product_id` como relación de línea de pedido y snapshots de nombre/precio.
- Importes monetarios como enteros; restricciones SQL, SKU único y totales sincronizados.
- Validación de stock y devolución de existencias al cancelar pedidos.
- Transiciones de estado y notificaciones internas.
- Pruebas automatizadas para migración, pedidos, inventario, permisos, SKU y validadores.
- Frontend estático separado en `frontend/`, build Vite y configuración de publicación Amplify.
- CI configurado para ejecutar pruebas y build del frontend.

## Migración de datos a Supabase: ejecutada

El 30 de noviembre de 2026 se aplicó `npm run migrate:supabase:apply` después de corregir los permisos de `service_role`. El script reportó:

| Tabla | Registros migrados |
|---|---:|
| customers | 4 |
| products | 8 |
| inventory | 8 |
| orders | 4 |
| order_items | 9 |
| payments | 0 |
| notifications | 0 |
| **Total** | **33** |

Se informó que los conteos de Supabase coincidían con los de SQLite y que SQLite no fue modificado. También se ejecutó el SQL de sincronización de secuencias documentado en `docs/migracion-supabase.md`.

**Importante:** migrar los datos no cambia automáticamente el motor que usa la aplicación. El backend Express sigue leyendo y escribiendo SQLite.

## Preparado, pero requiere configuración externa

- Esquema PostgreSQL inicial en `supabase/schema.sql`, con relaciones, restricciones, RLS y trigger de total.
- Publicación del frontend estático en AWS Amplify.
- Despliegue del backend en un proveedor Node.js con HTTPS.
- Variables `VITE_API_URL`, `FRONTEND_ORIGIN` y configuración de cookies.

## Integración backend Supabase (30 de noviembre de 2026)

- `GET /api/products` consulta Supabase cuando `SUPABASE_PRODUCTS=true`.
- `POST /api/orders` usa `zm_create_order` cuando `SUPABASE_ORDERS=true`; creación de pedido y descuento de stock son atómicos en PostgreSQL.
- `PATCH /api/orders/:id/status` usa `zm_change_order_status` cuando `SUPABASE_ORDERS=true`; la cancelación devuelve existencias en PostgreSQL.
- Con `SUPABASE_ORDERS` apagado, las rutas de pedidos conservan SQLite para pruebas locales.
- `npm test`: 13 pruebas aprobadas después de estos cambios. La integración remota de RPC aún requiere prueba manual en el proyecto Supabase.

## Pendiente para considerar completa la arquitectura cloud

1. Implementar el acceso a PostgreSQL/Supabase en el backend y migrar las rutas que hoy dependen de consultas síncronas SQLite.
2. Hacer transaccional la creación/cancelación de pedidos y los movimientos de inventario para evitar sobreventas.
3. Reemplazar `express-session` por JWT/Supabase Auth, incluyendo autorización administrativa y de clientes.
4. Ejecutar pruebas de integración contra Supabase: registro, login, catálogo, compra, stock, cancelación, pagos y permisos.
5. Desplegar la API Express en un proveedor compatible y configurar HTTPS, CORS y secretos.
6. Publicar el frontend en Amplify y probarlo contra la URL real de la API.
7. Integrar una pasarela de pago real solo si la evaluación exige cobro en línea; actualmente el registro de pagos es manual.

## Entrega

- Arquitectura: `docs/arquitectura-cloud.md`.
- Modelo entidad-relación: `docs/diagrama-er.mmd`.
- Normalización: `docs/normalizacion-3fn.md`.
- Seguridad: `docs/seguridad-y-arquitectura.md`.
- Migración: `docs/migracion-supabase.md`.
- Despliegue y checklist: `docs/guia-despliegue.md`.

No se debe presentar JWT, conexión activa del backend a Supabase ni despliegue real como implementados hasta completar y probar esos pasos.


## Actualización: autenticación de clientes

- Registro nuevo de clientes mediante Supabase Auth desde el backend.
- Inicio de sesión de clientes verificado con Supabase Auth.
- Las cuentas antiguas con hash bcrypt se convierten a Supabase Auth al iniciar sesión correctamente.
- Se mantiene el ID local de cliente en la sesión para no romper el flujo SQLite existente.
- El administrador mantiene su autenticación separada.
- La compra como invitado continúa disponible.
- Variables requeridas: `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` (solo servidor para la clave privada).
