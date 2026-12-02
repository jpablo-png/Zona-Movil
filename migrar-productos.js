require("dotenv").config();

const SQLite = require("better-sqlite3");
const { Pool } = require("pg");

const sqlite = new SQLite("./zona-movil.db");

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
});

async function migrarProductos() {
    const client = await pool.connect();

    try {
        const productos = sqlite.prepare(
            "SELECT id, name, price, image, created_at FROM products"
        ).all();

        await client.query("BEGIN");

        for (const producto of productos) {
            await client.query(`
                INSERT INTO products (id, name, price, image, created_at)
                VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (id) DO NOTHING
            `, [
                producto.id,
                producto.name,
                producto.price,
                producto.image,
                producto.created_at
            ]);
        }

        await client.query(`
            SELECT setval(
                'products_id_seq',
                COALESCE((SELECT MAX(id) FROM products), 1),
                EXISTS (SELECT 1 FROM products)
            )
        `);

        await client.query("COMMIT");

        console.log(`${productos.length} productos procesados correctamente.`);
    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Error al importar:", error);
    } finally {
        client.release();
        await pool.end();
        sqlite.close();
    }
}

migrarProductos();