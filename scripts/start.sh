#!/bin/bash

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Get the directory where the script is located
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

# Default ports (can be overridden by environment variables)
API_PORT="${API_PORT:-7333}"
WEB_PORT="${WEB_PORT:-7330}"

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}   v0 Clone - Development Environment  ${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""

# Function to check if a command exists
command_exists() {
    command -v "$1" >/dev/null 2>&1
}

# Check required tools
echo -e "${YELLOW}Checking required tools...${NC}"

if ! command_exists docker; then
    echo -e "${RED}Error: Docker is not installed${NC}"
    exit 1
fi

if ! command_exists node; then
    echo -e "${RED}Error: Node.js is not installed${NC}"
    exit 1
fi

echo -e "${GREEN}✓ All required tools are installed${NC}"
echo ""

# Stop any existing containers and remove orphans
echo -e "${YELLOW}Cleaning up old containers...${NC}"
cd "$ROOT_DIR"

if docker compose version >/dev/null 2>&1; then
    DOCKER_COMPOSE="docker compose"
else
    DOCKER_COMPOSE="docker-compose"
fi

$DOCKER_COMPOSE down --remove-orphans 2>/dev/null || true

# Start Docker services
echo -e "${YELLOW}Starting Docker services...${NC}"
$DOCKER_COMPOSE up -d

echo -e "${GREEN}✓ Docker services started${NC}"
echo ""

# Wait for PostgreSQL to be ready
echo -e "${YELLOW}Waiting for PostgreSQL to be ready...${NC}"
MAX_RETRIES=30
RETRY_COUNT=0

while [ $RETRY_COUNT -lt $MAX_RETRIES ]; do
    if docker exec v0-postgres pg_isready -U postgres >/dev/null 2>&1; then
        echo -e "${GREEN}✓ PostgreSQL is ready${NC}"
        break
    fi
    RETRY_COUNT=$((RETRY_COUNT + 1))
    echo "  Waiting... ($RETRY_COUNT/$MAX_RETRIES)"
    sleep 2
done

if [ $RETRY_COUNT -eq $MAX_RETRIES ]; then
    echo -e "${RED}Error: PostgreSQL did not become ready in time${NC}"
    exit 1
fi
echo ""

# Create .env files if they don't exist
echo -e "${YELLOW}Setting up environment files...${NC}"

# API .env
if [ ! -f "$ROOT_DIR/api/.env" ]; then
    cat > "$ROOT_DIR/api/.env" << EOF
# Database URL (for migrations and database client)
DATABASE_URL=postgresql://postgres:postgres@localhost:54322/postgres

# Anthropic API Key (replace with your key)
ANTHROPIC_API_KEY=your-anthropic-api-key

# Vercel Token (optional)
VERCEL_TOKEN=

# Server Configuration
PORT=${API_PORT}
WEB_PORT=${WEB_PORT}
EOF
    echo -e "${GREEN}✓ Created api/.env${NC}"
else
    echo -e "${BLUE}  api/.env already exists${NC}"
fi

# Web .env.local
if [ ! -f "$ROOT_DIR/web/.env.local" ]; then
    cat > "$ROOT_DIR/web/.env.local" << EOF
NEXT_PUBLIC_API_URL=http://localhost:${API_PORT}
EOF
    echo -e "${GREEN}✓ Created web/.env.local${NC}"
else
    echo -e "${BLUE}  web/.env.local already exists${NC}"
fi
echo ""

# Install dependencies
echo -e "${YELLOW}Installing dependencies...${NC}"

echo "  Installing API dependencies..."
cd "$ROOT_DIR/api"
if ! npm install; then
    echo -e "${RED}Error: Failed to install API dependencies${NC}"
    exit 1
fi

echo "  Installing Web dependencies..."
cd "$ROOT_DIR/web"
if ! npm install; then
    echo -e "${RED}Error: Failed to install Web dependencies${NC}"
    exit 1
fi

echo -e "${GREEN}✓ Dependencies installed${NC}"
echo ""

# Run database migrations
echo -e "${YELLOW}Running database migrations...${NC}"
cd "$ROOT_DIR/api"

# Source the .env file for migrations
set -a
source .env
set +a

npm run migrate

echo -e "${GREEN}✓ Migrations completed${NC}"
echo ""

# Start the applications
echo -e "${YELLOW}Starting applications...${NC}"
echo ""

# Create a simple process manager using background jobs
cleanup() {
    echo ""
    echo -e "${YELLOW}Shutting down...${NC}"
    kill $API_PID 2>/dev/null || true
    kill $WEB_PID 2>/dev/null || true
    echo -e "${GREEN}✓ Applications stopped${NC}"
    echo -e "${BLUE}Docker containers are still running. Run './scripts/stop.sh' to stop them.${NC}"
    exit 0
}

trap cleanup SIGINT SIGTERM

# Start API
echo -e "${BLUE}Starting API server on port ${API_PORT}...${NC}"
cd "$ROOT_DIR/api"
PORT=$API_PORT WEB_PORT=$WEB_PORT npm run dev &
API_PID=$!

# Wait a moment for API to start
sleep 2

# Start Web
echo -e "${BLUE}Starting Web server on port ${WEB_PORT}...${NC}"
cd "$ROOT_DIR/web"
PORT=$WEB_PORT npm run dev &
WEB_PID=$!

# Wait for servers to be ready
sleep 3

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}   🚀 Development environment ready!   ${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""
echo -e "  ${BLUE}Web App:${NC}          http://localhost:${WEB_PORT}"
echo -e "  ${BLUE}API:${NC}              http://localhost:${API_PORT}"
echo -e "  ${BLUE}pgAdmin:${NC}          http://localhost:54323"
echo -e "  ${BLUE}PostgreSQL:${NC}       localhost:54322"
echo ""
echo -e "${YELLOW}Press Ctrl+C to stop API and Web servers${NC}"
echo -e "${YELLOW}Run './scripts/stop.sh' to stop Docker containers${NC}"
echo ""

# Wait for both processes
wait $API_PID $WEB_PID
