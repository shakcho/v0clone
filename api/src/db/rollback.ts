import 'dotenv/config';
import { Client } from 'pg';
import { readdir, readFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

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

async function getExecutedMigrations(client: Client): Promise<Migration[]> {
  const result = await client.query<Migration>(
    'SELECT * FROM migrations ORDER BY id DESC'
  );
  return result.rows;
}

async function rollback(steps: number = 1) {
  const client = new Client({ connectionString });

  try {
    await client.connect();

    // Check if migrations table exists
    const tableCheck = await client.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_name = 'migrations'
      )
    `);

    if (!tableCheck.rows[0].exists) {
      console.log('No migrations table found. Nothing to rollback.');
      return;
    }

    const executedMigrations = await getExecutedMigrations(client);

    if (executedMigrations.length === 0) {
      console.log('No migrations to rollback.');
      return;
    }

    const migrationsToRollback = executedMigrations.slice(0, steps);
    const migrationsPath = join(__dirname, 'migrations');
    const migrationFiles = await readdir(migrationsPath);

    console.log(`🔄 Rolling back ${migrationsToRollback.length} migration(s)...`);

    for (const migration of migrationsToRollback) {
      // Find the down migration file
      const downFile = migrationFiles.find(f => 
        f.startsWith(migration.name.split('_')[0] + '_') && f.endsWith('.down.sql')
      );

      if (!downFile) {
        console.error(`❌ No down migration found for: ${migration.name}`);
        console.error(`   Expected file: ${migration.name}.down.sql`);
        process.exit(1);
      }

      const downPath = join(migrationsPath, downFile);
      const content = await readFile(downPath, 'utf-8');

      console.log(`  ⏳ Rolling back: ${migration.name}`);

      await client.query('BEGIN');
      try {
        await client.query(content);
        await client.query('DELETE FROM migrations WHERE id = $1', [migration.id]);
        await client.query('COMMIT');
        console.log(`  ✅ Rolled back: ${migration.name}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Rollback of '${migration.name}' failed: ${(error as Error).message}`);
      }
    }

    console.log('✅ Rollback completed successfully');
  } catch (error) {
    console.error('❌ Rollback failed:', (error as Error).message);
    process.exit(1);
  } finally {
    await client.end();
  }
}

// Get number of steps from command line argument
const steps = parseInt(process.argv[2] || '1', 10);
rollback(steps);
