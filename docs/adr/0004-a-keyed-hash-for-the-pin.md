# A keyed hash for the PIN, and a lock after wrong tries

Staff sign in with a name and a PIN of 6 digits, because they type it on a phone
at work. A PIN has only one million values. The usual protection is a slow hash,
for example Argon2 or PBKDF2 with many rounds. The free hosting plan permits
10 ms of CPU time for each request, and a slow hash with a useful strength needs
much more.

The app uses HMAC-SHA-256 with a secret (`PIN_SECRET`) and a random salt for each
person. The secret is a setting of the server and is not in the database. Two
people with the same PIN thus have different hashes, and a person who has only a
copy of the database cannot try PINs.

A lock protects against tries through the internet:

- Five wrong PINs in sequence lock the name for 15 minutes. The sequence ends
  with a correct PIN, or one day after its first wrong PIN.
- A new PIN from the owner opens the lock of the name, so that the person can
  work immediately. The tries before it tell an attacker nothing about the new
  PIN.
- 30 wrong tries in 15 minutes lock the internet address for 15 minutes. All
  IPv6 addresses with the same first 64 bits count as one address, because one
  connection has all of them. A new PIN does not open this lock, because it
  protects all names. The answer of the server says which lock it is, so that
  the person knows that a different network helps. This gives an attacker only
  what they know from their own tries.
- The server counts a try before it checks the PIN. Many tries at the same moment
  thus cannot pass the lock.

## Limits

- **The database and the secret together give all PINs.** A person who has both
  can try all PINs of a person in some seconds. Then the operator must set a new
  secret, and each person needs a new PIN.
- **The lock makes an attack slow, but not impossible.** An attacker who knows a
  name has five tries in 15 minutes, which is 480 tries a day. On average, the
  correct PIN comes after about three years. With many internet addresses, an
  attacker can do this for each name at the same time. The app refuses easy PINs,
  because an attacker tries them first.
- **A person can lock the name of another person** with five wrong PINs. Phones
  that are signed in continue to work, so only a new sign-in must wait. The owner
  can end the wait with a new PIN.
- **A new secret makes all PINs invalid.** People who are signed in stay signed
  in. The owner sets their own PIN again with a setup code.

## Options that we did not choose

- **A slow hash.** It does not fit in the CPU time of the free plan. With a PIN of
  6 digits it also gives little: at 100 ms for each try, all PINs of one person
  take about one day on one processor core.
- **A hash with a salt but without a secret.** A copy of the database is then
  sufficient to find all PINs.
- **A longer password.** It is slow to type on a phone at work, and people would
  write it down or share one password.
- **Sign-in with an external account or with a message to the phone.** It adds a
  second service, and messages cost money.

## Results

- A sign-in uses about 1.5 ms of CPU time on the development computer.
- The server refuses each sign-in if `PIN_SECRET` is missing or shorter than
  16 bytes. The production secret must be random and must not be in the
  repository. The local server has a public value for sample data only.
- The sign-in token and the setup code are long random values, so the database
  keeps their SHA-256 hash without a secret.
- The counts of wrong tries have a keyed hash of the typed name or the internet
  address as their key. A person can type the PIN into the field for the name, so
  the database must not have the typed text.
