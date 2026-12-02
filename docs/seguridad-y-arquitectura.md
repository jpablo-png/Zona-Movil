# Seguridad y arquitectura: estado y pasos pendientes

## Medidas presentes en el código local
- Contraseñas de clientes almacenadas con bcrypt.
- Sesiones regeneradas al iniciar sesión.
- Cookies `httpOnly`; en producción también `secure`; `sameSite=strict`.
- Cabeceras HTTP básicas: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` y `Permissions-Policy`.
- Límite local de intentos para login de administrador, login de clientes y registro.
- Validación de datos de entrada y autorización de rutas administrativas.
- Las claves y credenciales se configuran mediante variables de entorno.

## Configuración local
1. Copiar `.env.example` a `.env`.
2. Definir `SESSION_SECRET` con un valor aleatorio largo.
3. Definir `ADMIN_USER`.
4. Generar un hash bcrypt para la contraseña administrativa y guardarlo en `ADMIN_PASSWORD_HASH`.
5. No subir `.env`, base de datos real ni datos personales al repositorio.

En producción, el servidor se niega a iniciar si faltan `SESSION_SECRET`, `ADMIN_USER` o `ADMIN_PASSWORD_HASH`; `SESSION_SECRET` debe tener al menos 32 caracteres.

## Límites que impiden considerar listo el despliegue
- `express-session` usa MemoryStore por defecto. No es apropiado para producción ni para varias instancias.
- El limitador de intentos vive en memoria y se reinicia al reiniciar el servidor; en producción distribuida debe reemplazarse por Redis o un limitador en el gateway.
- La aplicación sigue usando SQLite y no se ha conectado a Supabase.
- La autenticación sigue usando sesiones, no JWT ni Supabase Auth/Cognito.
- Frontend y backend siguen en el mismo servidor Express; no están separados para Amplify.
- No hay integración con pasarela de pagos; los pagos se registran y verifican manualmente.
- Antes de publicar se requiere HTTPS, secretos del proveedor, política de CORS ajustada al dominio real, almacenamiento de sesiones persistente, copias de seguridad y pruebas de despliegue.

## Ruta de migración propuesta (no implementada)
1. Crear proyecto Supabase y configurar PostgreSQL con tablas equivalentes al diagrama ER.
2. Migrar datos con un script que convierta importes COP a enteros y verifique conteos, relaciones y totales.
3. Sustituir autenticación local por Supabase Auth o Cognito; no migrar hashes de contraseña sin un plan seguro y compatible.
4. Configurar API backend (funciones o servicio Node) con autorización por rol y validación en servidor.
5. Publicar el frontend estático en Amplify y configurar variables/URLs por entorno.
6. Ejecutar pruebas de integración y una prueba de restauración de respaldo antes de cambiar el tráfico.

Esta documentación describe una ruta pendiente; no afirma que Supabase, JWT o Amplify ya estén desplegados.


## Notificaciones locales
La aplicación guarda notificaciones internas para el administrador sobre nuevos pedidos, aprobación de pagos y cambios de estado. Las rutas están protegidas por sesión administrativa. No existe envío externo de correo, SMS o WhatsApp.
