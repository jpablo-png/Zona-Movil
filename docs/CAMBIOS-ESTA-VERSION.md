# Cambios de esta revisión (scripts(1).zip)

## Cambios realizados

1. Se añadió el comando `npm run seed` en `package.json` para cargar los 8 productos de ejemplo en una base nueva. `seed.js` solo los inserta si la tabla `products` está vacía; no borra ni reemplaza el catálogo existente.
2. Se actualizó `LEEME-PRIMERO.md` con instrucciones para instalar dependencias, ejecutar pruebas y compilar el frontend.
3. Se retiraron del paquete distribuible `node_modules`, `.env`, `zona-movil.db` y los archivos WAL/SHM para evitar compartir credenciales, datos personales o dependencias nativas de otro sistema. No se eliminan de tu computador; el ZIP es una copia separada.
4. Se verificó `npm test` sin el `.env` privado y sin la base local: 13 pruebas aprobadas, 0 fallidas.

## Limitaciones pendientes

- El build de Vite no se pudo validar con las dependencias incluidas en el ZIP original, porque faltaba el binding nativo adecuado para este entorno. El paquete no incluye `node_modules`; ejecuta `npm ci` en tu computador y después `npm run build:frontend`.
- No se comprobó una conexión real con Supabase ni un despliegue en AWS Amplify.
- El backend conserva SQLite y sesiones para el funcionamiento local. La migración completa de persistencia y autenticación cloud debe probarse aparte.

## Acción urgente de seguridad

El ZIP de entrada incluía `.env` con credenciales privadas. Rota las credenciales expuestas: clave `service_role` de Supabase, contraseña de PostgreSQL y secreto de sesión. Revisa también los registros de acceso del proveedor. No copies esas credenciales a capturas, frontend ni repositorios públicos.
