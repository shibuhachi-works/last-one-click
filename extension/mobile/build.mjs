// スマホで開く試作ページを、1 枚の HTML にまとめる: npm run build:mobile → dist-mobile/index.html(拡張の ZIP には入らない)
import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const here = new URL(".", import.meta.url);
const out = await build({
  entryPoints: [new URL("main.ts", here).pathname],
  bundle: true,
  minify: true,
  format: "iife",
  target: ["safari16", "chrome110"],
  write: false,
});
const script = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = (await readFile(new URL("index.html", here), "utf8")).replace("/*__SCRIPT__*/", () => script);
await mkdir(new URL("../dist-mobile/", here), { recursive: true });
await writeFile(new URL("../dist-mobile/index.html", here), html);
console.log(`dist-mobile/index.html (${Math.round(html.length / 1024)} KB)`);
