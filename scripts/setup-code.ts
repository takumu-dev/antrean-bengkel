// Makes a setup code for the first owner, or for an owner who lost the PIN. The code works one time
// and stops after 24 hours. The database gets only its hash.
//   node scripts/setup-code.ts            for the local server
//   node scripts/setup-code.ts --remote   for the server on Cloudflare
import { spawnSync } from "node:child_process";
import { hashSetupCode, makeSetupCode, saveSetupCode } from "../src/worker/setup-code.ts";

const options = process.argv.slice(2);
const place = options.length === 0 ? ["--local", "--persist-to", ".wrangler/state"] : options;
const code = makeSetupCode();
const statement = saveSetupCode(await hashSetupCode(code), new Date());
const { status } = spawnSync(
  "node_modules/.bin/wrangler",
  ["d1", "execute", "DB", ...place, "--command", statement],
  {
    cwd: `${import.meta.dirname}/..`,
    env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
    stdio: ["inherit", "ignore", "inherit"],
  },
);
if (status !== 0) {
  console.error("The setup code is not saved.");
  process.exit(1);
}
console.log(`Setup code: ${code}`);
console.log("Open the address of the app with /#/setup at its end, and type the code there.");
