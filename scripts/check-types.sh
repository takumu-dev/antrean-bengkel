#!/bin/sh
# Checks the types of all TypeScript code. Each part has its own environment and its own tsconfig.json.
set -eu
cd "$(dirname "$0")/.."

# Writes worker-configuration.d.ts from wrangler.jsonc. The static analysis reads it too.
node_modules/.bin/wrangler types >/dev/null
for folder in . src/shared src/worker src/pages test/rules test/api test/browser; do
  node_modules/.bin/tsc --project "$folder"
done
