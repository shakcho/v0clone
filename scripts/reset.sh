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

echo -e "${RED}========================================${NC}"
echo -e "${RED}   ⚠️  Database Reset Warning          ${NC}"
echo -e "${RED}========================================${NC}"
echo ""
echo -e "${YELLOW}This will:${NC}"
echo "  - Stop all Docker containers"
echo "  - Delete all database data"
echo "  - Remove Docker volumes"
echo ""
read -p "Are you sure you want to continue? (y/N) " -n 1 -r
echo ""

if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo -e "${BLUE}Cancelled${NC}"
    exit 0
fi

echo ""
echo -e "${YELLOW}Stopping and removing containers...${NC}"

cd "$ROOT_DIR"

# Use docker compose (v2) or docker-compose (v1)
if docker compose version >/dev/null 2>&1; then
    DOCKER_COMPOSE="docker compose"
else
    DOCKER_COMPOSE="docker-compose"
fi

$DOCKER_COMPOSE down -v

echo -e "${GREEN}✓ Database reset complete${NC}"
echo ""
echo -e "${BLUE}Run './scripts/start.sh' to start fresh${NC}"

