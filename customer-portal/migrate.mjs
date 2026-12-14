import { readFile } from 'node:fs/promises';
import pg from 'pg';
const connectionString = process.env.CUSTOMER_DATABASE_URL;
if (!connectionString || connectionString === process.env.DATABASE_URL) throw Error('Use a dedicated customer database.');
const client = new pg.Client({ connectionString });
await client.connect();
try {
  await client.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  console.log('Customer schema ready.');
} finally { await client.end(); }
