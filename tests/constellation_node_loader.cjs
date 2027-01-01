/*
 * The map page is one bundle built from the modules in web/src/views/constellation.
 * Tests that run a part of it in Node ask here for that part by name and get plain
 * JavaScript; nothing has to be installed or built.
 *
 * A module joins the scope it is loaded into, so its top-level names must be unique
 * across the page and its types erasable. A test may load one module without the
 * one that owns a variable it changes; the setter then writes the test's variable.
 *
 *   node tests/constellation_node_loader.cjs preferences.js   prints the source
 *   node tests/constellation_node_loader.cjs --page           prints all of it, in order
 */
const { existsSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const vm = require("node:vm");

const modules = resolve(__dirname, "../web/src/views/constellation");

// Names that stand for something other than one file in engine/.
const PARTS = {
  "boot.js": ["boot.ts"],
  "preferences.js": ["engine/appearance.js", "engine/preferences.js"],
  "views.js": ["drawings.ts", "engine/views.js"],
};
const IMPORT = /^import\s[^;]*;[^\n]*$/gm;

function plain(file) {
  const { stripTypeScriptTypes } = require("node:module");
  if (!stripTypeScriptTypes) throw new Error("these tests need Node 22.13 or newer");
  let text = readFileSync(resolve(modules, file), "utf8");
  if (file.endsWith(".ts")) {
    const warn = process.emitWarning;
    process.emitWarning = () => {}; // the function is stable in use, but still marked experimental
    try {
      text = stripTypeScriptTypes(text);
    } finally {
      process.emitWarning = warn;
    }
  }
  const setters = [...new Set((text.match(IMPORT) || []).join("\n").match(/\bset[A-Z]\w*/g) || [])];
  const own = setters.map((name) => {
    const variable = name[3].toLowerCase() + name.slice(4);
    return `if(typeof ${name}==='undefined')globalThis.${name}=value=>${variable}=value;\n`;
  }).join("");
  return own + text.replace(IMPORT, "")
    .replace(/^export\s+\{[^}]*\}[^;\n]*;?[ \t]*$/gm, "")
    .replace(/^export\s+(?=(async\s+)?(function|class|const|let|var)\b)/gm, "")
    .trimStart();
}

// Every module imports the one that runs before it first, back to the start.
function order() {
  const files = [];
  for (let name = "bootstrap.js"; name;) {
    files.unshift(name);
    const text = readFileSync(resolve(modules, "engine", name), "utf8");
    name = /^import\s[^;]*?"\.\/([\w.]+)";/.exec(text)?.[1];
  }
  return files;
}

function source(name) {
  const files = PARTS[name] || [`engine/${name}`];
  if (!files.every((file) => existsSync(resolve(modules, file)))) throw new Error(`unknown map script: ${name}`);
  return files.map(plain).join("\n");
}

function load(context, name) {
  return vm.runInContext(source(name), context, { filename: name });
}

const page = () => order().map(source).join("\n");

module.exports = { load, order, page, source };
if (require.main === module) process.stdout.write(process.argv[2] === "--page" ? page() : source(process.argv[2]));
