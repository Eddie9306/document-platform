import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const fixtures = {};
for (const extension of ["doc", "docx", "ppt", "pptx"]) {
  fixtures[extension] = readFileSync(
    "tests/fixtures/documents/fixture." + extension,
  ).toString("base64");
}
const input =
  "globalThis.officeFixtures = " +
  JSON.stringify(fixtures) +
  ";\n" +
  readFileSync("tests/integration/identity.cjs", "utf8");
const result = spawnSync("docker", ["compose", "exec", "-T", "app", "node"], {
  input,
  stdio: ["pipe", "inherit", "inherit"],
});
process.exitCode = result.status ?? 1;
