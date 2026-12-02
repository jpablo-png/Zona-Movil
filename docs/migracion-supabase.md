# Migración segura de SQLite a Supabase

## Estado real de esta entrega

El esquema PostgreSQL está en `supabase/schema.sql`. El script `scripts/migrate-sqlite-to-supabase.js` copia los datos de la base SQLite local a las siete tablas de Supabase mediante la API REST. **Esto migra datos; no convierte por sí solo el servidor Express para que lea/escriba en PostgreSQL.** La aplicación web continúa funcionando con SQLite hasta completar y probar esa adaptación del backend.

## Antes de migrar

1. Detén el servidor (`Ctrl + C`).
2. Haz una copia manual de `zona-movil.db` en otra carpeta segura. No la compartas ni la subas a Git.
3. Confirma en Supabase > Table Editor que existen las siete tablas: `customers`, `products`, `inventory`, `orders`, `order_items`, `payments`, `notifications`.
4. En el proyecto local, instala dependencias con `npm install`.
5. Copia `.env.example` como `.env` y completa `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` desde la configuración API del proyecto Supabase. No pegues la clave en el navegador, en `frontend/`, en `VITE_*`, ni en chats. No compartas tu `.env`.
6. Confirma que `DATABASE_PATH` apunta a la base SQLite correcta, o deja el valor predeterminado `./zona-movil.db`.

## Simular primero

Ejecuta:

```bash
npm run migrate:supabase
```

El modo predeterminado solo lee SQLite y muestra cuántos registros enviaría. No escribe datos.

## Aplicar la migración

Solo cuando los conteos sean los esperados y el respaldo esté hecho:

```bash
npm run migrate:supabase:apply
```

El script conserva los IDs y copia en orden respetando las relaciones. Usa upsert por clave primaria, por lo que puede reintentarse sin duplicar esos IDs. No borra ni modifica SQLite. Si Supabase ya tiene datos, revisa posibles conflictos antes de ejecutar: un upsert con el mismo ID actualizará esa fila.

Al finalizar, compara los conteos reportados con Table Editor. Un conteo remoto mayor puede significar que ya existían registros en Supabase; investiga antes de continuar.

## Sincronizar secuencias de IDs

Como la migración conserva IDs explícitos, después de confirmar los datos ejecuta una vez en Supabase SQL Editor:

```sql
SELECT setval(pg_get_serial_sequence('customers','id'), COALESCE((SELECT MAX(id) FROM customers), 1), (SELECT COUNT(*) > 0 FROM customers));
SELECT setval(pg_get_serial_sequence('products','id'), COALESCE((SELECT MAX(id) FROM products), 1), (SELECT COUNT(*) > 0 FROM products));
SELECT setval(pg_get_serial_sequence('orders','id'), COALESCE((SELECT MAX(id) FROM orders), 1), (SELECT COUNT(*) > 0 FROM orders));
SELECT setval(pg_get_serial_sequence('order_items','id'), COALESCE((SELECT MAX(id) FROM order_items), 1), (SELECT COUNT(*) > 0 FROM order_items));
SELECT setval(pg_get_serial_sequence('payments','id'), COALESCE((SELECT MAX(id) FROM payments), 1), (SELECT COUNT(*) > 0 FROM payments));
SELECT setval(pg_get_serial_sequence('notifications','id'), COALESCE((SELECT MAX(id) FROM notifications), 1), (SELECT COUNT(*) > 0 FROM notifications));
```

`inventory.product_id` no tiene secuencia propia porque es clave foránea de `products`.

## Después de migrar

- Conserva el respaldo SQLite hasta validar cada tabla y cada flujo.
- No cambies todavía la URL de la API ni borres SQLite. El backend incluido sigue usando SQLite y `express-session`.
- Para producción falta implementar y probar un adaptador PostgreSQL en Express, autenticación JWT, almacenamiento de sesión adecuado, HTTPS, CORS y despliegue de la API. La clave `service_role` debe permanecer únicamente en variables privadas del servidor.
- Los pagos del proyecto siguen siendo registros verificados manualmente; no hay pasarela bancaria integrada.

## Qué hacer si falla

No repitas a ciegas. Guarda el mensaje completo, identifica la tabla que falló y revisa su restricción/registro. SQLite no se modifica con este script. Si el fallo ocurre después de copiar algunas tablas, el upsert permite reintentar después de corregir la causa, siempre revisando conflictos de IDs.
