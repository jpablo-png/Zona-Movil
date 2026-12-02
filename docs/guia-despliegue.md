# Guía de despliegue y verificación

Esta guía separa lo que se puede ejecutar localmente de lo que requiere cuentas externas.

## 1. Preparar el proyecto local

1. Instala Node.js 22 LTS.
2. Copia `.env.example` como `.env`.
3. Define `SESSION_SECRET` con una cadena aleatoria de al menos 32 caracteres.
4. Configura las credenciales administrativas usando el mecanismo documentado en el README; no subas `.env` al repositorio.
5. Ejecuta `npm ci`.
6. Ejecuta `npm test`.
7. Ejecuta `npm run build:frontend`.

No compartas archivos `.env`, bases de datos reales ni claves privadas.

## 2. Frontend estático / AWS Amplify

- Conecta el repositorio Git a AWS Amplify.
- Selecciona la rama que contiene este proyecto.
- Amplify detecta `amplify.yml`: instala dependencias, ejecuta `npm run build:frontend` y publica `frontend/dist`.
- Define `VITE_API_URL` como variable de entorno de compilación con la URL HTTPS pública de la API.
- Vuelve a desplegar después de cambiar variables de compilación.

El frontend está separado en `frontend/`. La API Express no se publica con este artefacto estático.

## 3. API Express

Despliega la API en un servicio que ejecute Node.js de forma persistente y que soporte almacenamiento persistente para SQLite, o migra primero a PostgreSQL.

Configura como mínimo:
- `NODE_ENV=production`
- `PORT` según el proveedor
- `SESSION_SECRET` secreto aleatorio de 32 caracteres o más
- `FRONTEND_ORIGIN` con el origen exacto del sitio Amplify, sin barra final
- `COOKIE_SAME_SITE=none` solo si frontend y API están en sitios distintos y ambos usan HTTPS
- `DATABASE_PATH` apuntando a almacenamiento persistente si se conserva SQLite

El backend debe estar publicado con HTTPS. El almacenamiento efímero no es válido para conservar la base SQLite.

## 4. Supabase / PostgreSQL

`supabase/schema.sql` es un esquema inicial de destino, no una migración automática. Antes de producción:

1. Crea un proyecto Supabase de pruebas.
2. Revisa y ejecuta el SQL en el entorno de pruebas.
3. Implementa y prueba un adaptador PostgreSQL para el backend.
4. Migra datos desde SQLite con respaldo y validación de conteos, claves foráneas, SKU, totales y pagos.
5. Define políticas RLS y prueba permisos con usuarios de cada rol.
6. Solo después cambia el entorno de producción.

No pongas `SUPABASE_SERVICE_ROLE_KEY` en el frontend ni en variables `VITE_*`.

## 5. Autenticación y pagos

La aplicación actual usa `express-session`; no debe presentarse como JWT/Supabase Auth. La sustitución requiere integrar un proveedor de identidad, validar tokens en cada ruta protegida y probar autorización por rol antes de retirar las sesiones.

Los pagos actuales se registran y aprueban manualmente desde administración. No existe una pasarela que cobre tarjetas o confirme transferencias automáticamente.

## 6. Lista final antes de publicar

- [ ] `npm ci` termina correctamente.
- [ ] `npm test` termina con 0 fallos.
- [ ] `npm run build:frontend` termina correctamente.
- [ ] Variables y secretos configurados en el proveedor, no en Git.
- [ ] API y frontend usan HTTPS.
- [ ] CORS y cookies probados desde el dominio real.
- [ ] Copia de seguridad y restauración verificadas.
- [ ] Migración PostgreSQL/JWT terminada si se anuncia arquitectura Supabase.
- [ ] Compra completa probada en staging.

## 7. Orden recomendado para cerrar la entrega

Para evitar retrabajo, sigue este orden:

1. **Congelar respaldo:** conserva una copia privada de `zona-movil.db` y del `.env` local. No los subas al repositorio.
2. **Validar el paquete:** `npm ci`, `npm test` y `npm run build:frontend`.
3. **Conectar backend a Supabase:** reemplaza las consultas SQLite por operaciones PostgreSQL y usa funciones SQL/RPC para operaciones que deban ser atómicas (crear pedido + descontar inventario; cancelar pedido + devolver inventario).
4. **Autenticación:** integra Supabase Auth/JWT y verifica el rol en cada ruta protegida. No retires las sesiones antiguas hasta que los nuevos flujos pasen pruebas.
5. **Pruebas de integración:** prueba registro, login, catálogo, pedido, falta de stock, cancelación, pago y panel de administración con datos de prueba.
6. **Desplegar API:** publica Express en un servicio Node.js con almacenamiento/configuración persistente, HTTPS y secretos privados.
7. **Desplegar frontend:** publica `frontend/dist` en Amplify con `VITE_API_URL` apuntando a la API real.
8. **Prueba final:** realiza una compra de prueba completa y verifica que inventario, total, pedido y pago queden consistentes en Supabase.

No repitas la migración inicial sobre tablas que ya contienen los 33 registros, salvo que hayas vaciado/restaurado el destino y tengas un respaldo. La migración de datos no es un mecanismo de sincronización continua.
