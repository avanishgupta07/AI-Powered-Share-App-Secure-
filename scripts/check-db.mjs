import { pool, query } from "../src/postgres.mjs";

try {
    const result = await query(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'quicksend'
        ORDER BY table_name
    `);

    console.log("PostgreSQL connected successfully!");
    console.table(result.rows);

} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
} finally {
    await pool.end();
}