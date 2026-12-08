require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const pool = require("../src/db/pool");

const migrationsDirectory = path.join(__dirname, "..", "migrations");
const migrationPattern = /^\d{3}_[a-z0-9_]+\.sql$/i;

async function runMigrations() {
    const client = await pool.connect();
    try {
        await client.query("SELECT pg_advisory_lock(803028221)");
        await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                filename TEXT PRIMARY KEY,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
        `);

        const files = fs.readdirSync(migrationsDirectory)
            .filter((filename) => migrationPattern.test(filename))
            .sort();

        for (const filename of files) {
            const alreadyApplied = await client.query(
                "SELECT 1 FROM schema_migrations WHERE filename = $1",
                [filename]
            );
            if (alreadyApplied.rowCount) continue;

            await client.query("BEGIN");
            try {
                const sql = fs.readFileSync(path.join(migrationsDirectory, filename), "utf8");
                await client.query(sql);
                await client.query(
                    "INSERT INTO schema_migrations (filename) VALUES ($1)",
                    [filename]
                );
                await client.query("COMMIT");
                console.log(`Applied Document Service migration ${filename}`);
            } catch (error) {
                await client.query("ROLLBACK");
                throw error;
            }
        }
    } finally {
        await client.query("SELECT pg_advisory_unlock(803028221)");
        client.release();
    }
}

if (require.main === module) {
    runMigrations()
        .then(() => pool.end())
        .catch(async (error) => {
            console.error("Document Service migration failed:", error.message);
            await pool.end();
            process.exitCode = 1;
        });
}

module.exports = { runMigrations };
