const { spawnSync } = require("node:child_process");
const { ELECTRON_RUN_AS_NODE, ...env } = process.env;
const run = spawnSync(
  require("electron"),
  [require.resolve("./dist/demo.js"), ...process.argv.slice(2)],
  { env, stdio: "inherit", cwd: __dirname },
);
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
