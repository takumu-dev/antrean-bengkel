# Antrean Bengkel

Antrean Bengkel ("workshop queue") is a web app that replaces the paper queue of
a motorcycle repair shop. Staff see the same list on all their devices, and
customers see when their motorcycle is ready.

The project is at its start, and there is no release yet. Now the front desk can
add a motorcycle, and a mechanic can take the next one and change its status
until the customer collects it. A mechanic can undo "ready". The front desk can
correct the data of a motorcycle, cancel it, and return it to the queue on the
same day. The page of a motorcycle shows its history. The queue shows each
change on all open pages, and each waiting motorcycle shows the number in front.
Staff sign in with a name and a PIN, and the server checks the role of the
person at each request. The owner adds and removes staff, sets a new PIN, and
stops the sign-in of a person on all phones. A second page shows all screens of
version 1 with sample data.

## Start the app

You need Node.js 24 and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm start
```

Open <http://localhost:8787>. The app runs on your computer with a local
database, and you need no account. The database keeps its data after a restart.
To start again with new sample data, delete the folder `.wrangler/state`.

### Sign in

The local database has five sample staff members. They all have the PIN `246810`.

| Name  | Role                    |
| ----- | ----------------------- |
| Wulan | Owner                   |
| Dewi  | Front desk              |
| Agus  | Mechanic                |
| Joko  | Mechanic                |
| Rian  | Mechanic and front desk |

A setup code gives a PIN to a new owner, or to an owner who lost the PIN. The
code works one time and stops after 24 hours. This command makes a code for the
local database and prints it. The app can run at the same time.

```sh
pnpm run setup-code
```

Then type the code on <http://localhost:8787/#/setup>.

## Try all screens

Open <http://localhost:8787/contoh/>, or press "Lihat contoh semua layar" below
the queue. You can go through the screens as the front desk, a mechanic, the
owner, a customer and the TV. The data is only in the memory of the page. The
server gets nothing, and a reload brings the first sample data back.

## Try the app on a phone

You also need
[cloudflared](https://developers.cloudflare.com/tunnel/downloads/).

```sh
pnpm run tunnel
```

This starts the app and prints a public link and its QR code. The link changes
each time. All people who have the link can use the app, so use sample data only
and stop it after the test:

```sh
pnpm run tunnel:stop
```

## Repository

| Folder         | Contents                                          |
| -------------- | ------------------------------------------------- |
| `src/worker/`  | The server: a Cloudflare Worker                   |
| `src/pages/`   | The pages, made with Preact                       |
| `src/shared/`  | Types and rules that the server and the pages use |
| `migrations/`  | The changes of the database, in sequence          |
| `sample-data/` | Data for the local database                       |
| `test/`        | Tests of the rules, of the API and in a browser   |

Read more:

- [Specification of version 1](docs/specs/queue-app-v1.md)
- [Words of the project](GLOSSARY.md)
- [Decisions](docs/adr/)
- [How to contribute](CONTRIBUTING.md)
