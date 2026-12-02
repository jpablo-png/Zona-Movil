# Arquitectura cloud: plan de migración

## Estado real
La aplicación funcional incluida en esta entrega sigue ejecutándose con Node/Express, SQLite y sesiones `express-session`. El esquema PostgreSQL actualizado de `supabase/schema.sql` es una base de partida alineada con las entidades actuales (incluye `password_hash`, restricciones, RLS y recálculo del total), no una migración ejecutada ni una conexión activa. No hay conexión activa a Supabase, JWT ni publicación en AWS Amplify.

## Arquitectura objetivo
- Frontend estático: `frontend/` servido en AWS Amplify Hosting.
- API: Node/Express desplegado como servicio persistente o adaptado a funciones serverless.
- Datos: PostgreSQL administrado por Supabase.
- Identidad: Supabase Auth (JWT) o Cognito; definir un único proveedor antes de integrar.
- Secretos: variables de entorno del proveedor, nunca dentro del repositorio.

## Orden seguro de migración
1. Crear proyecto Supabase de pruebas y aplicar `supabase/schema.sql`.
2. Implementar adaptador PostgreSQL y script ETL SQLite→PostgreSQL con validación de conteos, FKs, totales y SKU.
3. Ejecutar migración en staging con respaldo verificable; no conectar producción todavía.
4. Integrar Auth/JWT y autorización por rol en API; retirar sesiones solo después de probar ambos flujos.
5. Configurar URL de API, CORS restringido, HTTPS y secretos.
6. Publicar frontend y backend, probar compra completa y plan de rollback.

## Riesgos a resolver antes de producción
- MemoryStore y limitador en memoria no sirven para múltiples instancias.
- No existe pasarela de pago: el sistema registra pagos y su aprobación administrativa manual.
- El esquema activa RLS y no crea políticas para `anon`/`authenticated`; el backend deberá operar desde el servidor con una clave privada `service_role`, nunca desde el navegador. Si se habilita acceso directo desde clientes, diseñar y probar políticas RLS específicas antes de exponer tablas.
- El esquema SQL es inicial: revisar índices, funciones de total y políticas RLS con el modelo final.
