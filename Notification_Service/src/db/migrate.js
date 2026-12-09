const fs = require("node:fs");
const path = require("node:path");

const migrationsDirectory = path.join(__dirname, "..", "..", "migrations");

async function runMigrations(db) {
    await db.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            filename TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    `);

    const filenames = fs.readdirSync(migrationsDirectory)
        .filter((name) => /^\d+_[a-z0-9_]+\.sql$/i.test(name))
        .sort();
    for (const filename of filenames) {
        const applied = await db.query(
            "SELECT 1 FROM schema_migrations WHERE filename = $1",
            [filename]
        );
        if (applied.rowCount) continue;

        const client = await db.connect();
        try {
            await client.query("BEGIN");
            await client.query(fs.readFileSync(path.join(migrationsDirectory, filename), "utf8"));
            await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [filename]);
            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK");
            throw error;
        } finally {
            client.release();
        }
    }
}

module.exports = { runMigrations };
