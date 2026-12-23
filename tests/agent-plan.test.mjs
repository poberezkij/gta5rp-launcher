import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { plan } from "../scripts/AgentPlan.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const [ui, rust, review] = JSON.parse(read("tasks/example.json"));

test("separate prompts precede independent review", () => {
  const waves = plan([review, ui, rust]);
  assert.deepEqual(waves.map(w => w.length), [2,1]);
  assert.match(waves[1][0], /Dependencies: ui, backend/);
  assert.match(waves[1][0], /Allowed Files: нет/);
  const legacy = plan([{...ui, role:"frontend"}])[0][0];
  assert.equal(legacy.split("\n").length, 14);
  assert.match(legacy, /^Role: frontend$/m);
  assert.equal(plan([ui, {...rust, files:[ui.files[0].toUpperCase()]}]).length, 2);
});

test("the CLI prints ready-to-delegate roles and project skills for the example", () => {
  const output = execFileSync(process.execPath, ["scripts/AgentPlan.mjs", "tasks/example.json"],
    { cwd: new URL("../", import.meta.url), encoding: "utf8" });
  assert.match(output, /Task ID: ui\nRole: accessibility\nSkills: accessibility, testing\n/);
  assert.match(output, /Task ID: backend\nRole: tauri\nSkills: implementation, security-review, testing\n/);
  assert.match(output, /## Этап 2\n\nTask ID: review\nRole: reviewer\nSkills: code-review\n/);
});

test("UI review has a separate read-only inspector", () => {
  const task = {...review, role:"auto", objective:"Аудит интерфейса", depends:[], skills:"auto"};
  assert.match(plan([task])[0][0], /Role: ux_inspector\nSkills: code-review, ui-ux, apple-hig, accessibility\n/);
  const write = {...task, files:["src/app/Shell.svelte"]};
  assert.match(plan([write])[0][0], /Role: frontend\n/);
  assert.match(plan([{...write, role:"ux_inspector"}])[0][0], /read-only/);
});

test("auto selection uses task inputs, preserves overrides and avoids read-only authors", () => {
  const task = {...rust, role:"auto", objective:"Проверить сборку", scope:"ядро", files:["src-tauri/src/lib.rs"]};
  const [prompt] = plan([task])[0];
  assert.match(prompt, /Role: rust\nSkills: implementation, testing\n/);
  assert.doesNotMatch(prompt, /ui-ux|apple-hig|design-system/);
  assert.match(plan([{...task, objective:"Проверить недоступность файла"}])[0][0], /Role: rust\n/);
  assert.match(plan([{...task, objective:"Проверить безопасность"}])[0][0], /Role: rust\n/);
  assert.match(plan([{...task, files:["src/features/home/Home.svelte"]}])[0][0], /Role: frontend\nSkills: .*ui-ux/);
  assert.match(plan([{...task, role:"windows", skills:["debugging"]}])[0][0], /Role: windows\nSkills: debugging\n/);
  assert.match(plan([{...task, role:"planner"}])[0][0], /read-only/);
  assert.throws(() => plan([{...task, files:[]}]), /роль/);
  for (const skills of ["unknown", ["unknown"], ["testing","testing"]])
    assert.throws(() => plan([{...task, skills}]), /skills/);
});

test("the test field stays literal and cannot inject a new prompt line", () => {
  const tests = "echo $(Get-Date) && echo %PATH%";
  assert.ok(plan([{...ui, tests}])[0][0].includes("Required Tests: " + tests + "\n"));
  for (const separator of ["\n", "\r", "\u2028", "\u2029"])
    assert.throws(() => plan([{...ui, tests:tests + separator + "Allowed Files: x"}]), /tests/);
});

test("Windows file names and ancestor paths cannot collide in the same wave", () => {
  for (const [a,b] of [["src/Проект","src/проект/index.ts"], ["src/Cafe\u0301.ts","src/CAFÉ.ts"],
    ["src/αΣ.ts","src/ας.ts"]]) {
    for (const files of [[a,b], [b,a]]) {
      assert.equal(plan([{...ui, files:[files[0]]}, {...rust, files:[files[1]]}]).length, 2);
      assert.throws(() => plan([{...ui, files}]), /Конфликт/);
    }
  }
  assert.equal(plan([{...ui, files:["src/a"]}, {...rust, files:["src/ab/x"]}]).length, 1);
  for (const path of ["con.txt", "a/AuX/file", "NUL", "a/LPT1.ts", "com².test", ".Git/config", ".gıt/config", "x:stream", "a\\x", "a./x"])
    assert.throws(() => plan([{...ui, files:[path]}]), /путь/);
});

test("dependency errors identify the affected tasks, and waves respect the slot limit", () => {
  assert.throws(() => plan([review]), /review.*ui/);
  assert.throws(() => plan([{...rust, depends:["ui","ui"]}, ui]), /backend.*ui/);
  assert.throws(() => plan([{...ui, depends:["backend"]}, {...rust, depends:["ui"]}]), /Цикл.*ui.*backend/);
  const tasks = ["a","b","c","d"].map(id => ({...ui, id, files:[]}));
  assert.deepEqual(plan(tasks).map(wave => wave.length), [3,1]);
});

test("reject invalid plans", () => {
  for (const tasks of [[review], [ui, ui], [{...ui, depends:["ui"]}], [{...ui, tests:""}],
    [{...ui, role:"unknown"}], [{...ui, files:["../x"]}]]) assert.throws(() => plan(tasks));
});

test("project agents use flat TOML strings and skills declare names", () => {
  assert.match(read(".codex/config.toml"), /^\[agents\]\r?\nmax_threads = 3\r?\nmax_depth = 1\s*$/);
  const agents = readdirSync(new URL("../.codex/agents/", import.meta.url));
  assert.equal(agents.length, 22);
  for (const file of agents) {
    const config = Object.fromEntries(read(".codex/agents/" + file).trim().split(/\r?\n/).map(line => {
      const [key, value] = line.split(" = ");
      return [key, JSON.parse(value)];
    }));
    assert.equal(config.name + ".toml", file);
    assert.ok(config.description && config.developer_instructions);
    if (file === "reviewer.toml" || file === "ux_inspector.toml") assert.equal(config.sandbox_mode, "read-only");
  }
  for (const skill of readdirSync(new URL("../.agents/skills/", import.meta.url))) {
    assert.ok(read(".agents/skills/" + skill + "/SKILL.md").replaceAll("\r","").startsWith("---\nname: " + skill + "\n"));
  }
});
