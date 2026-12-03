// Builds a fresh, throwaway local D1 database for the end-to-end tests in .wrangler/e2e:
// applies every migration, then loads e2e/seed.sql. It never touches the live (remote) database.
import { execSync } from "node:child_process";
import { rmSync } from "node:fs";

const persist = ".wrangler/e2e";
rmSync(persist, { recursive: true, force: true });
const run = (cmd) => execSync(cmd, { stdio: "inherit", env: { ...process.env, CI: "1" } });
run(`npx wrangler d1 migrations apply cartwhim --local --persist-to ${persist}`);
run(`npx wrangler d1 execute cartwhim --local --persist-to ${persist} --file e2e/seed.sql`);
