#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
tar --exclude='.env*' --exclude='*.sqlite*' --exclude='*.log' --exclude='*.pem' --exclude='*.key' \
  -czf dist/party-source.tar.gz .gitignore LICENSE CREDITS.md README.md package.json bun.lock \
  tsconfig.json dprint.json vite.config.ts index.html server.ts server src public scripts tests deploy
