# Zona-Movil

## Descripción del proyecto
Zona-Movil es una tienda web para la comercialización de dispositivos electrónicos y accesorios. El proyecto parte de un catálogo digital, carrito de compras y registro de pedidos.

## Propuesta de valor (definición inicial para el MVP)
Ofrecer en un solo sitio un catálogo organizado de dispositivos electrónicos y accesorios, con información de producto, selección mediante carrito y solicitud de compra con datos de entrega. La propuesta se debe validar con clientes reales antes de afirmar ventajas comerciales no comprobadas.

## Público objetivo y enfoque geográfico
- Público objetivo inicial: personas en Colombia interesadas en consultar y comprar dispositivos electrónicos y accesorios.
- Enfoque geográfico inicial: Colombia, con posibilidad de ampliación a Latinoamérica cuando existan logística, medios de pago y operación que lo soporten.

## Alcance funcional del MVP
1. Consultar el catálogo de productos.
2. Agregar y quitar productos del carrito.
3. Registrar una solicitud de pedido con datos de contacto y entrega.
4. Permitir al administrador gestionar productos y consultar pedidos.
5. Preparar el sistema para clientes registrados, inventario, pagos y seguimiento de estados.

## Modelo de ingresos (propuesta por validar)
Venta directa de dispositivos y accesorios. Los ingresos dependerán del margen entre el costo de adquisición y el precio de venta. No se asumen proveedores, márgenes ni acuerdos comerciales que no estén documentados.

## Arquitectura actual (según el código recibido)
- Frontend: HTML, CSS y JavaScript en `index.html`.
- Backend: Node.js y Express en `server.js`.
- Persistencia local: SQLite mediante `better-sqlite3` en `database.js`.
- Sesión administrativa: `express-session`.
- Variables de entorno: archivo `.env` (no publicar ni subir al repositorio).

## Instalación local
Antes de actualizar una base existente, detén el servidor y haz una copia de `zona-movil.db` en otra carpeta. No reemplaces tu base de datos con una incluida en un ZIP. La migración se aplica al iniciar el servidor y conserva los registros existentes.

1. Instalar Node.js LTS.
2. Abrir una terminal en la carpeta del proyecto.
3. Ejecutar `npm install`.
4. Ejecutar `npm start`.
5. Abrir `http://localhost:3000`.

## Estado frente al informe de evaluación
Este README amplía la definición del negocio y documenta la arquitectura local existente. No significa que estén terminadas las demás recomendaciones del informe.

Pendiente:
- Mantener documentadas las claves foráneas y las reglas de conservación histórica de los detalles del pedido.
- Gestionar los estados del pedido y validar stock antes de confirmar.
- Migrar de SQLite a PostgreSQL en Supabase.
- Sustituir sesiones en memoria por JWT mediante Supabase Auth o Cognito.
- Separar frontend estático y API para despliegue en Amplify y servicio backend.
- Ampliar la validación de entradas, los roles/permisos y las pruebas automatizadas.
- Documentar diagrama entidad-relación, variables de entorno y despliegue.

## Seguridad
- No compartas `.env`, contraseñas, hashes ni claves.
- No publiques la base de datos local ni copias que contengan datos personales.
- Configura secretos diferentes para desarrollo y producción.


## Ajustes técnicos de esta versión
- Se agregan las tablas `customers`, `inventory` y `payments` sin borrar las tablas ni registros anteriores.
- Los pedidos nuevos quedan relacionados con el cliente y los productos mediante claves foráneas; se conserva el nombre y precio histórico de cada línea.
- El precio que se guarda se maneja como entero en pesos colombianos (COP), evitando cálculos con decimales binarios para precios nuevos.
- El servidor calcula el total con los precios de la base de datos, valida existencias y descuenta stock dentro de una transacción.
- Se agrega `PUT /api/inventory/:productId` (solo administrador) para definir existencias y `PATCH /api/orders/:id/status` para cambiar el estado.
- Se agregan `POST /api/orders/:id/payments` y `GET /api/orders/:id/payments` para registrar y consultar pagos manualmente verificados por el administrador.
- Se agrega `PATCH /api/payments/:id/status` para aprobar o rechazar un pago pendiente. Al aprobarlo, el pedido pasa a `Pagado` dentro de una transacción.
- El stock inicial de productos existentes queda en **0**, porque el proyecto no trae un conteo real de inventario. El administrador debe cargar cantidades reales antes de aceptar pedidos.

### Probar inventario
Después de iniciar sesión como administrador, enviar `PUT /api/inventory/ID_DEL_PRODUCTO` con JSON `{"stock": 10}`. Los pedidos se rechazan si no hay stock suficiente.

### Importante: alcance pendiente
Esta versión sigue usando SQLite y sesiones locales. Los pagos se registran y verifican manualmente desde el flujo administrativo; no existe integración con una pasarela bancaria ni procesamiento automático de tarjetas o transferencias. No se ha desplegado en Supabase ni se ha implementado JWT/OAuth. Antes de publicar el sitio se debe configurar HTTPS, un secreto de sesión fuerte, almacenamiento de sesiones persistente, validaciones adicionales y pruebas.


### Pruebas automatizadas
Ejecuta `npm test` para revisar sintaxis y correr una prueba de integración sobre una base SQLite temporal. La prueba verifica catálogo público, protección de rutas administrativas y de pagos, restricciones de base de datos, validación de existencias, creación de pedidos, importes enteros, registro y consulta de pagos, aprobación de pagos, transición a estado pagado y devolución de stock al cancelar. No utiliza ni modifica la base de datos real del proyecto.

### Migración de base de datos (esta versión)
- Los importes de `products.price`, `orders.total_amount` y `order_items.unit_price` se guardan como enteros en COP.
- La migración convierte los valores históricos `REAL` redondeando al peso entero más cercano.
- Se retiran de `orders` los campos repetidos del cliente y el total heredado; `orders` conserva `customer_id`.
- Se retira `order_items.price`; cada línea conserva `product_name` y `unit_price` como fotografía histórica de la compra.
- Se mantienen los identificadores de pedidos, productos, líneas, clientes, inventario y pagos.
- La migración reconstruye tablas y comprueba las claves foráneas. Haz una copia de seguridad antes de la primera ejecución sobre tu base real.


### Flujo administrativo de pagos
1. El administrador registra un pago para un pedido pendiente con `POST /api/orders/:id/payments`. El valor debe coincidir exactamente con el total del pedido.
2. El pago queda `Pendiente` por defecto; el registro no demuestra por sí solo que el dinero haya sido recibido.
3. Después de verificar el ingreso por fuera de la aplicación, el administrador usa `PATCH /api/payments/:id/status` con `Aprobado` o `Rechazado`.
4. Al aprobarse, el pago cambia a `Aprobado` y el pedido pasa a `Pagado`. Un pago ya procesado no puede aprobarse de nuevo.
5. `GET /api/orders/:id/payments` permite consultar los pagos del pedido. Todas estas rutas requieren sesión administrativa.

Este flujo es un control manual. No captura datos de tarjetas, no consulta bancos y no confirma automáticamente transferencias.


## Registro e inicio de sesión de clientes
- El formulario de cuenta utiliza `POST /api/auth/register` y `POST /api/auth/login`.
- El registro solicita nombre, correo, teléfono, dirección y contraseña. La contraseña se almacena como hash bcrypt; nunca se guarda en texto plano.
- `GET /api/auth/session` informa si existe una sesión de cliente y `POST /api/auth/logout` la cierra.
- El checkout como invitado continúa disponible. El registro de cliente todavía no vincula automáticamente todos los pedidos a una cuenta.
- Se agregaron `email` y `password_hash` a `customers` mediante migración aditiva; los clientes históricos no se borran.

## Diagrama entidad-relación
El archivo `docs/diagrama-er.mmd` contiene el diagrama Mermaid de las entidades principales. Puede visualizarse en un visor compatible con Mermaid o desde la vista previa de Markdown de VS Code si Mermaid está habilitado.

## Preparación local
1. No es necesario incluir `node_modules` en el ZIP: esa carpeta se genera en cada computador.
2. Copia `.env.example` como `.env` y configura credenciales locales seguras.
3. Ejecuta `npm install` y luego `npm test`.
4. Ejecuta `npm start` para iniciar la aplicación.

## Limitaciones que deben declararse en la entrega
Esta entrega mejora el MVP local, pero no equivale a una plataforma lista para producción ni completa todas las fases de arquitectura del informe. Sigue usando SQLite y `express-session`; las sesiones utilizan el almacén en memoria predeterminado, por lo que no es adecuado para despliegue con varias instancias. No se ha conectado Supabase/PostgreSQL, Amplify, Cognito, JWT, una pasarela de pago real ni notificaciones externas.


## Modelo relacional y consistencia de importes (actualización)
- `customers` concentra los datos de cuenta y contacto; `orders.customer_id` relaciona cada pedido con su cliente.
- `products` conserva el catálogo; `inventory.product_id` identifica el inventario de cada producto.
- `order_items` relaciona pedidos y productos. `product_name` y `unit_price` son snapshots intencionales: preservan el nombre y el precio que tenía el artículo al momento de comprarlo, aunque el catálogo cambie después.
- `payments` registra uno o más intentos de pago asociados a un pedido.
- `orders.total_amount` se trata como una caché derivada de los detalles, no como un dato que deba editarse manualmente. Triggers SQLite la recalculan al insertar, actualizar o eliminar líneas de pedido.
- Se agregan validaciones de método de pago también a nivel de SQLite y una prueba automatizada para comprobar el recálculo del total.

### Compatibilidad y alcance
La migración elimina las columnas monetarias `REAL` y los datos repetidos del cliente en `orders`. El servidor usa `total_amount` y `unit_price` enteros en COP. Los snapshots de nombre y precio en `order_items` se conservan intencionalmente como historial de la compra.


## Migración normalizada de esquema
La migración de esta versión reconstruye las tablas heredadas para retirar `orders.customer_name`, `orders.phone`, `orders.address`, `orders.total` y `order_items.price`. También convierte `products.price` a `INTEGER`. Antes de actualizar, detén el servidor y copia `zona-movil.db` en una ubicación segura. La primera ejecución del servidor sobre una base antigua aplica la migración; si la comprobación de claves foráneas detecta inconsistencias, el inicio se detiene para evitar continuar con una base incoherente.

La respuesta de `GET /api/orders` conserva alias de presentación (`customer_name`, `phone`, `address`, `total`) para que el panel administrativo siga mostrando los datos, aunque esos campos ya no estén almacenados repetidos en la tabla `orders`.

### Pruebas de migración
`npm test` también ejecuta `tests/migration.test.js`, que crea una base heredada temporal y comprueba que la migración conserve pedidos, pagos, inventario y snapshots mientras retira las columnas antiguas. No utiliza la base de datos real.


## Seguridad añadida en esta entrega
- Se desactiva la cabecera `X-Powered-By` y se agregan cabeceras HTTP básicas de seguridad.
- Las rutas de acceso de administrador y clientes limitan intentos repetidos por dirección IP.
- Las cookies de sesión usan `httpOnly`, `sameSite` y `secure` cuando `NODE_ENV=production`.
- En producción se exige `SESSION_SECRET` de al menos 32 caracteres y las credenciales administrativas por variables de entorno.
- Se incluye `.env.example` como plantilla; nunca copies secretos reales a ese archivo.

**Límite importante:** el limitador de intentos es local al proceso y `express-session` usa MemoryStore por defecto. Esta configuración mejora la versión local, pero no es suficiente para desplegar varias instancias en producción. Antes del despliegue real hay que configurar un almacén de sesiones persistente/compartido y un limitador compartido (por ejemplo Redis o un servicio de gateway).

Consulta `docs/seguridad-y-arquitectura.md` para la lista de preparación de producción y la ruta propuesta para Supabase/PostgreSQL, JWT y Amplify.


## Notificaciones internas del panel
- El panel administrativo muestra avisos cuando se recibe un pedido, se aprueba un pago o cambia el estado de un pedido.
- Las notificaciones se guardan en SQLite y pueden marcarse como leídas.
- Endpoints: `GET /api/notifications` y `PATCH /api/notifications/:id/read` (solo administrador).
- Son avisos dentro del panel: no envían correo, SMS ni mensajes de WhatsApp.

## Integración continua
Se incluye `.github/workflows/ci.yml`. En GitHub Actions, cada push o pull request a `main` o `master` instala dependencias con `npm ci` y ejecuta `npm test`.

## Configuración de entorno
El repositorio incluye `.env.example`. Cópialo como `.env` y cambia los valores de ejemplo. Nunca compartas tu `.env` real ni la base de datos con información de clientes.


## Pendientes para una versión de producción
- Migrar y probar el almacenamiento en PostgreSQL/Supabase; hoy la aplicación ejecutable continúa con SQLite.
- Sustituir `express-session`/MemoryStore por autenticación JWT y almacenamiento de sesión adecuado para producción.
- Separar el frontend estático de la API para desplegarlos en servicios independientes.
- Incorporar validación declarativa con Zod o Joi en las rutas (actualmente hay validaciones manuales en el servidor).
- Añadir un SKU único por producto y una interfaz para administrarlo.
- Integrar un proveedor real de correo/SMS/WhatsApp si se requieren notificaciones externas.
- Completar pruebas de despliegue, recuperación de copias y configuración HTTPS/CORS del dominio final.

La integración continua incluida ejecuta las pruebas automatizadas; no equivale a un despliegue automático ni significa que la aplicación esté publicada en la nube.


## Actualización técnica: SKU y preparación cloud

- Cada producto tiene un SKU único; los productos existentes reciben un SKU automático durante la migración local.
- El API acepta SKU opcional al crear y editar productos; si no se envía, genera uno automáticamente.
- Las imágenes de producto deben usar URL HTTPS.
- Se incluye `supabase/schema.sql` como esquema inicial PostgreSQL y `docs/arquitectura-cloud.md` con el plan de migración.
- Se incluye `.env.example` como plantilla; conserva tu `.env` local.

**Importante:** la aplicación principal sigue usando SQLite y sesiones. Supabase/PostgreSQL, JWT y el despliegue real en Amplify no están activados en esta entrega. El directorio `frontend/` y `amplify.yml` son preparación/documentación, no una SPA ya separada. No hay pasarela de pagos; la aprobación sigue siendo manual desde administración.

## Frontend estático y despliegue separado

El archivo `frontend/index.html` es la copia desacoplada de la interfaz actual. El backend Express conserva `index.html` en la raíz para no interrumpir el modo local tradicional. Para construir la versión estática:

```bash
npm run build:frontend
```

El resultado se genera en `frontend/dist`. Para previsualizarlo:

```bash
npm run preview:frontend
```

Si la API estará en otro dominio, define `VITE_API_URL` con su URL HTTPS antes del build. Para sesiones entre dominios configura también `FRONTEND_ORIGIN` en el backend con el origen exacto del frontend y `COOKIE_SAME_SITE=none` en producción. Esto requiere HTTPS. No publiques secretos ni claves privadas en variables `VITE_*`.

`amplify.yml` ahora instala dependencias, construye el frontend y publica `frontend/dist`. El backend Express continúa siendo un servicio independiente; esta configuración no despliega automáticamente la API ni migra SQLite a Supabase.

## Validación de datos

Las validaciones reutilizables de correo, teléfono, dirección, nombre y URL HTTPS de imágenes están en `validators.js`. Se prueban en `tests/validators.test.js`. Se usa validación propia equivalente para estos campos, sin añadir una dependencia externa.

## Guía de despliegue

Consulta `docs/guia-despliegue.md` para preparar el frontend estático en Amplify, desplegar la API por separado y conocer los pasos pendientes para Supabase/PostgreSQL y autenticación JWT.


## Estado verificado de la entrega (29 de noviembre de 2026)

En la carpeta de trabajo del usuario se ejecutaron correctamente estos comandos:

- `npm install`: finalizó sin vulnerabilidades reportadas.
- `npm test`: 13 pruebas aprobadas y 0 fallidas.
- `npm run build:frontend`: compilación Vite completada en `frontend/dist`.

La advertencia de npm sobre el script de instalación de `better-sqlite3` no impidió las pruebas ni la compilación. El mensaje de falta de existencias que aparece durante `npm test` corresponde a una prueba que verifica que el sistema rechace pedidos sin stock suficiente.

**Esto valida la versión local, no una publicación cloud.** La aplicación todavía usa SQLite y `express-session`; Supabase/PostgreSQL, JWT y una pasarela de pagos real siguen pendientes.

## Protección de los datos locales

Los ZIP de código no deben utilizarse para reemplazar `zona-movil.db`. Conserva tu base de datos local y tu archivo `.env` al actualizar el código. Antes de cualquier migración, detén el servidor y crea una copia de seguridad de la base de datos.

## Migración de datos a Supabase (nueva guía)

El proyecto incluye un procedimiento seguro para copiar los datos de SQLite a las siete tablas PostgreSQL creadas en Supabase:

1. Detén el servidor y respalda `zona-movil.db`.
2. Configura `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en tu `.env` privado.
3. Ejecuta `npm run migrate:supabase` para simular y revisar los conteos.
4. Si todo está correcto, ejecuta `npm run migrate:supabase:apply`.
5. Sigue `docs/migracion-supabase.md` para verificar los datos y sincronizar las secuencias.

El script no elimina ni modifica SQLite. **Importante:** la migración copia los datos, pero el servidor Express de esta versión todavía usa SQLite; no afirmes que la API ya está conectada a PostgreSQL. La adaptación del backend, JWT y despliegue cloud siguen siendo tareas pendientes y deben probarse antes de cambiar a producción.


## Operaciones transaccionales Supabase
Consulta `docs/backend-supabase-rpc.md` y ejecuta `supabase/rpc.sql` después de `supabase/schema.sql`. Esto prepara las funciones transaccionales del backend; revisa el estado pendiente antes de declarar la conexión terminada.


## Autenticación de clientes (Supabase Auth)

El registro y el inicio de sesión de clientes usan Supabase Auth desde el backend. Configura `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` en el entorno del servidor. La clave `service_role` nunca debe publicarse ni incluirse en el frontend. El backend conserva una sesión de Express y el identificador local del cliente para mantener la compatibilidad con el checkout y los pedidos actuales. Las cuentas antiguas con contraseña bcrypt se migran a Supabase Auth cuando inician sesión correctamente por primera vez. La compra como invitado y el acceso administrativo siguen separados.
