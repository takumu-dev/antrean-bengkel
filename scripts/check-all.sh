#!/bin/sh
# Runs all checks, as the automatic checks do for each pull request.
set -eu
cd "$(dirname "$0")/.."

pnpm run check:format
pnpm run check:types
pnpm run check:lint
pnpm run test
pnpm run test:browser
echo "All checks passed."
