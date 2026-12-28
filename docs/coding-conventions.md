# Code rules

A tool checks each rule when this is possible. The configuration files are then
the exact rule, and this document only gives the reason. The other rules are
here in full.

| Subject  | Rule                                                   |
| -------- | ------------------------------------------------------ |
| Version  | Node.js 24 and TypeScript 6                            |
| Format   | Prettier, 100 characters                               |
| Analysis | typescript-eslint with the strict rules that use types |
| Packages | pnpm, with exact versions and `pnpm-lock.yaml`         |
| Tests    | Vitest for the API, Playwright for the browser         |

## Code

- **Warnings stop the build.** The format check, the static analysis and the
  type check are strict from the first line of code. It is much more work to
  turn them on later.
- **Suppress one finding, not a rule.** A suppression names the rule and gives
  the reason on the same line.
- **Check data at the border.** Data from a request or an answer has the type
  `unknown` until the program checks it. Do not use `any`, and do not use `as`
  to change a type without a check.
- **Expected failures are values.** A lost connection or a wrong request is part
  of the result of a function. Exceptions are for errors in the code and for
  libraries that throw them.
- **States that exclude each other** are one union type, not many optional
  fields.
- **Time comes from the caller.** The rules of the queue do not read the clock.
- **Units are in the name** when the type does not show them: `intervalMs`.
- **Use named exports only**, except where a tool needs a default export.
- **Comments say why, not what.** Write comments and documents in simple
  English: short sentences, active voice, one meaning for each word. Names in
  code use American spelling and the words of the [glossary](../GLOSSARY.md).
- **Few dependencies.** Before you add one, check its license, its maintenance
  and its real source. The pages must stay small for cheap phones.
- **TypeScript 6 stays** until typescript-eslint can read the code of
  TypeScript 7.

## Pages

- All Indonesian text is in `src/pages/text.ts`, so that a person can check it
  without the code.
- The app contains no fixed host name. Use addresses that start with `/`.

## Database

- Migrations are numbered SQL files. A released migration never changes.
- Tables are `STRICT`, so that SQLite checks the types.
- Values go into a statement with `bind`, never into its text. The command of
  Wrangler cannot do this. A script that uses it puts only values into the text
  that it makes itself.

## Tests

- Write the test first, and see it fail.
- Test through the HTTP API with a local database, or in the browser. Pure rules
  can have their own tests.
- The name of a test is a sentence that says what holds.
- A test does not depend on other tests or on the internet.
- A corrected error gets a test that fails without the correction.
