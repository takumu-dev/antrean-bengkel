# One Cloudflare Worker with D1, and a local test environment with a temporary tunnel

The shop needs one small app that costs little and that no person in the shop
must maintain. One Cloudflare Worker in TypeScript serves the pages and the API,
and one D1 database (SQLite) stores the data. The free plan is large enough for
the expected load, and the database can be exported as SQLite.

The test environment is the computer of the developer, with `wrangler dev` and a
local D1 database. It needs no account and no payment method, and it contains
only sample data. A Cloudflare Quick Tunnel gives it a temporary public address
for a test on phones.

## Options that we did not choose

- **A test environment on Cloudflare.** It shows the real limits earlier, but it
  needs an account before the shop has seen the app.
- **ngrok on the free plan.** It shows a warning page to each new visitor, and
  its monthly limit of requests is too small for pages that ask each 10 seconds.
- **Tailscale Funnel.** Its address does not change, but its free plan is only
  for non-commercial use.

## Results

- The local server does not apply the limit of 10 ms of CPU time. A problem with
  this limit shows only on the real host.
- The address of the tunnel changes at each start, so the app must not contain a
  host name.
- The local server has development tools under `/cdn-cgi/`, for example a
  database viewer. It refuses these paths for a host name that is not local, and
  Wrangler blocks them in a tunnel that it starts. Thus `scripts/tunnel.sh` uses
  `wrangler dev --tunnel`. Do not use a tunnel that changes the host name of the
  request to `localhost`.
