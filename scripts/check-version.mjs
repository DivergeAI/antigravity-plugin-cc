#!/usr/bin/env node
// Fails if package.json, plugin.json and marketplace.json disagree on the version.
import fs from "node:fs";
const read = (p) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));
const pkg = read("package.json").version;
const plugin = read("plugins/antigravity/.claude-plugin/plugin.json").version;
const market = read(".claude-plugin/marketplace.json").plugins.find((p) => p.name === "antigravity").version;
if (pkg !== plugin || pkg !== market) {
  console.error(`Version mismatch: package.json ${pkg}, plugin.json ${plugin}, marketplace.json ${market}`);
  process.exit(1);
}
console.log(`Versions agree: ${pkg}`);
