# Normalización del modelo de datos

## Entidades

- `customers`: datos de contacto y autenticación del cliente.
- `products`: catálogo y precio vigente en pesos colombianos.
- `inventory`: existencias por producto.
- `orders`: cabecera del pedido, cliente, estado y fecha.
- `order_items`: artículos de cada pedido, con su relación al catálogo.
- `payments`: pagos registrados y su estado de verificación.
- `notifications`: avisos internos asociados a pedidos.

## Separación de datos y dependencias

Los datos de nombre, teléfono y dirección del cliente viven en `customers`; `orders` conserva únicamente `customer_id` como referencia. Así se evita repetir los datos del cliente en cada pedido.

`order_items` referencia el pedido mediante `order_id` y el producto mediante `product_id`. También conserva `product_name` y `unit_price` como fotografía histórica de la compra: no son duplicados del catálogo actual, porque el nombre y precio del producto pueden cambiar después de la venta o el producto puede dejar de existir.

## Importes

Los importes de catálogo, líneas y pedidos se guardan como enteros en COP. No se utilizan columnas monetarias `REAL`.

`orders.total_amount` es una caché derivada de `SUM(order_items.quantity * order_items.unit_price)`. Triggers recalculan el total al insertar, modificar o eliminar líneas; no debe editarse manualmente.

## Reglas de integridad

- Cantidad de cada línea mayor que cero.
- Precio unitario, precio de catálogo y pago mayores que cero.
- Existencias no negativas.
- Estado de pedido limitado a `Pendiente`, `Pagado`, `Enviado`, `Entregado` o `Cancelado`.
- Estado de pago limitado a `Pendiente`, `Aprobado` o `Rechazado`.
- Método de pago limitado a `Efectivo`, `Transferencia`, `Tarjeta` u `Otro`.
- Las líneas de pedido se eliminan si se elimina su pedido; si un producto se elimina, la línea conserva su snapshot y `product_id` pasa a `NULL`.
- Los pedidos conservan su historial si un cliente se elimina; `customer_id` pasa a `NULL`.

## Migración compatible

Al iniciar la aplicación, la migración:
1. Copia los datos de cliente de pedidos antiguos a `customers`.
2. Convierte precios e importes históricos a enteros redondeados al peso COP más cercano.
3. Reconstruye las tablas heredadas para retirar columnas repetidas y columnas monetarias `REAL`.
4. Conserva identificadores, nombres/precios históricos de las líneas, existencias y pagos.
5. Ejecuta una comprobación de claves foráneas antes de continuar.

La migración se realiza localmente sobre la base configurada. Se recomienda conservar una copia de seguridad antes de la primera ejecución.

## Alcance no incluido

Este modelo normalizado sigue siendo SQLite. La migración a PostgreSQL/Supabase, autenticación JWT/OAuth y despliegue en Amplify son tareas de arquitectura y despliegue separadas.


Las notificaciones son registros operativos del panel administrativo; guardan el tipo de evento, mensaje y fecha de lectura. No representan envíos a servicios externos.
