# v0 Clone API

Backend API for the v0 Clone project, built with Bun and Hono.

## Setup

```bash
# Install dependencies
bun install

# Create environment file
cp .env.example .env

# Edit .env with your credentials

# Run database migrations
bun run migrate
```

## Environment Variables

```env
# Supabase Configuration
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key

# Database URL (for migrations) - get from Supabase connection settings
DATABASE_URL=postgresql://postgres:[password]@db.[project-ref].supabase.co:5432/postgres

# Anthropic API Key
ANTHROPIC_API_KEY=your-anthropic-api-key

# Vercel Token (optional - can also be provided per-request)
VERCEL_TOKEN=your-vercel-token

# Server Configuration
PORT=4000
```

## Development

```bash
# Start development server with hot reload
bun run dev

# Type checking
bun run typecheck
```

## Database Migrations

The project uses a migration system for safe database schema changes.

### Commands

```bash
# Run all pending migrations
bun run migrate

# Check migration status
bun run migrate:status

# Rollback the last migration
bun run migrate:rollback

# Rollback multiple migrations (e.g., last 3)
bun run migrate:rollback 3

# Rollback all migrations
bun run migrate:rollback:all

# Create a new migration
bun run migrate:create <migration_name>
```

### Creating Migrations

```bash
# Example: Create a migration for adding a users table
bun run migrate:create add_users_table
```

This creates two files in `src/db/migrations/`:
- `XXXXXXXX_add_users_table.sql` - The UP migration (apply changes)
- `XXXXXXXX_add_users_table.down.sql` - The DOWN migration (rollback changes)

### Migration File Structure

**UP migration** (`*.sql`):
```sql
-- Migration: add_users_table
-- Created at: 2025-01-01T00:00:00.000Z

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(255) UNIQUE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

**DOWN migration** (`*.down.sql`):
```sql
-- Rollback: add_users_table

DROP TABLE IF EXISTS users;
```

### Best Practices

1. **Always test migrations locally** before running in production
2. **Write reversible migrations** - every UP should have a corresponding DOWN
3. **Keep migrations small** - one logical change per migration
4. **Never modify existing migrations** that have been run in production
5. **Use transactions** for complex migrations (they run in a transaction by default)

## Project Structure

```
src/
├── db/
│   ├── client.ts           # Supabase client
│   ├── migrate.ts          # Migration runner
│   ├── rollback.ts         # Rollback runner
│   ├── status.ts           # Migration status checker
│   ├── create-migration.ts # Migration creator
│   └── migrations/         # Migration files
│       ├── 00001_initial_schema.sql
│       ├── 00001_initial_schema.down.sql
│       ├── 00002_add_rls_policies.sql
│       └── 00002_add_rls_policies.down.sql
├── routes/
│   ├── projects.ts         # Project CRUD
│   ├── data-sources.ts     # Data source management
│   ├── generations.ts      # AI code generation
│   ├── deployments.ts      # Vercel deployment
│   └── preview.ts          # Local preview server
├── services/
│   ├── connectors/         # Data source introspection
│   │   ├── rest.ts         # OpenAPI/Swagger parsing
│   │   ├── graphql.ts      # GraphQL introspection
│   │   └── postgresql.ts   # PostgreSQL schema
│   └── generation/         # AI generation
│       ├── generator.ts    # Code generation
│       └── prompts.ts      # System prompts
├── types/
│   └── index.ts            # TypeScript types
└── index.ts                # App entry point
```
