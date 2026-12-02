const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zona-movil-test-'));
process.env.DATABASE_PATH = path.join(tempDir, 'test.db');
process.env.SESSION_SECRET = 'test-only-session-secret';
process.env.ADMIN_USER = 'admin-test';
process.env.ADMIN_PASSWORD_HASH = bcrypt.hashSync('test-password', 4);
process.env.NODE_ENV = 'test';

const { app } = require('../server');
const { sqlite, initDB } = require('../database');
let server;
let baseUrl;
let cookie = '';

test('flujo de pedidos, permisos, inventario y estados', async (t) => {
  initDB();
  server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const request = async (route, options = {}) => {
    const headers = { 'content-type': 'application/json', ...(options.headers || {}) };
    if (cookie) headers.cookie = cookie;
    const response = await fetch(baseUrl + route, { ...options, headers });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const body = await response.json();
    return { response, body };
  };

  await t.test('el catálogo público responde', async () => {
    const { response, body } = await request('/api/products');
    assert.equal(response.status, 200);
    assert.ok(Array.isArray(body));
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  });

  await t.test('registro e inicio de sesión de clientes', async () => {
    const registration = await request('/api/auth/register', { method: 'POST', body: JSON.stringify({
      name: 'Cliente Registrado', email: 'cliente@ejemplo.com', phone: '3001112233', address: 'Calle de prueba 123', password: 'clave-segura-123'
    }) });
    assert.equal(registration.response.status, 201);
    const duplicate = await request('/api/auth/register', { method: 'POST', body: JSON.stringify({
      name: 'Cliente Duplicado', email: 'cliente@ejemplo.com', phone: '3001112244', address: 'Otra dirección', password: 'clave-segura-123'
    }) });
    assert.equal(duplicate.response.status, 409);
    const login = await request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'cliente@ejemplo.com', password: 'clave-segura-123' }) });
    assert.equal(login.response.status, 200);
    assert.equal(login.body.customer.email, 'cliente@ejemplo.com');
    const session = await request('/api/auth/session');
    assert.equal(session.body.isCustomer, true);
  });

  await t.test('el esquema separa clientes y guarda importes monetarios como enteros', async () => {
    const orderColumns = sqlite.prepare('PRAGMA table_info(orders)').all().map(c => c.name);
    const itemColumns = sqlite.prepare('PRAGMA table_info(order_items)').all().map(c => c.name);
    const productPrice = sqlite.prepare('PRAGMA table_info(products)').all().find(c => c.name === 'price');
    assert.equal(orderColumns.includes('customer_name'), false);
    assert.equal(orderColumns.includes('phone'), false);
    assert.equal(orderColumns.includes('address'), false);
    assert.equal(orderColumns.includes('total'), false);
    assert.equal(itemColumns.includes('price'), false);
    assert.equal(productPrice.type.toUpperCase(), 'INTEGER');
    assert.ok(orderColumns.includes('customer_id'));
    assert.ok(itemColumns.includes('product_id'));
    assert.ok(itemColumns.includes('unit_price'));
  });

  await t.test('el total del pedido se mantiene sincronizado con sus detalles', async () => {
    const customer = sqlite.prepare(
      'INSERT INTO customers(name, phone, address) VALUES (?, ?, ?)'
    ).run('Cliente Totales', '3000000099', 'Dirección de totales');
    const order = sqlite.prepare(`
      INSERT INTO orders(customer_id, status, total_amount)
      VALUES (?, 'Pendiente', 0)
    `).run(Number(customer.lastInsertRowid));
    const orderId = Number(order.lastInsertRowid);
    const product = sqlite.prepare(
      'INSERT INTO products(name, price, image) VALUES (?, ?, ?)'
    ).run('Producto para total', 12500, '');
    const productId = Number(product.lastInsertRowid);

    const line = sqlite.prepare(`
      INSERT INTO order_items(order_id, product_id, product_name, quantity, unit_price)
      VALUES (?, ?, ?, ?, ?)
    `);
    const lineResult = line.run(orderId, productId, 'Producto para total', 2, 12500);
    assert.equal(sqlite.prepare('SELECT total_amount FROM orders WHERE id = ?').get(orderId).total_amount, 25000);

    sqlite.prepare('UPDATE order_items SET quantity = 3 WHERE id = ?').run(Number(lineResult.lastInsertRowid));
    assert.equal(sqlite.prepare('SELECT total_amount FROM orders WHERE id = ?').get(orderId).total_amount, 37500);

    sqlite.prepare('DELETE FROM order_items WHERE id = ?').run(Number(lineResult.lastInsertRowid));
    assert.equal(sqlite.prepare('SELECT total_amount FROM orders WHERE id = ?').get(orderId).total_amount, 0);

    assert.throws(
      () => sqlite.prepare('INSERT INTO payments(order_id, method, amount) VALUES (?, ?, ?)').run(orderId, 'Cripto', 100),
      /Método de pago inválido/
    );
  });

  await t.test('las rutas administrativas exigen inicio de sesión', async () => {
    const { response } = await request('/api/orders');
    assert.equal(response.status, 401);
    const payments = await request('/api/orders/1/payments');
    assert.equal(payments.response.status, 401);
    const paymentUpdate = await request('/api/payments/1/status', { method: 'PATCH', body: JSON.stringify({ status: 'Aprobado' }) });
    assert.equal(paymentUpdate.response.status, 401);
    const notifications = await request('/api/notifications');
    assert.equal(notifications.response.status, 401);
  });

  await t.test('la base de datos rechaza datos inválidos y relaciones inexistentes', async () => {
    const product = sqlite.prepare('INSERT INTO products(name, price, image) VALUES (?, ?, ?)').run('Producto restricciones', 5000, '');
    const productId = Number(product.lastInsertRowid);

    // El inventario no puede tener cantidades negativas ni apuntar a productos inexistentes.
    assert.throws(
      () => sqlite.prepare('INSERT INTO inventory(product_id, stock) VALUES (?, ?)').run(productId, -1),
      /CHECK constraint failed/
    );
    assert.throws(
      () => sqlite.prepare('INSERT INTO inventory(product_id, stock) VALUES (?, ?)').run(999999, 1),
      /FOREIGN KEY constraint failed/
    );

    // El teléfono del cliente es único.
    sqlite.prepare('INSERT INTO customers(name, phone, address) VALUES (?, ?, ?)').run('Cliente Uno', '3000000001', 'Dirección uno');
    assert.throws(
      () => sqlite.prepare('INSERT INTO customers(name, phone, address) VALUES (?, ?, ?)').run('Cliente Duplicado', '3000000001', 'Otra dirección'),
      /UNIQUE constraint failed/
    );

    // Se crea un pedido válido para comprobar sus detalles y pagos.
    const order = sqlite.prepare(`
      INSERT INTO orders(customer_id, status, total_amount)
      VALUES ((SELECT id FROM customers WHERE phone = ?), 'Pendiente', 5000)
    `).run('3000000001');
    const orderId = Number(order.lastInsertRowid);

    assert.throws(
      () => sqlite.prepare('INSERT INTO order_items(order_id, product_name, quantity, unit_price, product_id) VALUES (?, ?, ?, ?, ?)').run(orderId, 'Producto restricciones', 0, 5000, productId),
      /CHECK constraint failed/
    );
    assert.throws(
      () => sqlite.prepare('INSERT INTO payments(order_id, method, amount, status) VALUES (?, ?, ?, ?)').run(orderId, 'Transferencia', 0, 'Pendiente'),
      /CHECK constraint failed/
    );
    assert.throws(
      () => sqlite.prepare('INSERT INTO payments(order_id, method, amount, status) VALUES (?, ?, ?, ?)').run(orderId, 'Transferencia', 5000, 'Desconocido'),
      /CHECK constraint failed/
    );
    assert.throws(
      () => sqlite.prepare('INSERT INTO payments(order_id, method, amount, status) VALUES (?, ?, ?, ?)').run(999999, 'Transferencia', 5000, 'Pendiente'),
      /FOREIGN KEY constraint failed/
    );
  });

  await t.test('se crea un pedido, se valida stock y se devuelve al cancelar', async () => {
    const login = await request('/api/login', { method: 'POST', body: JSON.stringify({ username: 'admin-test', password: 'test-password' }) });
    assert.equal(login.response.status, 200);

    const product = sqlite.prepare('INSERT INTO products(name, price, image) VALUES (?, ?, ?)').run('Producto de prueba', 125000, '');
    const productId = Number(product.lastInsertRowid);
    sqlite.prepare('INSERT INTO inventory(product_id, stock) VALUES (?, ?)').run(productId, 3);

    const insufficient = await request('/api/orders', { method: 'POST', body: JSON.stringify({ customer_name: 'Cliente Prueba', phone: '3001234567', address: 'Dirección de prueba', items: [{ product_id: productId, quantity: 4 }] }) });
    assert.equal(insufficient.response.status, 400);
    assert.equal(sqlite.prepare('SELECT stock FROM inventory WHERE product_id = ?').get(productId).stock, 3);

    const created = await request('/api/orders', { method: 'POST', body: JSON.stringify({ customer_name: 'Cliente Prueba', phone: '3001234567', address: 'Dirección de prueba', items: [{ product_id: productId, quantity: 2 }] }) });
    assert.equal(created.response.status, 201);
    assert.equal(created.body.total, 250000);

    const notificationsAfterOrder = await request('/api/notifications');
    assert.equal(notificationsAfterOrder.response.status, 200);
    assert.ok(notificationsAfterOrder.body.some(n => n.order_id === created.body.orderId && n.type === 'pedido'));
    const orderNotification = notificationsAfterOrder.body.find(n => n.order_id === created.body.orderId && n.type === 'pedido');
    const markNotificationRead = await request(`/api/notifications/${orderNotification.id}/read`, { method: 'PATCH' });
    assert.equal(markNotificationRead.response.status, 200);

    // Comprueba que los nuevos importes monetarios se guardan como enteros.
    const savedOrder = sqlite.prepare('SELECT total_amount FROM orders WHERE id = ?').get(created.body.orderId);
    const savedItem = sqlite.prepare('SELECT unit_price FROM order_items WHERE order_id = ? AND product_id = ?').get(created.body.orderId, productId);
    assert.equal(savedOrder.total_amount, 250000);
    assert.equal(Number.isInteger(savedOrder.total_amount), true);
    assert.equal(savedItem.unit_price, 125000);
    assert.equal(Number.isInteger(savedItem.unit_price), true);

    assert.equal(sqlite.prepare('SELECT stock FROM inventory WHERE product_id = ?').get(productId).stock, 1);

    const invalidJump = await request(`/api/orders/${created.body.orderId}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'Entregado' }) });
    assert.equal(invalidJump.response.status, 409);

    const cancelled = await request(`/api/orders/${created.body.orderId}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'Cancelado' }) });
    assert.equal(cancelled.response.status, 200);
    assert.equal(sqlite.prepare('SELECT stock FROM inventory WHERE product_id = ?').get(productId).stock, 3);

    // Un segundo pedido permite probar el registro de un pago sin alterar la prueba de cancelación.
    const secondOrder = await request('/api/orders', { method: 'POST', body: JSON.stringify({ customer_name: 'Cliente Pago', phone: '3007654321', address: 'Dirección de pago', items: [{ product_id: productId, quantity: 1 }] }) });
    assert.equal(secondOrder.response.status, 201);

    const wrongAmount = await request(`/api/orders/${secondOrder.body.orderId}/payments`, { method: 'POST', body: JSON.stringify({ method: 'Transferencia', amount: 1 }) });
    assert.equal(wrongAmount.response.status, 400);

    const directApproval = await request(`/api/orders/${secondOrder.body.orderId}/payments`, { method: 'POST', body: JSON.stringify({ method: 'Transferencia', amount: secondOrder.body.total, status: 'Aprobado' }) });
    assert.equal(directApproval.response.status, 400);

    const payment = await request(`/api/orders/${secondOrder.body.orderId}/payments`, { method: 'POST', body: JSON.stringify({ method: 'Transferencia', reference: 'REF-TEST-001', amount: secondOrder.body.total }) });
    assert.equal(payment.response.status, 201);
    assert.equal(payment.body.orderStatus, 'Pendiente');
    assert.equal(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get(secondOrder.body.orderId).status, 'Pendiente');

    const paymentList = await request(`/api/orders/${secondOrder.body.orderId}/payments`);
    assert.equal(paymentList.response.status, 200);
    assert.equal(paymentList.body.length, 1);
    assert.equal(paymentList.body[0].status, 'Pendiente');

    const approval = await request(`/api/payments/${payment.body.paymentId}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'Aprobado' }) });
    assert.equal(approval.response.status, 200);
    assert.equal(approval.body.paymentStatus, 'Aprobado');
    assert.equal(approval.body.orderStatus, 'Pagado');
    assert.equal(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get(secondOrder.body.orderId).status, 'Pagado');
    assert.equal(sqlite.prepare('SELECT status FROM payments WHERE id = ?').get(payment.body.paymentId).status, 'Aprobado');
    const paymentNotifications = await request('/api/notifications');
    assert.ok(paymentNotifications.body.some(n => n.order_id === secondOrder.body.orderId && n.type === 'pago'));

    const duplicateApproval = await request(`/api/payments/${payment.body.paymentId}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'Aprobado' }) });
    assert.equal(duplicateApproval.response.status, 409);
  });

  await t.test('limita los intentos repetidos de inicio de sesión', async () => {
    // Ya hubo un inicio de sesión válido en la prueba de registro.
    for (let i = 0; i < 9; i++) {
      const attempt = await request('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'no-existe@ejemplo.com', password: 'clave-incorrecta' })
      });
      assert.equal(attempt.response.status, 401);
    }
    const blocked = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'no-existe@ejemplo.com', password: 'clave-incorrecta' })
    });
    assert.equal(blocked.response.status, 429);
    assert.ok(Number(blocked.response.headers.get('retry-after')) > 0);
  });
});

test.after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  try { sqlite.close(); } catch {}
  fs.rmSync(tempDir, { recursive: true, force: true });
});
