# Zona-Movil — paquete revisado

Este ZIP contiene el código y la documentación del proyecto. Por seguridad y para evitar conflictos entre sistemas, no incluye `node_modules`, `.env`, la base local `zona-movil.db` ni sus archivos auxiliares. Conserva los de tu proyecto original.

## Antes de copiar

1. Cierra el servidor de Zona-Movil.
2. Haz una copia completa de tu carpeta actual, incluida la base de datos y el archivo `.env` en un lugar privado.
3. Descomprime este ZIP en una carpeta nueva y pruébalo antes de reemplazar archivos.
4. Al pasar los cambios al proyecto original, copia los archivos de código y documentación; conserva tu `.env` y `zona-movil.db`.

## Instalar, probar y ejecutar

Necesitas Node.js LTS compatible con las dependencias del proyecto. Abre una terminal dentro de la carpeta del proyecto y ejecuta:

```bash
npm ci
npm test
npm run build:frontend
npm start
```

Después abre `http://localhost:3000`.

Si estás probando en una carpeta nueva y no tienes productos, ejecuta `npm run seed` antes de `npm start` para cargar los 8 productos de ejemplo. El comando solo agrega esos productos si la tabla está vacía; no reemplaza los productos existentes.

## Qué se verificó

- `npm test`: 13 pruebas aprobadas, 0 fallidas.
- Las pruebas usan SQLite local y no requieren que Supabase esté conectado.
- `server.js` evita consultar el catálogo remoto cuando `NODE_ENV=test`.
- Se añadió `npm run seed` para inicializar un catálogo de prueba en una base nueva.
- El build del frontend no pudo verificarse con la carpeta `node_modules` incluida en el ZIP original, porque contenía componentes nativos de otra plataforma. Este ZIP omite esa carpeta: ejecuta `npm ci` para instalar dependencias para tu sistema y luego `npm run build:frontend`.
- La integración real con Supabase, la autenticación cloud/JWT y el despliegue deben probarse con las credenciales y el proyecto propios antes de considerarlos terminados.

## Seguridad importante

El ZIP que enviaste contenía un archivo `.env` con credenciales privadas. Por eso no lo incluyo en este paquete. **Cambia o rota las credenciales que estaban en ese archivo**, especialmente la clave secreta de Supabase, la contraseña de la base de datos PostgreSQL y el secreto de sesión. No vuelvas a compartir el `.env`. Usa `.env.example` como plantilla y guarda los valores reales solo en tu computador o en la configuración privada del servidor.

`SUPABASE_SERVICE_ROLE_KEY` debe permanecer exclusivamente del lado del servidor; nunca la pongas en el frontend ni la publiques en un repositorio.

## Qué revisar para la evaluación

Consulta `docs/REVISION-REQUISITOS.md` y `docs/estado-implementacion.md`. La aplicación tiene avances importantes, pero el informe del profesor todavía exige validar el uso real de Supabase/PostgreSQL, reemplazar sesiones por autenticación cloud/JWT y verificar el despliegue. No se debe afirmar que esos puntos están completos hasta probarlos.
