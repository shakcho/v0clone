import 'dotenv/config';
import { Client } from 'pg';
import { readdir, readFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.error('Error: DATABASE_URL environment variable is required');
  process.exit(1);
}

interface Migration {
  id: number;
  name: string;
  hash: string;
  executed_at: Date;
}

async function ensureMigrationsTable(client: Client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS migrations (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL UNIQUE,
      hash VARCHAR(64) NOT NULL,
      executed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `);
}

async function getExecutedMigrations(client: Client): Promise<Migration[]> {
  const result = await client.query<Migration>(
    'SELECT * FROM migrations ORDER BY id ASC'
  );
  return result.rows;
}

async function getMigrationFiles(migrationsPath: string): Promise<string[]> {
  const files = await readdir(migrationsPath);
  return files
    .filter(f => f.endsWith('.sql') && !f.endsWith('.down.sql'))
    .sort((a, b) => {
      const numA = parseInt(a.split('_')[0]);
      const numB = parseInt(b.split('_')[0]);
      return numA - numB;
    });
}

function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 16);
}

async function runMigrations() {
  const client = new Client({ connectionString });

  try {
    await client.connect();
    await ensureMigrationsTable(client);

    console.log('🔄 Running migrations...');

    const migrationsPath = join(__dirname, 'migrations');
    const migrationFiles = await getMigrationFiles(migrationsPath);
    const executedMigrations = await getExecutedMigrations(client);
    const executedNames = new Set(executedMigrations.map(m => m.name));

    let migrationsRun = 0;

    for (const file of migrationFiles) {
      const name = file.replace('.sql', '');
      
      if (executedNames.has(name)) {
        continue;
      }

      const filePath = join(migrationsPath, file);
      const content = await readFile(filePath, 'utf-8');
      const hash = hashContent(content);

      console.log(`  ⏳ Running: ${name}`);

      await client.query('BEGIN');
      try {
        await client.query(content);
        await client.query(
          'INSERT INTO migrations (name, hash) VALUES ($1, $2)',
          [name, hash]
        );
        await client.query('COMMIT');
        console.log(`  ✅ Completed: ${name}`);
        migrationsRun++;
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration '${name}' failed: ${(error as Error).message}`);
      }
    }

    if (migrationsRun === 0) {
      console.log('✅ No pending migrations');
    } else {
      console.log(`✅ ${migrationsRun} migration(s) completed successfully`);
    }
  } catch (error) {
    console.error('❌ Migration failed:', (error as Error).message);
    process.exit(1);
  } finally {
    await client.end();
  }
}

runMigrations();
