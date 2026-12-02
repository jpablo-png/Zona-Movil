const express = require("express");
require("dotenv").config();
const path = require("path");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");
const { sqlite, initDB } = require("./database");
const { supabase } = require("./supabase-client");
const supabaseAuth = process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY
    ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
    }) : null;
const { isValidEmail, isValidPhone, isValidAddress, isValidHttpsImage, isValidPersonName } = require('./validators');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";
// Las pruebas automatizadas deben usar SQLite y nunca depender de datos remotos.
const useSupabaseOrders = process.env.NODE_ENV !== "test" &&
    String(process.env.SUPABASE_ORDERS).toLowerCase() === "true";
const sessionSecret = process.env.SESSION_SECRET ||
    (isProduction ? null : crypto.randomBytes(32).toString("hex"));

if (!sessionSecret) {
    throw new Error("En producción debes configurar SESSION_SECRET con un valor aleatorio de al menos 32 caracteres.");
}
if (isProduction && sessionSecret.length < 32) {
    throw new Error("SESSION_SECRET debe tener al menos 32 caracteres en producción.");
}

app.disable("x-powered-by");
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
});
app.use(express.json({ limit: "1mb" }));

// CORS restringido al origen configurado. Necesario si Amplify y la API usan dominios distintos.
const frontendOrigin = process.env.FRONTEND_ORIGIN || "";
app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && frontendOrigin && origin === frontendOrigin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type,Accept");
    }
    if (req.method === "OPTIONS") return res.sendStatus(origin && origin === frontendOrigin ? 204 : 403);
    next();
});

const sameSite = String(process.env.COOKIE_SAME_SITE || (isProduction ? "lax" : "strict")).toLowerCase();
if (!["strict", "lax", "none"].includes(sameSite)) throw new Error("COOKIE_SAME_SITE debe ser strict, lax o none.");
if (isProduction && sameSite === "none" && !frontendOrigin) {
    throw new Error("Configura FRONTEND_ORIGIN cuando COOKIE_SAME_SITE=none.");
}
app.use(session({
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite, secure: isProduction, maxAge: 7200000 }
}));

// Limitador sencillo por IP para frenar intentos repetidos de autenticación.
// Para producción con varias instancias, reemplazar por un limitador compartido (Redis/API gateway).
const authAttempts = new Map();
function limitAuthAttempts(maxAttempts, windowMs) {
    return (req, res, next) => {
        const now = Date.now();
        const ip = req.socket?.remoteAddress || "unknown";
        const key = `${ip}:${req.path}`;
        let entry = authAttempts.get(key);
        if (!entry || now - entry.startedAt >= windowMs) {
            entry = { count: 0, startedAt: now };
            authAttempts.set(key, entry);
        }
        entry.count += 1;
        if (authAttempts.size > 1000) {
            for (const [storedKey, value] of authAttempts) {
                if (now - value.startedAt >= windowMs) authAttempts.delete(storedKey);
            }
        }
        if (entry.count > maxAttempts) {
            res.setHeader("Retry-After", String(Math.ceil((windowMs - (now - entry.startedAt)) / 1000)));
            return res.status(429).json({ success: false, message: "Demasiados intentos. Intenta nuevamente más tarde." });
        }
        next();
    };
}

function requireAdmin(req, res, next) {
    if (req.session.isAdmin !== true) return res.status(401).json({ success: false, message: "No tienes autorización." });
    next();
}

function createNotification(orderId, type, message) {
    sqlite.prepare('INSERT INTO notifications(order_id, type, message) VALUES (?, ?, ?)')
        .run(orderId || null, type, message);
}

app.post("/api/login", limitAuthAttempts(10, 15 * 60 * 1000), async (req, res) => {
    try {
        const { username, password } = req.body || {};
        const valid = typeof username === 'string' && typeof password === 'string' &&
            username === process.env.ADMIN_USER && process.env.ADMIN_PASSWORD_HASH &&
            await bcrypt.compare(password, process.env.ADMIN_PASSWORD_HASH);
        if (!valid) return res.status(401).json({ success: false, message: "Usuario o contraseña incorrectos." });
        req.session.regenerate(err => {
            if (err) return res.status(500).json({ success: false, message: "Error al iniciar sesión." });
            req.session.isAdmin = true;
            res.json({ success: true });
        });
    } catch (error) {
        console.error('Error de login:', error);
        res.status(500).json({ success: false, message: "Error al iniciar sesión." });
    }
});

// Registro e inicio de sesión de clientes con Supabase Auth.
// La sesión de Express conserva el ID local para no romper el checkout ni los pedidos existentes.
app.post('/api/auth/register', limitAuthAttempts(5, 15 * 60 * 1000), async (req, res) => {
    try {
        const { name, email, password, phone, address } = req.body || {};
        const cleanName = typeof name === 'string' ? name.trim() : '';
        const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
        const cleanAddress = typeof address === 'string' ? address.trim() : '';
        if (!isValidPersonName(cleanName, 100) || !isValidEmail(cleanEmail) ||
            !isValidPhone(cleanPhone) || !isValidAddress(cleanAddress) ||
            typeof password !== 'string' || password.length < 8 || password.length > 72) {
            return res.status(400).json({ success: false, message: 'Revisa nombre, correo, teléfono, dirección y contraseña (mínimo 8 caracteres).' });
        }
        if (process.env.NODE_ENV === 'test') {
            const exists = sqlite.prepare('SELECT id FROM customers WHERE email = ? COLLATE NOCASE OR phone = ?').get(cleanEmail, cleanPhone);
            if (exists) return res.status(409).json({ success: false, message: 'Ya existe una cuenta con ese correo o teléfono.' });
            const hash = await bcrypt.hash(password, 12);
            const result = sqlite.prepare('INSERT INTO customers(name, phone, address, email, password_hash) VALUES (?, ?, ?, ?, ?)').run(cleanName, cleanPhone, cleanAddress, cleanEmail, hash);
            return res.status(201).json({ success: true, customerId: Number(result.lastInsertRowid), message: 'Cuenta creada. Ya puedes iniciar sesión.' });
        }
        if (!supabase || !supabaseAuth) {
            return res.status(503).json({ success: false, message: 'Falta configurar SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY.' });
        }
        const exists = sqlite.prepare('SELECT id FROM customers WHERE email = ? COLLATE NOCASE OR phone = ?').get(cleanEmail, cleanPhone);
        if (exists) return res.status(409).json({ success: false, message: 'Ya existe una cuenta con ese correo o teléfono.' });

        const { data: authData, error: authError } = await supabase.auth.admin.createUser({
            email: cleanEmail, password, email_confirm: true,
            user_metadata: { name: cleanName, phone: cleanPhone }
        });
        if (authError) {
            const status = /already|registered|exists/i.test(authError.message) ? 409 : 400;
            return res.status(status).json({ success: false, message: status === 409 ? 'Ya existe una cuenta con ese correo.' : 'Supabase Auth no pudo crear la cuenta: ' + authError.message });
        }
        try {
            const result = sqlite.prepare(`INSERT INTO customers(name, phone, address, email, password_hash)
                VALUES (?, ?, ?, ?, NULL)`).run(cleanName, cleanPhone, cleanAddress, cleanEmail);
            return res.status(201).json({ success: true, customerId: Number(result.lastInsertRowid), message: 'Cuenta creada. Ya puedes iniciar sesión.' });
        } catch (dbError) {
            await supabase.auth.admin.deleteUser(authData.user.id);
            throw dbError;
        }
    } catch (error) {
        console.error('Error registrando cliente:', error);
        return res.status(500).json({ success: false, message: 'No se pudo crear la cuenta.' });
    }
});

app.post('/api/auth/login', limitAuthAttempts(10, 15 * 60 * 1000), async (req, res) => {
    try {
        const { email, password } = req.body || {};
        const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        if (!cleanEmail || typeof password !== 'string')
            return res.status(400).json({ success: false, message: 'Correo y contraseña son obligatorios.' });
        if (process.env.NODE_ENV === 'test') {
            const localCustomer = sqlite.prepare('SELECT id, name, email, password_hash FROM customers WHERE email = ? COLLATE NOCASE').get(cleanEmail);
            if (!localCustomer || !localCustomer.password_hash || !(await bcrypt.compare(password, localCustomer.password_hash)))
                return res.status(401).json({ success: false, message: 'Correo o contraseña incorrectos.' });
            return req.session.regenerate(err => {
                if (err) return res.status(500).json({ success: false, message: 'No se pudo iniciar sesión.' });
                req.session.customerId = localCustomer.id;
                req.session.customerName = localCustomer.name;
                res.json({ success: true, message: 'Inicio de sesión exitoso.', customer: { id: localCustomer.id, name: localCustomer.name, email: localCustomer.email } });
            });
        }
        if (!supabase || !supabaseAuth)
            return res.status(503).json({ success: false, message: 'Falta configurar Supabase Auth en el servidor.' });

        const customer = sqlite.prepare(`SELECT id, name, email, password_hash FROM customers WHERE email = ? COLLATE NOCASE`).get(cleanEmail);
        if (!customer) return res.status(401).json({ success: false, message: 'Correo o contraseña incorrectos.' });

        let { data: authData, error: authError } = await supabaseAuth.auth.signInWithPassword({ email: cleanEmail, password });
        // Compatibilidad: convierte cuentas antiguas de bcrypt a Supabase Auth en su primer acceso.
        if (authError && customer.password_hash && await bcrypt.compare(password, customer.password_hash)) {
            const { data: created, error: createError } = await supabase.auth.admin.createUser({
                email: cleanEmail, password, email_confirm: true,
                user_metadata: { name: customer.name }
            });
            if (!createError || /already|registered|exists/i.test(createError.message)) {
                if (createError) {
                    const { data: users, error: listError } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
                    const oldUser = !listError && users.users.find(user => user.email?.toLowerCase() === cleanEmail);
                    if (oldUser) await supabase.auth.admin.updateUserById(oldUser.id, { password });
                }
                const login = await supabaseAuth.auth.signInWithPassword({ email: cleanEmail, password });
                authData = login.data;
                authError = login.error;
                if (!authError) sqlite.prepare('UPDATE customers SET password_hash = NULL WHERE id = ?').run(customer.id);
            }
        }
        if (authError || !authData?.user) return res.status(401).json({ success: false, message: 'Correo o contraseña incorrectos.' });

        req.session.regenerate(err => {
            if (err) return res.status(500).json({ success: false, message: 'No se pudo iniciar sesión.' });
            req.session.customerId = customer.id;
            req.session.customerName = customer.name;
            req.session.supabaseUserId = authData.user.id;
            res.json({ success: true, message: 'Inicio de sesión exitoso.', customer: { id: customer.id, name: customer.name, email: customer.email } });
        });
    } catch (error) {
        console.error('Error iniciando sesión de cliente:', error);
        res.status(500).json({ success: false, message: 'No se pudo iniciar sesión.' });
    }
});

app.get('/api/auth/session', (req, res) => {
    if (!req.session.customerId) return res.json({ isCustomer: false });
    const customer = sqlite.prepare('SELECT id, name, email FROM customers WHERE id = ?').get(req.session.customerId);
    if (!customer) return res.json({ isCustomer: false });
    return res.json({ isCustomer: true, customer });
});

app.post('/api/auth/logout', (req, res) => {
    req.session.destroy(err => {
        if (err) return res.status(500).json({ success: false, message: 'Error al cerrar sesión.' });
        res.clearCookie('connect.sid');
        res.json({ success: true });
    });
});

app.get('/api/session', (req, res) => res.json({ isAdmin: req.session.isAdmin === true }));
app.post('/api/logout', (req, res) => req.session.destroy(err => {
    if (err) return res.status(500).json({ success: false, message: 'Error al cerrar sesión.' });
    res.clearCookie('connect.sid');
    res.json({ success: true });
}));

// Notificaciones internas para el panel administrativo. No envían correos ni SMS.
app.get('/api/notifications', requireAdmin, (req, res) => {
    const rows = sqlite.prepare(`
        SELECT id, order_id, type, message, read_at, created_at
        FROM notifications ORDER BY id DESC LIMIT 50
    `).all();
    res.json(rows);
});

app.patch('/api/notifications/:id/read', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0)
        return res.status(400).json({ success: false, message: 'ID de notificación inválido.' });
    const result = sqlite.prepare(`
        UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(id);
    if (!result.changes) return res.status(404).json({ success: false, message: 'Notificación no encontrada.' });
    return res.json({ success: true });
});

// Catálogo: usa Supabase solo cuando SUPABASE_PRODUCTS=true. SQLite queda como respaldo.
app.get('/api/products', async (req, res) => {
    try {
        if (process.env.NODE_ENV !== 'test' && String(process.env.SUPABASE_PRODUCTS).toLowerCase() === 'true') {
            if (!supabase) {
                return res.status(503).json({ success: false, message: 'Supabase está activado para el catálogo, pero faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.' });
            }
            const { data, error } = await supabase
                .from('products')
                .select('id, sku, name, price, image, created_at, inventory(stock)')
                .order('id', { ascending: false });
            if (error) throw error;
            const rows = (data || []).map(product => ({
                id: product.id,
                sku: product.sku,
                name: product.name,
                price: product.price,
                image: product.image || '',
                created_at: product.created_at,
                stock: product.inventory?.stock ?? 0
            }));
            return res.json(rows);
        }

        const rows = sqlite.prepare(`
            SELECT p.id, p.sku, p.name, p.price, p.image, p.created_at, COALESCE(i.stock, 0) AS stock
            FROM products p LEFT JOIN inventory i ON i.product_id = p.id ORDER BY p.id DESC
        `).all();
        return res.json(rows);
    } catch (error) {
        console.error('Error consultando productos:', error);
        res.status(500).json({ success: false, message: 'Error al consultar productos.' });
    }
});

app.get('/api/orders', requireAdmin, (req, res) => {
    try {
        const orders = sqlite.prepare(`
            SELECT o.*, c.name AS customer_name, c.phone, c.address,
                   c.name AS registered_customer_name, o.total_amount AS total
            FROM orders o LEFT JOIN customers c ON c.id = o.customer_id ORDER BY o.id DESC
        `).all();
        res.json(orders);
    } catch (error) {
        console.error('Error consultando pedidos:', error);
        res.status(500).json({ success: false, message: 'Error al consultar pedidos.' });
    }
});

// Consulta los pagos registrados de un pedido (solo administrador).
app.get('/api/orders/:id/payments', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0)
        return res.status(400).json({ success: false, message: 'ID de pedido inválido.' });
    const order = sqlite.prepare('SELECT id FROM orders WHERE id = ?').get(id);
    if (!order) return res.status(404).json({ success: false, message: 'Pedido no encontrado.' });
    const payments = sqlite.prepare(`
        SELECT id, order_id, method, reference, amount, status, created_at
        FROM payments WHERE order_id = ? ORDER BY id DESC
    `).all(id);
    return res.json(payments);
});

// Registro administrativo de pagos recibidos por medios externos.
// No procesa tarjetas ni confirma transferencias automáticamente: el administrador verifica el pago.
app.post('/api/orders/:id/payments', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const { method, reference = '', amount } = req.body || {};
    const validMethods = ['Efectivo', 'Transferencia', 'Tarjeta', 'Otro'];
    const paymentAmount = Number(amount);
    if (!Number.isSafeInteger(id) || id <= 0 || !validMethods.includes(method) ||
        !Number.isSafeInteger(paymentAmount) || paymentAmount <= 0 ||
        typeof reference !== 'string' || reference.length > 100 ||
        (req.body?.status !== undefined && req.body.status !== 'Pendiente')) {
        return res.status(400).json({ success: false, message: 'Datos del pago inválidos.' });
    }

    try {
        const registerPayment = sqlite.transaction(() => {
            const order = sqlite.prepare('SELECT id, status, total_amount AS amount FROM orders WHERE id = ?').get(id);
            if (!order) return { notFound: true };
            if (order.status !== 'Pendiente') return { conflict: true, message: 'Solo se pueden registrar pagos de pedidos pendientes.' };
            if (paymentAmount !== Number(order.amount)) return { invalidAmount: true };
            const result = sqlite.prepare(`
                INSERT INTO payments(order_id, method, reference, amount, status)
                VALUES (?, ?, ?, ?, 'Pendiente')
            `).run(id, method, reference.trim() || null, paymentAmount);
            return { paymentId: Number(result.lastInsertRowid), orderStatus: 'Pendiente' };
        });
        const result = registerPayment();
        if (result.notFound) return res.status(404).json({ success: false, message: 'Pedido no encontrado.' });
        if (result.conflict) return res.status(409).json({ success: false, message: result.message });
        if (result.invalidAmount) return res.status(400).json({ success: false, message: 'El valor del pago debe coincidir con el total del pedido.' });
        return res.status(201).json({ success: true, paymentId: result.paymentId, orderStatus: result.orderStatus });
    } catch (error) {
        console.error('Error registrando pago:', error);
        return res.status(500).json({ success: false, message: 'No se pudo registrar el pago.' });
    }
});

// Permite al administrador verificar un pago que fue registrado inicialmente como pendiente.
// Solo se puede decidir una vez y mientras el pedido siga pendiente.
app.patch('/api/payments/:id/status', requireAdmin, (req, res) => {
    const paymentId = Number(req.params.id);
    const nextStatus = req.body?.status;
    if (!Number.isSafeInteger(paymentId) || paymentId <= 0 || !['Aprobado', 'Rechazado'].includes(nextStatus)) {
        return res.status(400).json({ success: false, message: 'ID o estado de pago inválidos.' });
    }

    try {
        const updatePayment = sqlite.transaction(() => {
            const payment = sqlite.prepare(`
                SELECT p.id, p.order_id, p.status AS payment_status, o.status AS order_status
                FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.id = ?
            `).get(paymentId);
            if (!payment) return { notFound: true };
            if (payment.payment_status !== 'Pendiente' || payment.order_status !== 'Pendiente') {
                return { conflict: true, message: 'Este pago ya fue procesado o el pedido ya no está pendiente.' };
            }
            if (nextStatus === 'Aprobado') {
                const approved = sqlite.prepare("SELECT id FROM payments WHERE order_id = ? AND status = 'Aprobado'").get(payment.order_id);
                if (approved) return { conflict: true, message: 'El pedido ya tiene un pago aprobado.' };
            }
            sqlite.prepare('UPDATE payments SET status = ? WHERE id = ? AND status = \'Pendiente\'').run(nextStatus, paymentId);
            if (nextStatus === 'Aprobado') {
                sqlite.prepare("UPDATE orders SET status = 'Pagado' WHERE id = ? AND status = 'Pendiente'").run(payment.order_id);
                createNotification(payment.order_id, 'pago', `El pago del pedido #${payment.order_id} fue aprobado.`);
            }
            return { success: true, paymentStatus: nextStatus, orderStatus: nextStatus === 'Aprobado' ? 'Pagado' : 'Pendiente' };
        });
        const result = updatePayment();
        if (result.notFound) return res.status(404).json({ success: false, message: 'Pago no encontrado.' });
        if (result.conflict) return res.status(409).json({ success: false, message: result.message });
        return res.json({ success: true, paymentStatus: result.paymentStatus, orderStatus: result.orderStatus });
    } catch (error) {
        console.error('Error actualizando pago:', error);
        return res.status(500).json({ success: false, message: 'No se pudo actualizar el pago.' });
    }
});

// El servidor vuelve a consultar precios y existencias: nunca confía en el total enviado por el navegador.
// Con SUPABASE_ORDERS=true, la creación y reserva de inventario se ejecutan
// dentro de la función PostgreSQL zm_create_order (transacción atómica).
app.post('/api/orders', async (req, res) => {
    try {
        const { customer_name, phone, address, items } = req.body || {};
        const name = typeof customer_name === 'string' ? customer_name.trim() : '';
        const tel = typeof phone === 'string' ? phone.trim() : '';
        const delivery = typeof address === 'string' ? address.trim() : '';
        if (!isValidPersonName(name, 100) || !isValidPhone(tel) || !isValidAddress(delivery) ||
            !Array.isArray(items) || items.length === 0 || items.length > 50) {
            return res.status(400).json({ success: false, message: 'Revisa el nombre, teléfono, dirección y productos del pedido.' });
        }
        if (useSupabaseOrders) {
            if (!supabase) {
                return res.status(503).json({ success: false, message: 'Supabase está activado para pedidos, pero faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.' });
            }
            const quantities = new Map();
            for (const item of items) {
                const id = Number(item?.product_id);
                const qty = Number(item?.quantity);
                if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(qty) || qty < 1 || qty > 100) {
                    return res.status(400).json({ success: false, message: 'Producto o cantidad inválidos.' });
                }
                quantities.set(id, (quantities.get(id) || 0) + qty);
            }
            const normalizedItems = [...quantities].map(([product_id, quantity]) => ({ product_id, quantity }));
            const { data, error } = await supabase.rpc('zm_create_order', {
                p_customer_name: name,
                p_phone: tel,
                p_address: delivery,
                p_items: normalizedItems
            });
            if (error) {
                console.error('Error creando pedido en Supabase:', error.message);
                const status = ['P0001', 'P0002', '22023', '22003'].includes(error.code) ? 409 : 500;
                return res.status(status).json({
                    success: false,
                    message: error.message || 'No se pudo registrar el pedido en Supabase.'
                });
            }
            const result = typeof data === 'string' ? JSON.parse(data) : data;
            return res.status(201).json({
                success: true,
                orderId: Number(result.orderId),
                total: Number(result.total),
                message: 'Pedido registrado correctamente en Supabase.'
            });
        }

        const createOrder = sqlite.transaction(() => {
            const quantities = new Map();
            for (const item of items) {
                const id = Number(item.product_id);
                const qty = Number(item.quantity);
                if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(qty) || qty < 1 || qty > 100)
                    throw new Error('Producto o cantidad inválidos.');
                quantities.set(id, (quantities.get(id) || 0) + qty);
            }
            const getProduct = sqlite.prepare(`
                SELECT p.id, p.name, p.price, COALESCE(i.stock, 0) AS stock
                FROM products p LEFT JOIN inventory i ON i.product_id = p.id WHERE p.id = ?
            `);
            const lines = [];
            let total = 0;
            for (const [id, qty] of quantities) {
                const product = getProduct.get(id);
                if (!product) throw new Error('Uno de los productos ya no está disponible.');
                if (product.stock < qty) throw new Error(`No hay existencias suficientes de ${product.name}. Disponibles: ${product.stock}.`);
                const price = Math.round(Number(product.price));
                if (!Number.isSafeInteger(price) || price <= 0) throw new Error('El precio de un producto no es válido.');
                total += price * qty;
                lines.push({ ...product, quantity: qty, price });
            }
            if (!Number.isSafeInteger(total) || total <= 0) throw new Error('El total del pedido no es válido.');

            sqlite.prepare(`INSERT INTO customers(name, phone, address) VALUES (?, ?, ?)
                ON CONFLICT(phone) DO UPDATE SET name = excluded.name, address = excluded.address`).run(name, tel, delivery);
            const customer = sqlite.prepare('SELECT id FROM customers WHERE phone = ?').get(tel);
            const order = sqlite.prepare(`INSERT INTO orders(customer_id, status, total_amount)
                VALUES (?, 'Pendiente', 0)`).run(customer.id);
            const orderId = Number(order.lastInsertRowid);
            const addLine = sqlite.prepare(`INSERT INTO order_items(order_id, product_id, product_name, quantity, unit_price)
                VALUES (?, ?, ?, ?, ?)`);
            const reduceStock = sqlite.prepare(`UPDATE inventory SET stock = stock - ?, updated_at = CURRENT_TIMESTAMP WHERE product_id = ? AND stock >= ?`);
            for (const line of lines) {
                addLine.run(orderId, line.id, line.name, line.quantity, line.price);
                const result = reduceStock.run(line.quantity, line.id, line.quantity);
                if (result.changes !== 1) throw new Error(`No fue posible reservar las existencias de ${line.name}.`);
            }
            createNotification(orderId, 'pedido', `Se recibió el pedido #${orderId} de ${name}.`);
            return { orderId, total };
        });
        const result = createOrder();
        res.status(201).json({ success: true, orderId: result.orderId, total: result.total, message: 'Pedido registrado correctamente.' });
    } catch (error) {
        console.error('Error registrando pedido:', error);
        res.status(400).json({ success: false, message: error.message || 'No se pudo registrar el pedido.' });
    }
});

app.post('/api/products', requireAdmin, (req, res) => {
    try {
        const { name, price, image } = req.body || {};
        const amount = Number(price);
        const sku = typeof req.body?.sku === 'string' && req.body.sku.trim() ? req.body.sku.trim().toUpperCase() : null;
        if (typeof name !== 'string' || !name.trim() || name.trim().length > 150 || !Number.isSafeInteger(amount) || amount <= 0 ||
            (sku && !/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(sku)) ||
            !isValidHttpsImage(image))
            return res.status(400).json({ success: false, message: 'Datos inválidos: nombre, SKU, precio entero COP o URL HTTPS de imagen.' });
        const generatedSku = sku || `SKU-${Date.now().toString(36).toUpperCase()}-${require('crypto').randomBytes(3).toString('hex').toUpperCase()}`;
        const result = sqlite.prepare('INSERT INTO products(sku, name, price, image) VALUES (?, ?, ?, ?)').run(generatedSku, name.trim(), amount, image || '');
        sqlite.prepare('INSERT INTO inventory(product_id, stock) VALUES (?, 0)').run(Number(result.lastInsertRowid));
        res.status(201).json({ success: true, id: Number(result.lastInsertRowid) });
    } catch (error) {
        if (String(error.code || '').includes('CONSTRAINT')) return res.status(409).json({ success: false, message: 'El SKU ya está registrado.' });
        console.error('Error agregando producto:', error);
        res.status(500).json({ success: false, message: 'Error al agregar producto.' });
    }
});

app.put('/api/products/:id', requireAdmin, (req, res) => {
    try {
        const id = Number(req.params.id);
        const { name, price, image } = req.body || {};
        const amount = Number(price);
        const sku = typeof req.body?.sku === 'string' && req.body.sku.trim() ? req.body.sku.trim().toUpperCase() : null;
        if (!Number.isSafeInteger(id) || id <= 0 || typeof name !== 'string' || !name.trim() || name.trim().length > 150 ||
            !Number.isSafeInteger(amount) || amount <= 0 || (sku && !/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(sku)) ||
            !isValidHttpsImage(image))
            return res.status(400).json({ success: false, message: 'Datos del producto inválidos.' });
        const result = sku
            ? sqlite.prepare('UPDATE products SET sku = ?, name = ?, price = ?, image = ? WHERE id = ?').run(sku, name.trim(), amount, image || '', id)
            : sqlite.prepare('UPDATE products SET name = ?, price = ?, image = ? WHERE id = ?').run(name.trim(), amount, image || '', id);
        if (!result.changes) return res.status(404).json({ success: false, message: 'Producto no encontrado.' });
        res.json({ success: true });
    } catch (error) {
        if (String(error.code || '').includes('CONSTRAINT')) return res.status(409).json({ success: false, message: 'El SKU ya está registrado.' });
        console.error('Error editando producto:', error);
        res.status(500).json({ success: false, message: 'Error al editar producto.' });
    }
});

app.delete('/api/products/:id', requireAdmin, (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ success: false, message: 'ID inválido.' });
        const used = sqlite.prepare('SELECT COUNT(*) AS count FROM order_items WHERE product_id = ?').get(id).count;
        if (used) return res.status(409).json({ success: false, message: 'No se puede eliminar: el producto aparece en pedidos. Puedes dejar su stock en cero.' });
        const result = sqlite.prepare('DELETE FROM products WHERE id = ?').run(id);
        if (!result.changes) return res.status(404).json({ success: false, message: 'Producto no encontrado.' });
        res.json({ success: true });
    } catch (error) {
        console.error('Error eliminando producto:', error);
        res.status(500).json({ success: false, message: 'No se pudo eliminar el producto.' });
    }
});

// Ajustar existencias desde una herramienta de administración o cliente REST.
app.put('/api/inventory/:productId', requireAdmin, (req, res) => {
    const id = Number(req.params.productId);
    const stock = Number(req.body?.stock);
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(stock) || stock < 0 || stock > 100000)
        return res.status(400).json({ success: false, message: 'ID o cantidad de stock inválidos.' });
    const exists = sqlite.prepare('SELECT id FROM products WHERE id = ?').get(id);
    if (!exists) return res.status(404).json({ success: false, message: 'Producto no encontrado.' });
    sqlite.prepare(`INSERT INTO inventory(product_id, stock) VALUES (?, ?)
        ON CONFLICT(product_id) DO UPDATE SET stock = excluded.stock, updated_at = CURRENT_TIMESTAMP`).run(id, stock);
    res.json({ success: true, productId: id, stock });
});

// Flujo permitido: Pendiente -> Pagado -> Enviado -> Entregado.
// Un pedido pendiente puede cancelarse; al cancelarlo se devuelve el inventario.
const allowedOrderTransitions = {
    'Pendiente': ['Pagado', 'Cancelado'],
    'Pagado': ['Enviado'],
    'Enviado': ['Entregado'],
    'Entregado': [],
    'Cancelado': []
};
app.patch('/api/orders/:id/status', requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const nextStatus = req.body?.status;
    if (!Number.isSafeInteger(id) || id <= 0 || typeof nextStatus !== 'string')
        return res.status(400).json({ success: false, message: 'ID o estado inválidos.' });

    try {
        if (useSupabaseOrders) {
            if (!supabase) {
                return res.status(503).json({ success: false, message: 'Supabase está activado para pedidos, pero faltan las variables de conexión.' });
            }
            const { data, error } = await supabase.rpc('zm_change_order_status', {
                p_order_id: id,
                p_next_status: nextStatus
            });
            if (error) {
                console.error('Error cambiando estado en Supabase:', error.message);
                const status = error.code === 'P0002' ? 404 : 409;
                return res.status(status).json({ success: false, message: error.message || 'No se pudo actualizar el estado del pedido.' });
            }
            const result = typeof data === 'string' ? JSON.parse(data) : data;
            return res.json({ success: true, status: result.status || nextStatus });
        }

        const updateStatus = sqlite.transaction(() => {
            const order = sqlite.prepare('SELECT id, status FROM orders WHERE id = ?').get(id);
            if (!order) return { notFound: true };
            const allowed = allowedOrderTransitions[order.status] || [];
            if (!allowed.includes(nextStatus)) return { conflict: true, currentStatus: order.status };
            if (nextStatus === 'Pagado') {
                const approvedPayment = sqlite.prepare("SELECT id FROM payments WHERE order_id = ? AND status = 'Aprobado'").get(id);
                if (!approvedPayment) return { paymentRequired: true, currentStatus: order.status };
            }

            if (nextStatus === 'Cancelado') {
                const lines = sqlite.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ? AND product_id IS NOT NULL').all(id);
                const restore = sqlite.prepare(`UPDATE inventory SET stock = stock + ?, updated_at = CURRENT_TIMESTAMP WHERE product_id = ?`);
                for (const line of lines) restore.run(line.quantity, line.product_id);
            }
            sqlite.prepare('UPDATE orders SET status = ? WHERE id = ?').run(nextStatus, id);
            createNotification(id, 'estado', `El pedido #${id} cambió al estado ${nextStatus}.`);
            return { success: true };
        });

        const result = updateStatus();
        if (result.notFound) return res.status(404).json({ success: false, message: 'Pedido no encontrado.' });
        if (result.conflict) return res.status(409).json({ success: false, message: `No se permite pasar de ${result.currentStatus} a ${nextStatus}.` });
        if (result.paymentRequired) return res.status(409).json({ success: false, message: 'Registra y aprueba un pago antes de marcar el pedido como pagado.' });
        return res.json({ success: true, status: nextStatus });
    } catch (error) {
        console.error('Error actualizando estado del pedido:', error);
        return res.status(500).json({ success: false, message: 'No se pudo actualizar el estado del pedido.' });
    }
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

function startServer() {
    try {
        if (isProduction && (!process.env.ADMIN_USER || !process.env.ADMIN_PASSWORD_HASH)) {
            throw new Error("En producción debes configurar ADMIN_USER y ADMIN_PASSWORD_HASH.");
        }
        if (isProduction) {
            console.warn("AVISO: express-session usa MemoryStore por defecto. Antes de producción configura un almacén persistente compartido.");
        }
        initDB();
        return app.listen(PORT, () => console.log(`Zona-Movil funcionando en http://localhost:${PORT}`));
    } catch (error) {
        console.error('Error al iniciar el servidor:', error);
        process.exit(1);
    }
}

if (require.main === module) startServer();
module.exports = { app, startServer };
