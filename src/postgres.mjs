import pg from "pg";
import fs from "node:fs";
import "./config.mjs";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is missing");
}

export const pool = new Pool({
    connectionString: process.env.DATABASE_URL,

    ssl: {
        ca: fs.readFileSync(
            new URL("../certs/supabase.crt", import.meta.url),
            "utf8"
        ),
        rejectUnauthorized: true
    },

    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
});

export async function query(sql, params = []) {
    return pool.query(sql, params);
}

pool.on("error", (error) => {
    console.error("PostgreSQL pool error:", error.message);
});