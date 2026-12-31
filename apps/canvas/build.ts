import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { $ } from "bun";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

await rm("dist", { recursive: true, force: true });
await mkdir("dist");
await $`bun build folder/canvas.tsx --target browser --production --minify --metafile=build-meta.json --outfile dist/app.js`;

const meta = await Bun.file("build-meta.json").json();
if (
  Object.keys(meta.outputs).length !== 1 ||
  meta.outputs["./app.js"]?.imports.length !== 0
)
  throw Error("Expected a single self-contained browser script");

const packages = new Set<string>();
for (const source of Object.keys(meta.inputs)) {
  const path = resolve(source);
  const dependency = path.match(/\/node_modules\/([^/]+)\//);
  if (dependency) packages.add(dependency[1]);
  else if (
    !["app", "folder", "../../packages/engine/src"].some((dir) =>
      path.startsWith(resolve(dir) + "/"),
    )
  )
    throw Error("Unexpected browser input " + source);
}

const css = await postcss([tailwind({ optimize: true })]).process(
  await readFile("app/style.css", "utf8"),
  { from: "app/style.css" },
);
packages.add("tailwindcss");
const notices = ["Third-party notices"];
for (const name of [...packages].sort()) {
  const root = "../../node_modules/" + name;
  const pkg = await Bun.file(root + "/package.json").json();
  if (
    pkg.name !== name ||
    (await readdir(root)).some((file) => /^notice/i.test(file))
  )
    throw Error("Review dependency notices for " + name);
  const license = await readFile(root + "/LICENSE", "utf8");
  notices.push(
    `${name} ${pkg.version} (${pkg.license})\n\n${license.trimEnd()}`,
  );
}

let stylesheet = css.css;
for (const font of ["Caveat", "DM-Sans"]) {
  const bytes = await readFile(`fonts/${font}.woff2`);
  const license = await readFile(`fonts/${font}-OFL.txt`, "utf8");
  notices.push(`${font} (OFL-1.1)\n\n${license.trimEnd()}`);
  stylesheet = stylesheet.replace(
    `../fonts/${font}.woff2`,
    "data:font/woff2;base64," + bytes.toString("base64"),
  );
}
if (/@import|url\((?!["']?(?:data:font\/woff2;base64,|#))/.test(stylesheet))
  throw Error("Unexpected stylesheet dependency");
await writeFile("dist/app.css", stylesheet);
const expected = notices.join("\n\n") + "\n";
if (process.argv.includes("--update-notices"))
  await writeFile("THIRD-PARTY-NOTICES.txt", expected);
if ((await readFile("THIRD-PARTY-NOTICES.txt", "utf8")) !== expected)
  throw Error("Review licenses and run bun build.ts --update-notices");
for (const file of ["index.html", "LICENSE", "THIRD-PARTY-NOTICES.txt"])
  await copyFile(file, "dist/" + file);
