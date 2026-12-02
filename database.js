const SQLite = require("better-sqlite3");
const path = require("path");

const databasePath = process.env.DATABASE_PATH || path.join(__dirname, "zona-movil.db");
const sqlite = new SQLite(databasePath);
sqlite.pragma("foreign_keys = ON");
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("busy_timeout = 5000");

function columns(table) {
    return sqlite.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
}
function hasColumn(table, column) {
    return columns(table).includes(column);
}
function addColumn(table, definition, column) {
    if (!hasColumn(table, column)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
}

function createDerivedTriggers() {
    sqlite.exec(`
        DROP TRIGGER IF EXISTS trg_order_items_total_insert;
        DROP TRIGGER IF EXISTS trg_order_items_total_update;
        DROP TRIGGER IF EXISTS trg_order_items_total_delete;
        CREATE TRIGGER trg_order_items_total_insert
        AFTER INSERT ON order_items
        BEGIN
            UPDATE orders SET total_amount = (
                SELECT COALESCE(SUM(quantity * unit_price), 0)
                FROM order_items WHERE order_id = NEW.order_id
            ) WHERE id = NEW.order_id;
        END;
        CREATE TRIGGER trg_order_items_total_update
        AFTER UPDATE OF order_id, quantity, unit_price ON order_items
        BEGIN
            UPDATE orders SET total_amount = (
                SELECT COALESCE(SUM(quantity * unit_price), 0)
                FROM order_items WHERE order_id = NEW.order_id
            ) WHERE id = NEW.order_id;
            UPDATE orders SET total_amount = (
                SELECT COALESCE(SUM(quantity * unit_price), 0)
                FROM order_items WHERE order_id = OLD.order_id
            ) WHERE id = OLD.order_id AND OLD.order_id <> NEW.order_id;
        END;
        CREATE TRIGGER trg_order_items_total_delete
        AFTER DELETE ON order_items
        BEGIN
            UPDATE orders SET total_amount = (
                SELECT COALESCE(SUM(quantity * unit_price), 0)
                FROM order_items WHERE order_id = OLD.order_id
            ) WHERE id = OLD.order_id;
        END;
        DROP TRIGGER IF EXISTS trg_payments_method_insert;
        DROP TRIGGER IF EXISTS trg_payments_method_update;
        CREATE TRIGGER trg_payments_method_insert
        BEFORE INSERT ON payments
        WHEN NEW.method NOT IN ('Efectivo', 'Transferencia', 'Tarjeta', 'Otro')
        BEGIN
            SELECT RAISE(ABORT, 'Método de pago inválido');
        END;
        CREATE TRIGGER trg_payments_method_update
        BEFORE UPDATE OF method ON payments
        WHEN NEW.method NOT IN ('Efectivo', 'Transferencia', 'Tarjeta', 'Otro')
        BEGIN
            SELECT RAISE(ABORT, 'Método de pago inválido');
        END;
    `);
}

function migrateLegacySchema() {
    const productNeedsRebuild = columns("products").some(c => c === "price") &&
        !/INT/i.test(sqlite.prepare("PRAGMA table_info(products)").all().find(c => c.name === "price").type);
    const orderNeedsRebuild = hasColumn("orders", "customer_name") || hasColumn("orders", "total");
    const itemNeedsRebuild = hasColumn("order_items", "price");

    if (!productNeedsRebuild && !orderNeedsRebuild && !itemNeedsRebuild) return;

    // La migración se hace con FK temporalmente desactivadas para reconstruir tablas
    // padre sin borrar pagos, inventario ni relaciones históricas.
    sqlite.pragma("foreign_keys = OFF");
    try {
        sqlite.transaction(() => {
            if (productNeedsRebuild) {
                sqlite.exec(`
                    DROP TABLE IF EXISTS products_new;
                    CREATE TABLE products_new (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        name TEXT NOT NULL CHECK(length(trim(name)) > 0),
                        sku TEXT,
                        price INTEGER NOT NULL CHECK(price > 0),
                        image TEXT,
                        created_at TEXT DEFAULT CURRENT_TIMESTAMP
                    );
                    INSERT INTO products_new(id, name, sku, price, image, created_at)
                    SELECT id, name, sku, CAST(ROUND(price) AS INTEGER), image, created_at FROM products;
                    DROP TABLE products;
                    ALTER TABLE products_new RENAME TO products;
                `);
            }

            if (orderNeedsRebuild) {
                sqlite.exec(`
                    DROP TABLE IF EXISTS orders_new;
                    CREATE TABLE orders_new (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        customer_id INTEGER REFERENCES customers(id) ON UPDATE CASCADE ON DELETE SET NULL,
                        status TEXT NOT NULL DEFAULT 'Pendiente'
                            CHECK(status IN ('Pendiente','Pagado','Enviado','Entregado','Cancelado')),
                        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                        total_amount INTEGER NOT NULL DEFAULT 0 CHECK(total_amount >= 0)
                    );
                    INSERT INTO orders_new(id, customer_id, status, created_at, total_amount)
                    SELECT id,
                           CASE WHEN customer_id IS NOT NULL AND EXISTS
                               (SELECT 1 FROM customers c WHERE c.id = orders.customer_id)
                               THEN customer_id ELSE NULL END,
                           CASE WHEN status IN ('Pendiente','Pagado','Enviado','Entregado','Cancelado')
                               THEN status ELSE 'Pendiente' END,
                           created_at,
                           CAST(ROUND(COALESCE(total_amount, total, 0)) AS INTEGER)
                    FROM orders;
                    DROP TABLE orders;
                    ALTER TABLE orders_new RENAME TO orders;
                `);
            }

            if (itemNeedsRebuild) {
                sqlite.exec(`
                    DROP TABLE IF EXISTS order_items_new;
                    CREATE TABLE order_items_new (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        order_id INTEGER NOT NULL REFERENCES orders(id) ON UPDATE CASCADE ON DELETE CASCADE,
                        product_id INTEGER REFERENCES products(id) ON UPDATE CASCADE ON DELETE SET NULL,
                        product_name TEXT NOT NULL CHECK(length(trim(product_name)) > 0),
                        quantity INTEGER NOT NULL CHECK(quantity > 0),
                        unit_price INTEGER NOT NULL CHECK(unit_price > 0)
                    );
                    INSERT INTO order_items_new(id, order_id, product_id, product_name, quantity, unit_price)
                    SELECT oi.id, oi.order_id,
                           CASE WHEN oi.product_id IS NOT NULL AND EXISTS
                               (SELECT 1 FROM products p WHERE p.id = oi.product_id)
                               THEN oi.product_id ELSE NULL END,
                           COALESCE(NULLIF(trim(oi.product_name), ''), 'Producto histórico'),
                           oi.quantity,
                           CAST(ROUND(COALESCE(oi.unit_price, oi.price, 1)) AS INTEGER)
                    FROM order_items oi
                    WHERE EXISTS (SELECT 1 FROM orders o WHERE o.id = oi.order_id);
                    DROP TABLE order_items;
                    ALTER TABLE order_items_new RENAME TO order_items;
                `);
            }
        })();
    } finally {
        sqlite.pragma("foreign_keys = ON");
    }

    const violations = sqlite.pragma("foreign_key_check");
    if (violations.length) {
        throw new Error(`La migración detectó relaciones inválidas: ${JSON.stringify(violations.slice(0, 5))}`);
    }
}

function initDB() {
    sqlite.exec(`
        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL CHECK(length(trim(name)) > 0),
            sku TEXT,
            price INTEGER NOT NULL CHECK(price > 0),
            image TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL CHECK(length(trim(name)) > 0),
            phone TEXT NOT NULL UNIQUE,
            address TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_id INTEGER REFERENCES customers(id) ON UPDATE CASCADE ON DELETE SET NULL,
            status TEXT NOT NULL DEFAULT 'Pendiente'
                CHECK(status IN ('Pendiente','Pagado','Enviado','Entregado','Cancelado')),
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            total_amount INTEGER NOT NULL DEFAULT 0 CHECK(total_amount >= 0)
        );
        CREATE TABLE IF NOT EXISTS order_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER NOT NULL REFERENCES orders(id) ON UPDATE CASCADE ON DELETE CASCADE,
            product_id INTEGER REFERENCES products(id) ON UPDATE CASCADE ON DELETE SET NULL,
            product_name TEXT NOT NULL CHECK(length(trim(product_name)) > 0),
            quantity INTEGER NOT NULL CHECK(quantity > 0),
            unit_price INTEGER NOT NULL CHECK(unit_price > 0)
        );
        CREATE TABLE IF NOT EXISTS inventory (
            product_id INTEGER PRIMARY KEY REFERENCES products(id) ON UPDATE CASCADE ON DELETE CASCADE,
            stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER NOT NULL REFERENCES orders(id) ON UPDATE CASCADE ON DELETE CASCADE,
            method TEXT NOT NULL CHECK(method IN ('Efectivo','Transferencia','Tarjeta','Otro')),
            reference TEXT,
            amount INTEGER NOT NULL CHECK(amount > 0),
            status TEXT NOT NULL DEFAULT 'Pendiente' CHECK(status IN ('Pendiente','Aprobado','Rechazado')),
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER REFERENCES orders(id) ON UPDATE CASCADE ON DELETE CASCADE,
            type TEXT NOT NULL CHECK(type IN ('pedido','pago','estado')),
            message TEXT NOT NULL CHECK(length(trim(message)) > 0),
            read_at TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
    `);

    // Migraciones aditivas previas: preservan clientes y relaciones de instalaciones anteriores.
    addColumn('products', 'sku TEXT', 'sku');
    addColumn('customers', 'email TEXT', 'email');
    addColumn('customers', 'password_hash TEXT', 'password_hash');
    addColumn('orders', 'customer_id INTEGER REFERENCES customers(id)', 'customer_id');
    addColumn('order_items', 'product_id INTEGER REFERENCES products(id) ON DELETE SET NULL', 'product_id');
    addColumn('orders', 'total_amount INTEGER CHECK(total_amount IS NULL OR total_amount >= 0)', 'total_amount');
    addColumn('order_items', 'unit_price INTEGER CHECK(unit_price IS NULL OR unit_price > 0)', 'unit_price');

    // Copia los datos antiguos de cliente a customers antes de retirar los campos repetidos de orders.
    if (hasColumn('orders', 'customer_name')) {
        const legacy = sqlite.prepare(`
            SELECT DISTINCT trim(customer_name) AS name, trim(phone) AS phone, trim(address) AS address
            FROM orders WHERE trim(COALESCE(phone, '')) <> ''
        `).all();
        const insert = sqlite.prepare(`
            INSERT INTO customers(name, phone, address) VALUES (?, ?, ?)
            ON CONFLICT(phone) DO NOTHING
        `);
        const find = sqlite.prepare('SELECT id FROM customers WHERE phone = ?');
        const link = sqlite.prepare('UPDATE orders SET customer_id = ? WHERE phone = ? AND customer_id IS NULL');
        sqlite.transaction(() => {
            for (const c of legacy) {
                insert.run(c.name || 'Cliente', c.phone, c.address || '');
                const row = find.get(c.phone);
                if (row) link.run(row.id, c.phone);
            }
        })();
    }

    migrateLegacySchema();

    // SKU único: completa productos históricos sin SKU y evita duplicados futuros.
    const productsWithoutSku = sqlite.prepare("SELECT id FROM products WHERE sku IS NULL OR trim(sku) = '' ORDER BY id").all();
    const assignSku = sqlite.prepare('UPDATE products SET sku = ? WHERE id = ?');
    sqlite.transaction(() => { for (const product of productsWithoutSku) assignSku.run(`SKU-${String(product.id).padStart(6, '0')}`, product.id); })();

    sqlite.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_products_sku_unique ON products(sku COLLATE NOCASE);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_email_unique
            ON customers(email COLLATE NOCASE) WHERE email IS NOT NULL AND trim(email) <> '';
        CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
        CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON order_items(product_id);
        CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments(order_id);
        CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);\n        CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at);
        INSERT OR IGNORE INTO inventory(product_id, stock) SELECT id, 0 FROM products;
    `);

    createDerivedTriggers();

    // Recalcula totales desde los snapshots históricos de cada línea.
    sqlite.exec(`
        UPDATE orders
        SET total_amount = (
            SELECT COALESCE(SUM(quantity * unit_price), 0)
            FROM order_items WHERE order_id = orders.id
        );
    `);

    const violations = sqlite.pragma("foreign_key_check");
    if (violations.length) {
        throw new Error(`La base de datos tiene relaciones inválidas: ${JSON.stringify(violations.slice(0, 5))}`);
    }
    console.log('Base de datos SQLite lista. Esquema normalizado y migración compatible aplicada.');
}

module.exports = { sqlite, initDB };
