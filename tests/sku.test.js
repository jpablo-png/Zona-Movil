const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zona-sku-'));
process.env.DATABASE_PATH = path.join(dir, 'sku.db');
const { sqlite, initDB } = require('../database');

test('los productos reciben SKU y la base de datos impide duplicados', () => {
  initDB();
  const product = sqlite.prepare('INSERT INTO products(sku, name, price) VALUES (?, ?, ?)').run('SKU-TEST-001', 'Producto SKU', 1000);
  assert.equal(sqlite.prepare('SELECT sku FROM products WHERE id = ?').get(Number(product.lastInsertRowid)).sku, 'SKU-TEST-001');
  assert.throws(() => sqlite.prepare('INSERT INTO products(sku, name, price) VALUES (?, ?, ?)').run('SKU-TEST-001', 'Duplicado', 2000), /UNIQUE constraint failed/);
});
