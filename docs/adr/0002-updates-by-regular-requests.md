# Updates by regular requests and not by a permanent connection

A change must show on all other screens in 12 seconds or less. Staff pages and
the TV ask the server for new data each 10 seconds, and the customer page asks
each 30 seconds. A page that is not visible does not ask. When it becomes
visible again, it asks immediately.

A permanent connection (WebSocket or server-sent events) is faster, but it needs
a Durable Object, code for lost connections, and regular requests as a second
way when the connection fails. The Quick Tunnel of the
[test environment](0001-one-worker-with-d1-and-a-local-test-environment.md) does
not support server-sent events. A delay of 10 seconds is not a problem in a
repair shop.

## Results

- Each open page costs requests, also when nothing changes. The specification
  has a limit for one busy day.
- An answer can arrive late, after the same page saved a change. The page must
  ignore an answer that is older than its data.
