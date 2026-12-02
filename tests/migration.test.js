const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SQLite = require('better-sqlite3');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zona-movil-migration-'));
const dbPath = path.join(tempDir, 'legacy.db');
process.env.DATABASE_PATH = dbPath;

test('migra el esquema heredado a relaciones normalizadas sin perder pedidos ni pagos', () => {
  const legacy = new SQLite(dbPath);
  legacy.pragma('foreign_keys = ON');
  legacy.exec(`
    CREATE TABLE products (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
      price REAL NOT NULL, image TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE, address TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT, customer_name TEXT NOT NULL,
      phone TEXT NOT NULL, address TEXT NOT NULL, total REAL NOT NULL,
      status TEXT DEFAULT 'Pendiente', created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      customer_id INTEGER, total_amount INTEGER
    );
    CREATE TABLE order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL,
      product_name TEXT NOT NULL, quantity INTEGER NOT NULL,
      price REAL NOT NULL, product_id INTEGER, unit_price INTEGER
    );
    CREATE TABLE inventory (
      product_id INTEGER PRIMARY KEY, stock INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL,
      method TEXT NOT NULL, reference TEXT, amount INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pendiente', created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);
  legacy.prepare('INSERT INTO products(id,name,price,image) VALUES (1,?,?,?)').run('Equipo histórico', 125000.4, '');
  legacy.prepare('INSERT INTO customers(id,name,phone,address) VALUES (1,?,?,?)').run('Cliente histórico', '3001234567', 'Dirección histórica');
  legacy.prepare(`INSERT INTO orders(id,customer_name,phone,address,total,status,customer_id,total_amount)
    VALUES (1,?,?,?,?, 'Pendiente',1,250001)`).run('Cliente histórico','3001234567','Dirección histórica',250000.8);
  legacy.prepare(`INSERT INTO order_items(id,order_id,product_name,quantity,price,product_id,unit_price)
    VALUES (1,1,'Equipo histórico',2,125000.4,1,125000)`).run();
  legacy.prepare('INSERT INTO inventory(product_id,stock) VALUES (1,4)').run();
  legacy.prepare('INSERT INTO payments(order_id,method,reference,amount,status) VALUES (1,?,?,? ,?)')
    .run('Transferencia','REF-OLD',250000,'Aprobado');
  legacy.close();

  const { sqlite, initDB } = require('../database');
  initDB();

  const orderColumns = sqlite.prepare('PRAGMA table_info(orders)').all().map(c => c.name);
  const itemColumns = sqlite.prepare('PRAGMA table_info(order_items)').all().map(c => c.name);
  const productPrice = sqlite.prepare('PRAGMA table_info(products)').all().find(c => c.name === 'price');
  assert.equal(orderColumns.includes('customer_name'), false);
  assert.equal(orderColumns.includes('phone'), false);
  assert.equal(orderColumns.includes('address'), false);
  assert.equal(orderColumns.includes('total'), false);
  assert.equal(itemColumns.includes('price'), false);
  assert.equal(productPrice.type.toUpperCase(), 'INTEGER');
  assert.equal(sqlite.prepare('SELECT total_amount FROM orders WHERE id=1').get().total_amount, 250000);
  assert.equal(sqlite.prepare('SELECT unit_price, product_name FROM order_items WHERE id=1').get().unit_price, 125000);
  assert.equal(sqlite.prepare('SELECT stock FROM inventory WHERE product_id=1').get().stock, 4);
  assert.equal(sqlite.prepare('SELECT amount,status FROM payments WHERE id=1').get().amount, 250000);
  assert.equal(sqlite.prepare('SELECT customer_id FROM orders WHERE id=1').get().customer_id, 1);
  assert.deepEqual(sqlite.pragma('foreign_key_check'), []);
  sqlite.close();
});
