# Revisión de Zona-Movil frente al informe de evaluación

Fecha de revisión: 2 de diciembre de 2026.

## Resultado comprobado en el paquete recibido

- Se corrigió el catálogo de `server.js`: cuando `NODE_ENV=test`, usa SQLite y no intenta conectarse a Supabase aunque `SUPABASE_PRODUCTS=true` esté en el `.env`.
- `npm test`: **13 pruebas aprobadas, 0 fallidas** después de la corrección.
- Las pruebas cubren migración de esquema, catálogo, registro e inicio de sesión local, restricciones SQL, control de inventario, creación/cancelación de pedidos, permisos administrativos, SKU y validadores.
- No se pudo confirmar la compilación del frontend en el entorno de revisión porque el ZIP traía `node_modules` con ejecutables nativos de otra plataforma. Por eso el paquete actualizado excluye `node_modules`; debe instalarse de nuevo con `npm ci`.
- No se probaron credenciales reales ni una conexión remota a Supabase; no se debe interpretar el esquema o los scripts de migración como un despliegue cloud completado.

## Lista de verificación del informe

| Requisito del informe | Estado basado en el código revisado | Siguiente paso |
|---|---|---|
| Definir propuesta de valor, público y alcance | Documentado en `README.md` | Validar la propuesta con el profesor y no afirmar ventajas no comprobadas |
| Tablas `customers`, `products`, `inventory`, `orders`, `order_items`, `payments` | Implementadas en SQLite y descritas en esquema Supabase | Verificar esquema PostgreSQL al ejecutar `supabase/schema.sql` |
| `product_id` en las líneas de pedido y nombre/precio histórico | Implementado en el modelo local | Conservar ambos datos históricos al migrar |
| Importes sin `REAL` en el modelo nuevo | Se usan enteros en pesos COP en el modelo local | Documentar que son pesos enteros, no centavos, y comprobar conversiones históricas |
| Restricciones, claves foráneas y SKU único | Implementadas y parcialmente cubiertas por pruebas | Revisar las reglas PostgreSQL y ejecutar pruebas de integración remota |
| Total del pedido derivado de sus líneas | Sincronizado por la lógica local; existe trigger PostgreSQL | Probar insert/update/delete de líneas en Supabase |
| Carrito y compra | Incluidos en el frontend; API local crea pedidos | Probar manualmente el recorrido completo desde navegador |
| Validar stock y devolverlo al cancelar | Implementado en SQLite; hay RPC de Supabase | Ejecutar pruebas de concurrencia y de cancelación en Supabase |
| Registro e inicio de sesión de clientes | Rutas locales; existe integración con Supabase Auth condicionada a variables | Probar con un proyecto Supabase real y verificar manejo de sesión |
| JWT / sustituir `express-session` | **Pendiente**: el servidor todavía importa y usa `express-session` | Diseñar migración de autenticación antes de producción |
| Pagos | Registro y aprobación manuales | No equivale a una pasarela de pagos; integrar solo si lo exige la evaluación |
| Separar frontend y backend | Hay `frontend/`, Vite y configuración de Amplify | Reinstalar dependencias y comprobar build/publicación |
| API desplegada con HTTPS | No confirmado | Desplegar en proveedor Node compatible y configurar secretos/CORS |
| Variables de entorno y secretos | `.env.example` documenta las variables | Crear `.env` privado; nunca subirlo ni compartir claves |
| Pruebas automatizadas | **13/13 aprobadas** en revisión | Añadir pruebas de integración remota para Supabase y despliegue |
| README y diagrama ER | Documentados en `README.md` y `docs/diagrama-er.mmd` | Mantenerlos sincronizados con cualquier cambio futuro |

## Orden recomendado para terminar

1. Respaldar la carpeta original y la base `zona-movil.db`.
2. Instalar dependencias limpias y repetir `npm ci`, `npm test` y `npm run build:frontend`.
3. Probar el catálogo, carrito, registro, compra, inventario y administración desde el navegador.
4. Configurar Supabase con claves propias en `.env`, aplicar el esquema y las funciones SQL siguiendo `docs/migracion-supabase.md` y `docs/backend-supabase-rpc.md`.
5. Probar integración remota antes de activar `SUPABASE_PRODUCTS` o `SUPABASE_ORDERS`.
6. Completar JWT/autorización, despliegue de API y frontend, y pruebas en producción de prueba.

**Importante:** este documento distingue funciones que aparecen en el código de funciones verificadas en un servicio remoto. No declarar terminado un despliegue, JWT o una pasarela de pago hasta probarlo.
