#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
pkill -f "Loupedeck" 2>/dev/null || true
echo "Starting OpenLoupe on macOS (Studio at http://localhost:3030)..."
(sleep 2 && open "http://localhost:3030") &
npm start
