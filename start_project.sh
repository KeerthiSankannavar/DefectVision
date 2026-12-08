#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 20+ is required. Download from https://nodejs.org/"
  exit 1
fi

if [ ! -f "backend/.env" ] && [ -f "backend/.env.example" ]; then
  cp backend/.env.example backend/.env
  echo "Created backend/.env from backend/.env.example (local JSON store + local auth enabled)."
fi

if [ ! -d "node_modules" ]; then
  echo "Installing project dependencies (first run only)..."
  npm install
fi

echo "Starting DEFECTVISION Backend (:5000) + Frontend (:5173)..."
echo "Browser will open http://localhost:5173 automatically."
npm run dev
