'use strict';

// Migración idempotente SQLite -> Supabase REST (requiere Node.js 18+).
// Por seguridad, el modo de escritura exige --apply. No elimina datos de SQLite.
require('dotenv').config();
const path = require('node:path');
const SQLite = require('better-sqlite3');

const TABLES = [
  { name: 'customers', key: 'id', columns: ['id','name','email','password_hash','phone','address','created_at'] },
  { name: 'products', key: 'id', columns: ['id','sku','name','price','image','created_at'] },
  { name: 'inventory', key: 'product_id', columns: ['product_id','stock','updated_at'] },
  { name: 'orders', key: 'id', columns: ['id','customer_id','status','created_at','total_amount'] },
  { name: 'order_items', key: 'id', columns: ['id','order_id','product_id','product_name','quantity','unit_price'] },
  { name: 'payments', key: 'id', columns: ['id','order_id','method','reference','amount','status','created_at'] },
  { name: 'notifications', key: 'id', columns: ['id','order_id','type','message','read_at','created_at'] }
];
const BATCH_SIZE = 100;
const apply = process.argv.includes('--apply');
const dbPath = path.resolve(process.env.DATABASE_PATH || path.join(__dirname, '..', 'zona-movil.db'));
const baseUrl = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function fail(message) { console.error(`\nERROR: ${message}`); process.exitCode = 1; }
function assertEnv() {
  if (!baseUrl || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(baseUrl)) throw new Error('Configura SUPABASE_URL con la URL HTTPS del proyecto Supabase.');
  if (!serviceKey || serviceKey.length < 30) throw new Error('Configura SUPABASE_SERVICE_ROLE_KEY en .env. Nunca la pongas en el frontend ni la compartas.');
}
async function request(table, method, body, key) {
  const url = new URL(`${baseUrl}/rest/v1/${table}`);
  if (method === 'POST') url.searchParams.set('on_conflict', key);
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json'
  };
  if (method === 'POST') headers.Prefer = 'resolution=merge-duplicates,return=minimal';
  const response = await fetch(url, { method, headers, body: method === 'POST' ? JSON.stringify(body) : undefined });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1200);
    throw new Error(`${table}: Supabase respondió ${response.status}: ${detail}`);
  }
  return response;
}
async function countRemote(table) {
  const response = await fetch(`${baseUrl}/rest/v1/${table}?select=*`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'count=exact', Range: '0-0' }
  });
  if (!response.ok) throw new Error(`No se pudo verificar ${table}: ${response.status} ${(await response.text()).slice(0,500)}`);
  const range = response.headers.get('content-range') || '';
  const match = range.match(/\/(\d+)$/);
  return match ? Number(match[1]) : null;
}
async function main() {
  assertEnv();
  const sqlite = new SQLite(dbPath, { readonly: true, fileMustExist: true });
  try {
    const violations = sqlite.pragma('foreign_key_check');
    if (violations.length) throw new Error(`SQLite tiene claves foráneas inválidas: ${JSON.stringify(violations.slice(0,5))}`);
    const snapshots = TABLES.map(t => {
      const available = new Set(sqlite.prepare(`PRAGMA table_info(${t.name})`).all().map(c => c.name));
      const missing = t.columns.filter(c => !available.has(c));
      if (missing.length) throw new Error(`La tabla SQLite ${t.name} no tiene columnas requeridas: ${missing.join(', ')}`);
      const rows = sqlite.prepare(`SELECT ${t.columns.join(', ')} FROM ${t.name} ORDER BY ${t.key}`).all();
      return { ...t, rows };
    });
    console.log(`Base local: ${dbPath}`);
    console.log(apply ? 'MODO: APLICAR (se escribirán datos en Supabase).' : 'MODO: SIMULACIÓN (no se modificará Supabase).');
    for (const t of snapshots) console.log(`  ${t.name}: ${t.rows.length} registros`);
    if (!apply) {
      console.log('\nSimulación terminada. Revisa los conteos y ejecuta npm run migrate:supabase:apply para migrar.');
      return;
    }
    for (const t of snapshots) {
      for (let i = 0; i < t.rows.length; i += BATCH_SIZE) {
        await request(t.name, 'POST', t.rows.slice(i, i + BATCH_SIZE), t.key);
      }
      console.log(`OK ${t.name}: ${t.rows.length} registros enviados`);
    }
    console.log('\nVerificación de conteos en Supabase:');
    for (const t of snapshots) {
      const remote = await countRemote(t.name);
      console.log(`  ${t.name}: local=${t.rows.length}, Supabase=${remote === null ? 'no disponible' : remote}`);
      if (remote !== null && remote < t.rows.length) throw new Error(`El conteo de ${t.name} en Supabase es menor que el local. Revisa la migración antes de continuar.`);
    }
    console.log('\nMigración enviada. SQLite no se modificó. Revisa los conteos y los datos desde Table Editor.');
    console.log('IMPORTANTE: antes de crear nuevos registros, ejecuta el SQL de sincronización de secuencias incluido en docs/migracion-supabase.md.');
  } finally { sqlite.close(); }
}
main().catch(err => fail(err.message));
