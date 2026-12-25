import { readFile, readdir } from "node:fs/promises";
import { DefaultRubyVM } from "@ruby/wasm-wasi/dist/node";
import { snapshotHash } from "../client/src/export.js";
import { checkExportActions } from "../tests/export-actions.mjs";

const wasm = await readFile("node_modules/@ruby/3.4-wasm-wasi/dist/ruby+stdlib.wasm");
const { vm } = await DefaultRubyVM(await WebAssembly.compile(wasm));
const rubyString = (text) => `"${Buffer.from(text).toString("base64")}".unpack1("m0").force_encoding("UTF-8")`;
async function sources(path) {
  const list = [];
  for (const item of await readdir(path, { withFileTypes: true })) {
    if (item.isDirectory()) list.push(...await sources(`${path}/${item.name}`));
    else if (item.name.endsWith(".rb")) list.push(`${path}/${item.name}`);
  }
  return list;
}
const rubyFiles = ["plugin.rb", ...await sources("lib"), ...await sources("app/controllers"), ...await sources("config"), ...await sources("spec"), ...await sources("tests")];
for (const file of rubyFiles) {
  const source = await readFile(file, "utf8");
  vm.eval(`RubyVM::InstructionSequence.compile(${rubyString(source)}, ${rubyString(file)})`);
}
console.log(`Syntax checked ${rubyFiles.length} Ruby files using CRuby 3.4 WASM.`);
for (const file of ["lib/discourse_redline/history.rb", "lib/discourse_redline/access.rb", "tests/history_test.rb"]) vm.eval(await readFile(file, "utf8"));
vm.eval(await readFile("tests/controller_fixtures.rb", "utf8"));
vm.eval(`$plugin_fixture.instance_eval(${rubyString(await readFile("plugin.rb", "utf8"))}, "plugin.rb")`);
vm.eval(await readFile("app/controllers/discourse_redline/comparisons_controller.rb", "utf8"));
vm.eval(await readFile("tests/entry_points_test.rb", "utf8"));
console.log(`${vm.eval("$redline_tests").toString()} standalone Ruby tests passed.`);
await checkExportActions(vm);
const erb = await readFile("app/views/discourse_redline/comparisons/show.html.erb", "utf8");
vm.eval(`require "erb"; RubyVM::InstructionSequence.compile(ERB.new(${rubyString(erb)}).src)`);
console.log("Rails viewer ERB syntax checked.");
// Cross-runtime hash check guards the share/export contract, including Unicode.
const raw = "José\r\nZoë ⚖️\u2028", cooked = `<p>${raw}</p>`;
const actual = vm.eval(`Digest::SHA256.hexdigest(JSON.generate([${rubyString(raw)}, ${rubyString(cooked)}]))`).toString();
if (actual !== await snapshotHash({ raw, cooked })) throw new Error("Ruby and JavaScript hash formats disagree");
console.log("Ruby and JavaScript snapshot hashes agree.");
