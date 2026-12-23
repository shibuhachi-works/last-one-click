// スマホで開く試作ページを、dist-mobile/ に作る: npm run build:mobile。スクリプトは index.html に埋め込む(拡張の ZIP には入らない)
import { build } from "esbuild";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";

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
for (const f of ["sw.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"]) await cp(new URL(f, here), new URL(`../dist-mobile/${f}`, here));
console.log(`dist-mobile/index.html (${Math.round(html.length / 1024)} KB)`);
