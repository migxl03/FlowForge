// Ejecuta todas las suites de QA de navegador en orden y resume los resultados.
// Uso: node qa/browser/run-all.mjs  (o npm run qa:browser)
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SUITES = ["run-qa-1.mjs", "run-qa-2.mjs", "run-qa-3.mjs", "run-qa-4.mjs", "run-qa-5.mjs"];
const TIMEOUT_MS = 300000;

let totalPass = 0;
let totalFail = 0;
const broken = [];

for (const suite of SUITES) {
  console.log(`\n=== ${suite} ===`);
  const r = spawnSync(process.execPath, [join(HERE, suite)], {
    cwd: HERE,
    encoding: "utf8",
    timeout: TIMEOUT_MS,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  const m = /RESULT pass=(\d+) fail=(\d+)/.exec(r.stdout || "");
  if (!m) {
    broken.push(`${suite}: sin RESULT (status=${r.status ?? "?"}${r.error ? ", " + r.error.message : ""})`);
    totalFail++;
    continue;
  }
  totalPass += Number(m[1]);
  totalFail += Number(m[2]);
  if (r.status !== 0) broken.push(`${suite}: terminó con código ${r.status ?? "?"}`);
}

console.log(`\nTOTAL QA navegador: pass=${totalPass} fail=${totalFail}`);
if (broken.length) {
  console.error("Suites con problemas:\n" + broken.map((b) => "  - " + b).join("\n"));
}
process.exitCode = totalFail || broken.length ? 1 : 0;
