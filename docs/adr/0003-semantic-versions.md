# Semantic versions

The app uses [semantic versions](https://semver.org) with the form `X.Y.Z`. The
full repository has one version, in `package.json`. The first release is
`v0.1.0`.

A breaking change is a change that can stop something that a user has: a
customer link, a TV address, or the stored data. The API between the pages and
the Worker is internal, because both are released together.

| Change                           | Before 1.0 | From 1.0 |
| -------------------------------- | ---------- | -------- |
| Breaking change                  | `Y`        | `X`      |
| New function that breaks nothing | `Y`        | `Y`      |
| Correction that breaks nothing   | `Z`        | `Z`      |

The version stays below 1.0 until the public interface does not change in real
use. We did not choose versions by date, because they do not show if an update
can break something.
