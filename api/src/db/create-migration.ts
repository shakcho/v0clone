import { writeFile, mkdir, readdir } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const migrationName = process.argv[2];

if (!migrationName) {
  console.error('Usage: bun run migrate:create <migration_name>');
  console.error('Example: bun run migrate:create add_users_table');
  process.exit(1);
}

// Sanitize migration name
const sanitizedName = migrationName
  .toLowerCase()
  .replace(/[^a-z0-9_]/g, '_')
  .replace(/_+/g, '_');

async function createMigration() {
  const migrationsPath = join(__dirname, 'migrations');

  // Ensure migrations directory exists
  await mkdir(migrationsPath, { recursive: true });

  // Get next migration number
  const files = await readdir(migrationsPath);
  const upMigrations = files.filter(f => f.endsWith('.sql') && !f.endsWith('.down.sql'));
  
  let nextNum = 1;
  if (upMigrations.length > 0) {
    const nums = upMigrations.map(f => parseInt(f.split('_')[0])).filter(n => !isNaN(n));
    nextNum = Math.max(...nums) + 1;
  }

  const upFileName = `${nextNum}_${sanitizedName}.sql`;
  const downFileName = `${nextNum}_${sanitizedName}.down.sql`;

  const timestamp = new Date().toISOString();

  const upTemplate = `-- Migration: ${sanitizedName}
-- Created at: ${timestamp}

-- Write your UP migration SQL here

`;

  const downTemplate = `-- Rollback: ${sanitizedName}
-- Created at: ${timestamp}

-- Write your DOWN migration SQL here
-- This should reverse the changes made in the UP migration

`;

  await writeFile(join(migrationsPath, upFileName), upTemplate);
  await writeFile(join(migrationsPath, downFileName), downTemplate);

  console.log('✅ Created migration files:');
  console.log(`   📄 ${upFileName} (up)`);
  console.log(`   📄 ${downFileName} (down)`);
}

createMigration();
