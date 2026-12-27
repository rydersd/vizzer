/*
 * The map page's scripts are moving to TypeScript one at a time. Tests that run
 * them in Node ask here for a script by its old name and get plain JavaScript
 * either way, so moving a script changes this list and no test.
 *
 * Node removes the types itself; nothing has to be installed or built. A moved
 * module joins the scope it is loaded into, as the old script did, so its
 * top-level names must be unique across the page and its types erasable.
 *
 *   node tests/constellation_node_loader.cjs preferences.js   prints the source
 */
const { existsSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const vm = require("node:vm");

const root = resolve(__dirname, "..");
const legacy = resolve(root, "src/vizzer/render/constellation");
const modules = resolve(root, "web/src/views/constellation");

// Old script name -> the modules that replaced it, in the order they load.
const MOVED = {
  "boot.js": ["boot.ts"],
};

function plain(file) {
  const { stripTypeScriptTypes } = require("node:module");
  if (!stripTypeScriptTypes) throw new Error("these tests need Node 22.13 or newer");
  const warn = process.emitWarning;
  process.emitWarning = () => {}; // the function is stable in use, but still marked experimental
  try {
    return stripTypeScriptTypes(readFileSync(resolve(modules, file), "utf8"))
      .replace(/^import\s[^;]*;[ \t]*$/gm, "")
      .replace(/^export\s+\{[^}]*\}[^;\n]*;?[ \t]*$/gm, "")
      .replace(/^export\s+(?=(async\s+)?(function|class|const|let|var)\b)/gm, "");
  } finally {
    process.emitWarning = warn;
  }
}

function source(name) {
  if (MOVED[name]) return MOVED[name].map(plain).join("\n");
  const file = resolve(legacy, name);
  if (!existsSync(file)) throw new Error(`unknown map script: ${name}`);
  return readFileSync(file, "utf8");
}

function load(context, name) {
  return vm.runInContext(source(name), context, { filename: name });
}

module.exports = { load, source, MOVED };
if (require.main === module) process.stdout.write(source(process.argv[2]));
