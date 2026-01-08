# v0 Clone - AI UI Generator

Generate Next.js UI from your data sources (REST APIs, GraphQL, PostgreSQL) using AI.

## Quick Start

```bash
# Clone and start everything (Docker + API + Web + Migrations)
./scripts/start.sh
```

This will:

1. Start PostgreSQL database in Docker
2. Create `.env` files with local defaults
3. Install all dependencies
4. Run database migrations
5. Start the API and Web servers

**URLs after startup:**

- Web App: http://localhost:7330
- API: http://localhost:7333
- pgAdmin: http://localhost:54323 (admin@v0.local / admin)
- PostgreSQL: localhost:54322

## Architecture

```
v0/
├── api/              # Backend API (Bun + Hono)
│   └── src/
│       ├── db/           # Database & migrations
│       ├── routes/       # API routes
│       ├── services/     # Business logic
│       └── types/        # TypeScript types
│
├── web/              # Frontend (Next.js + shadcn/ui)
│   └── src/
│       ├── app/          # Next.js App Router
│       ├── components/   # React components
│       └── lib/          # Utilities
│
├── docker/           # Docker configuration
├── scripts/          # Helper scripts
└── docker-compose.yml
```

## Features

- **Multiple Data Sources**: Connect REST APIs (OpenAPI/Swagger), GraphQL, and PostgreSQL databases
- **AI Code Generation**: Generate Next.js UI using Claude (Anthropic)
- **Version Control**: All generated code is versioned with rollback support
- **Live Preview**: Preview generated code before deployment
- **Vercel Deployment**: Deploy directly to Vercel with one click
- **shadcn/ui Design System**: Beautiful, accessible components out of the box

## Prerequisites

- [Docker](https://www.docker.com/) & Docker Compose
- [Bun](https://bun.sh/) (for API)
- [Node.js](https://nodejs.org/) 18+ (for Web)
- [Anthropic](https://anthropic.com/) API key (for AI generation)
- [Vercel](https://vercel.com/) account (for deployment, optional)

## Setup Options

### Option 1: Quick Start (Recommended)

```bash
# Start everything with one command
./scripts/start.sh

# Stop everything
./scripts/stop.sh

# Reset database (delete all data)
./scripts/reset.sh
```

### Option 2: Manual Setup

#### 1. Start Database

```bash
docker compose up -d
```

#### 2. Setup API

```bash
cd api
bun install

# Create .env file
cat > .env << 'EOF'
DATABASE_URL=postgresql://postgres:postgres@localhost:54322/postgres
ANTHROPIC_API_KEY=your-key-here
PORT=4000
EOF

# Run migrations
bun run migrate

# Start server
bun run dev
```

#### 3. Setup Web

```bash
cd web
npm install

# Create .env.local
echo "NEXT_PUBLIC_API_URL=http://localhost:4000" > .env.local

# Start server
npm run dev
```

## Database Migrations

```bash
cd api

# Run all pending migrations
bun run migrate

# Check migration status
bun run migrate:status

# Rollback last migration
bun run migrate:rollback

# Rollback N migrations
bun run migrate:rollback 3

# Create new migration
bun run migrate:create add_users_table
```

## Scripts

| Script               | Description                             |
| -------------------- | --------------------------------------- |
| `./scripts/start.sh` | Start all services (Docker + API + Web) |
| `./scripts/stop.sh`  | Stop Docker containers                  |
| `./scripts/reset.sh` | Reset database (delete all data)        |

## Usage

### 1. Create a Project

- Go to http://localhost:7330 and click "New Project"
- Enter a name and select a design system (shadcn/ui)

### 2. Add Data Sources

- Click "Add Data Source" in your project
- Choose from:
  - **PostgreSQL**: Enter connection string (read-only recommended)
  - **REST API**: Provide OpenAPI/Swagger spec URL or paste the spec
  - **GraphQL**: Enter endpoint URL or paste SDL schema
- The system will introspect and store the schema

### 3. Generate UI

- Select the data sources you want to use
- Enter a prompt describing what you want to build
- Click "Generate UI"
- Wait for the AI to generate the code

### 4. Iterate & Refine

- Review the generated code in the code preview
- Click "Iterate" to provide feedback and generate a new version
- Use version history to rollback if needed

### 5. Preview & Deploy

- Click "Preview" to start a local preview server
- When satisfied, click "Deploy" to deploy to Vercel
- Enter your Vercel token and deploy

## Environment Variables

### API (`api/.env`)

```env
# Database (required)
DATABASE_URL=postgresql://postgres:postgres@localhost:54322/postgres

# AI (required for generation)
ANTHROPIC_API_KEY=your-anthropic-key

# Deployment (optional)
VERCEL_TOKEN=your-vercel-token

# Server
PORT=7333
WEB_PORT=7330
```

### Web (`web/.env.local`)

```env
NEXT_PUBLIC_API_URL=http://localhost:7333
```

## API Endpoints

### Projects

- `GET /api/projects` - List all projects
- `GET /api/projects/:id` - Get project details
- `POST /api/projects` - Create project
- `PATCH /api/projects/:id` - Update project
- `DELETE /api/projects/:id` - Delete project

### Data Sources

- `GET /api/data-sources` - List data sources
- `POST /api/data-sources` - Create data source
- `POST /api/data-sources/:id/introspect` - Introspect schema
- `DELETE /api/data-sources/:id` - Delete data source

### Generations

- `GET /api/generations` - List generations
- `POST /api/generations` - Create new generation
- `POST /api/generations/:id/iterate` - Iterate on generation
- `POST /api/generations/:id/rollback` - Rollback to generation

### Deployments

- `GET /api/deployments` - List deployments
- `POST /api/deployments` - Create deployment

### Preview

- `POST /api/preview/start` - Start preview server
- `POST /api/preview/stop` - Stop preview server

## Tech Stack

### Backend (API)

- **Runtime**: Bun
- **Framework**: Hono
- **Database**: PostgreSQL
- **AI**: Anthropic Claude via Vercel AI SDK
- **Validation**: Zod
- **Migrations**: postgres-migrations

### Frontend (Web)

- **Framework**: Next.js 14 (App Router)
- **UI**: shadcn/ui + Tailwind CSS
- **State**: Zustand
- **Code Editor**: Monaco Editor

### Infrastructure

- **Database**: PostgreSQL (Docker)
- **Deployment**: Vercel

## License

MIT
