#!/bin/sh
# Builds the pages, prepares the local database and starts the local server.
#   scripts/serve.sh [port] [folder of the database] [more options of wrangler dev]
# The database keeps its data after a stop. Sample data never replaces a job that exists.
set -eu
cd "$(dirname "$0")/.."

port=${1:-8787}
state=${2:-.wrangler/state}
[ $# -lt 2 ] || shift 2

bin=node_modules/.bin
# The banner of Wrangler hides the link.
export WRANGLER_HIDE_BANNER=true
$bin/vite build --logLevel warn
$bin/wrangler d1 migrations apply DB --local --persist-to "$state"
$bin/wrangler d1 execute DB --local --persist-to "$state" --file sample-data/shop.sql
# This value is public, and the hashes of the sample PINs in sample-data/ need it. Production has its own.
exec $bin/wrangler dev --port "$port" --persist-to "$state" --show-interactive-dev-session=false \
  --var PIN_SECRET:sample-secret-for-the-local-server "$@"
