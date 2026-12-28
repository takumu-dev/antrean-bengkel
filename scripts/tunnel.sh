#!/bin/sh
# Puts the local server on the internet for a test on other devices.
#   scripts/tunnel.sh start  starts the server and the tunnel, and prints the link
#   scripts/tunnel.sh stop   stops both. Ctrl+C in the window of "start" does the same.
# Each person with the link can use the app. Use sample data only, and stop it after the test.
set -eu
cd "$(dirname "$0")/.."

pid_file=.wrangler/tunnel.pid

running() {
  [ -f "$pid_file" ] && kill -0 "$(cat "$pid_file")" 2>/dev/null
}

case "${1:-}" in
  start)
    if running; then
      echo "The tunnel runs already. Stop it first." >&2
      exit 1
    fi
    # Without this path, Wrangler downloads its own copy.
    CLOUDFLARED_PATH=${CLOUDFLARED_PATH:-$(command -v cloudflared)} || {
      echo "Install cloudflared first." >&2
      exit 1
    }
    export CLOUDFLARED_PATH
    mkdir -p .wrangler
    echo $$ >"$pid_file"
    exec scripts/serve.sh 8787 .wrangler/state --tunnel
    ;;
  stop)
    if ! running; then
      echo "No tunnel runs."
      exit 0
    fi
    pid=$(cat "$pid_file")
    group=$(ps -o pgid= -p "$pid" | tr -d ' ')
    kill -INT "$pid"
    while running; do sleep 0.2; done
    # If Wrangler stops while the tunnel starts, it leaves the tunnel open.
    pkill -x cloudflared -g "$group" || true
    rm "$pid_file"
    echo "The server and the tunnel are stopped."
    ;;
  *)
    echo "Use: scripts/tunnel.sh start|stop" >&2
    exit 2
    ;;
esac
