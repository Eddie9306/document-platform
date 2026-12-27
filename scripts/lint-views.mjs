import { globSync, readFileSync } from "node:fs";
import ejs from "ejs";

for (const filename of globSync("views/**/*.ejs")) {
  try {
    ejs.compile(readFileSync(filename, "utf8"), { filename });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
