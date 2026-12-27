import { execFile } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fromBuffer } from "yauzl";
import { previewLimit } from "./storage.service";

const run = promisify(execFile);
const invalid =
  "The file is damaged, encrypted, or does not match its extension.";

function inspectPackage(bytes: Buffer, expected: string) {
  return new Promise<void>((resolve, reject) => {
    fromBuffer(bytes, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return reject(Error(invalid));
      let total = 0,
        main = false,
        types = false;
      const fail = () => {
        zip.close();
        reject(Error(invalid));
      };
      zip.on("error", fail);
      if (zip.entryCount > 4096) return fail();
      zip.on("entry", (entry) => {
        total += entry.uncompressedSize;
        if (
          total > 100 * 1024 * 1024 ||
          entry.isEncrypted() ||
          /vbaProject\.bin$/i.test(entry.fileName)
        )
          return fail();
        main ||= entry.fileName === expected;
        types ||= entry.fileName === "[Content_Types].xml";
        zip.readEntry();
      });
      zip.on("end", () => (main && types ? resolve() : reject(Error(invalid))));
      zip.readEntry();
    });
  });
}

export async function preview(original: Buffer, format: string) {
  const dir = await mkdtemp(join(tmpdir(), "folio-"));
  const input = join(dir, "original." + format);
  try {
    await writeFile(input, original);
    let pdf = original;
    if (format !== "pdf") {
      if (format === "docx" || format === "pptx")
        await inspectPackage(
          original,
          format === "docx" ? "word/document.xml" : "ppt/presentation.xml",
        );
      else {
        if (
          !original
            .subarray(0, 8)
            .equals(Buffer.from("d0cf11e0a1b11ae1", "hex"))
        )
          throw Error(invalid);
        const { stdout } = await run("gsf", ["list", input], {
          timeout: 5000,
          env: { PATH: process.env.PATH, LC_ALL: "C" },
          maxBuffer: 1024 * 1024,
        });
        const stream =
          format === "doc" ? "WordDocument" : "PowerPoint Document";
        if (
          !stdout
            .split("\n")
            .some((line) => line.trimEnd().endsWith(" " + stream))
        )
          throw Error(invalid);
      }
      const form = new FormData();
      form.append(
        "files",
        new Blob([new Uint8Array(original)]),
        "original." + format,
      );
      const response = await fetch(
        new URL("/forms/libreoffice/convert", process.env.GOTENBERG_URL),
        {
          method: "POST",
          body: form,
          signal: AbortSignal.timeout(65000),
          redirect: "error",
        },
      );
      if (!response.ok || !response.body) throw Error("Conversion failed");
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > previewLimit) throw Error("Preview is too large");
        chunks.push(Buffer.from(chunk));
      }
      pdf = Buffer.concat(chunks);
    }
    if (!pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) throw Error(invalid);
    const output = format === "pdf" ? input : join(dir, "preview.pdf");
    if (format !== "pdf") await writeFile(output, pdf);
    const { stdout } = await run("pdfinfo", [output], {
      timeout: 10000,
      maxBuffer: 256 * 1024,
      env: { PATH: process.env.PATH, LC_ALL: "C" },
    });
    const pages = Number(/^Pages:\s+(\d+)/m.exec(stdout)?.[1]);
    if (!pages || pages > 1000 || !/^Encrypted:\s+no/m.test(stdout))
      throw Error(invalid);
    return { pdf, pages };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
