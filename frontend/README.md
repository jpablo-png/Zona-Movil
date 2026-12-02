# Frontend estático de Zona-Movil

El frontend se publica separado del backend y consume sus rutas REST bajo `/api`.

## Desarrollo local

Desde la raíz del repositorio:

```bash
npm install
npm run build:frontend
```

El build se genera en `frontend/dist`. Para probarlo localmente:

```bash
npm run preview:frontend
```

Si el frontend se publica en un dominio distinto al backend, configura `VITE_API_URL` con la URL HTTPS pública de la API antes de ejecutar `npm run build:frontend`. Ejemplo de variable (no es una credencial):

```env
VITE_API_URL=https://api.tu-dominio.com
```

Si `VITE_API_URL` queda vacía, las llamadas `/api` usan el mismo origen. El valor se inserta en `frontend/dist/config.js` durante el build. No pongas contraseñas, tokens privados ni claves `service_role` en el frontend.

## Despliegue en AWS Amplify

Amplify usa `amplify.yml` y publica `frontend/dist`. El backend Express debe desplegarse por separado en un servicio compatible con Node.js y exponer HTTPS. La configuración de CORS, cookies y autenticación entre dominios debe revisarse antes de producción; el backend actual usa sesiones y SQLite local, por lo que esta separación prepara el frontend estático, pero no completa todavía la migración a PostgreSQL/JWT.
