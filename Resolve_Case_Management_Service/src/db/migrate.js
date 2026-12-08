require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const { pool } = require("./pool");

const MIGRATIONS_DIR = path.join(__dirname, "..", "..", "migrations");

async function runMigrations(db = pool) {
    await db.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            filename TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    `);

    for (const filename of fs.readdirSync(MIGRATIONS_DIR)
        .filter((name) => /^\d+_[a-z0-9_]+\.sql$/i.test(name))
        .sort()) {
        const applied = await db.query(
            "SELECT 1 FROM schema_migrations WHERE filename = $1",
            [filename]
        );
        if (applied.rowCount) {
            continue;
        }

        const client = await db.connect();
        try {
            await client.query("BEGIN");
            await client.query(fs.readFileSync(path.join(MIGRATIONS_DIR, filename), "utf8"));
            await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [filename]);
            await client.query("COMMIT");
            console.log(`Applied Case Management migration ${filename}`);
        } catch (error) {
            await client.query("ROLLBACK");
            throw error;
        } finally {
            client.release();
        }
    }
}

if (require.main === module) {
    runMigrations()
        .then(() => pool.end())
        .catch(async (error) => {
            console.error("Case Management migration failed", error);
            await pool.end();
            process.exitCode = 1;
        });
}

module.exports = { runMigrations };
