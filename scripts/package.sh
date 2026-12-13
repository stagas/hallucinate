#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# The server uses Bun APIs and local TypeScript, so it needs no node_modules.
tar -czf party.tar.gz dist server.ts server src deploy CREDITS.md LICENSE
