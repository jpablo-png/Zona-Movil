require("dotenv").config();
const { supabase, isSupabaseConfigured } = require("../supabase-client");

async function main() {
    if (!isSupabaseConfigured || !supabase) {
        throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el archivo .env.");
    }

    const { data, error } = await supabase
        .from("products")
        .select("id, sku, name")
        .limit(5);

    if (error) throw error;
    console.log("CONEXIÓN SUPABASE CORRECTA.");
    console.log(`Productos consultados: ${(data || []).length}`);
}

main().catch(error => {
    console.error("ERROR DE CONEXIÓN SUPABASE:", error.message);
    process.exitCode = 1;
});
