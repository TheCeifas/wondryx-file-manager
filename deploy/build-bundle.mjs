import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const root = process.argv[2];
const files = {
  "module/module.json": "module.json",
  "module/scripts/main.js": "scripts/main.js",
  "module/scripts/ui-utils.mjs": "scripts/ui-utils.mjs",
  "module/styles/main.css": "styles/main.css",
  "server/service.mjs": "server/service.mjs",
  "server/index.js": "server/index.js",
  "server/package.json": "server/package.json",
  "scripts/ui-utils.mjs": "scripts/ui-utils.mjs",
  "tests/server.test.mjs": "tests/server.test.mjs",
  "tests/ui-utils.test.mjs": "tests/ui-utils.test.mjs",
};
const bundle = { version: JSON.parse(readFileSync(`${root}/module.json`, "utf8")).version, files: {} };
for (const [key, rel] of Object.entries(files)) bundle.files[key] = readFileSync(`${root}/${rel}`, "utf8");
mkdirSync(`${root}/deploy`, { recursive: true });
writeFileSync(`${root}/deploy/afm-bundle.json`, JSON.stringify(bundle));
console.log("bundle", bundle.version, Object.keys(bundle.files).length, "arquivos");
