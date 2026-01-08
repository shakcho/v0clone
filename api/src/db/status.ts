import 'dotenv/config';
import { Client } from 'pg';
import { readdir } from 'fs/promises';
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

async function showStatus() {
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

    const migrationsPath = join(__dirname, 'migrations');
    const migrationFiles = await readdir(migrationsPath);
    const upMigrations = migrationFiles
      .filter(f => f.endsWith('.sql') && !f.endsWith('.down.sql'))
      .sort();
    const downMigrations = migrationFiles
      .filter(f => f.endsWith('.down.sql'))
      .sort();

    console.log('\n📊 Migration Status\n');
    console.log('─'.repeat(60));

    if (!tableCheck.rows[0].exists) {
      console.log('\n⚠️  Migrations table does not exist yet.');
      console.log('   Run `bun run migrate` to initialize.\n');

      console.log('Pending migrations:');
      upMigrations.forEach(m => {
        const hasDown = downMigrations.some(d => d.startsWith(m.split('_')[0]));
        console.log(`  ⏳ ${m} ${hasDown ? '(has down)' : '⚠️ (no down)'}`);
      });
      return;
    }

    // Get executed migrations
    const result = await client.query<Migration>(
      'SELECT * FROM migrations ORDER BY id ASC'
    );
    const executedMigrations = result.rows;
    const executedNames = new Set(executedMigrations.map(m => m.name));

    console.log('\nExecuted migrations:');
    if (executedMigrations.length === 0) {
      console.log('  (none)');
    } else {
      executedMigrations.forEach(m => {
        const date = new Date(m.executed_at).toLocaleString();
        const hasDown = downMigrations.some(d => d.startsWith(m.name.split('_')[0]));
        console.log(`  ✅ ${m.name} (${date}) ${hasDown ? '' : '⚠️ no down'}`);
      });
    }

    const pendingMigrations = upMigrations.filter(f => {
      const name = f.replace('.sql', '');
      return !executedNames.has(name);
    });

    console.log('\nPending migrations:');
    if (pendingMigrations.length === 0) {
      console.log('  (none - all up to date)');
    } else {
      pendingMigrations.forEach(m => {
        const hasDown = downMigrations.some(d => d.startsWith(m.split('_')[0]));
        console.log(`  ⏳ ${m} ${hasDown ? '(has down)' : '⚠️ (no down)'}`);
      });
    }

    console.log('\n' + '─'.repeat(60));
    console.log(`Total: ${executedMigrations.length} executed, ${pendingMigrations.length} pending`);
    console.log(`Down migrations: ${downMigrations.length} available\n`);

  } catch (error) {
    console.error('❌ Failed to get migration status:', (error as Error).message);
    process.exit(1);
  } finally {
    await client.end();
  }
}

showStatus();
