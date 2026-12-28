# How to contribute

Read the [code rules](docs/coding-conventions.md) and the
[glossary](GLOSSARY.md) before you write code.

## Checks

One command checks the format, the types and the rules of the code, and runs all
tests:

```sh
pnpm run check
```

The browser tests need a Chromium browser. Install the one of Playwright with
`pnpm exec playwright install chromium`, or give the path of an installed one in
the variable `CHROMIUM_PATH`.

The checks run on the computer of the developer before each push. Turn this on
one time in each clone:

```sh
git config core.hooksPath .githooks
```

The hook runs `scripts/check-commit.sh`. It checks a clean copy of the commit,
so that a file that is not in the commit cannot hide a failure. After the push,
a maintainer shows the result on the pull request as "Local checks":

```sh
scripts/check-commit.sh --report
```

GitHub Actions runs the same command for each pull request when it is available.
Read the code of a pull request from another person before you run its checks,
because the checks run that code on your computer.

## Branches

| Branch           | Use                               | Made from | Goes into            |
| ---------------- | --------------------------------- | --------- | -------------------- |
| `main`           | Released versions only, with tags |           |                      |
| `develop`        | The newest code, default branch   | `main`    |                      |
| `feature/<name>` | One change                        | `develop` | `develop`, squash    |
| `release/X.Y.Z`  | A release                         | `develop` | `main`, merge commit |
| `hotfix/X.Y.Z`   | An urgent correction of a release | `main`    | `main`, merge commit |

Do not push to `main` or `develop`. Each change goes through a pull request.

## Commits

Commit subjects and pull request titles follow
[Conventional Commits](https://www.conventionalcommits.org): `type(scope): summary`.

- The types are `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`,
  `refactor`, `revert`, `style` and `test`.
- A `!` before the colon marks a [breaking change](docs/adr/0003-semantic-versions.md).
- The subject of the squash commit is the title of the pull request.
