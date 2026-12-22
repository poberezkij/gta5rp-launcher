import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { plan } from "../scripts/AgentPlan.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const [ui, rust, review] = JSON.parse(read("tasks/example.json"));

test("separate prompts precede independent review", () => {
  const waves = plan([review, ui, rust]);
  assert.deepEqual(waves.map(w => w.length), [2,1]);
  assert.match(waves[1][0], /Dependencies: ui, backend/);
  assert.match(waves[1][0], /Allowed Files: нет/);
  assert.equal(waves[0][0].split("\n").length, 14);
  assert.equal(plan([ui, {...rust, files:[ui.files[0].toUpperCase()]}]).length, 2);
});

test("reject invalid plans", () => {
  for (const tasks of [[review], [ui, ui], [{...ui, depends:["ui"]}], [{...ui, tests:""}],
    [{...ui, role:"unknown"}], [{...ui, files:["../x"]}]]) assert.throws(() => plan(tasks));
});

test("project agents use flat TOML strings and skills declare names", () => {
  assert.match(read(".codex/config.toml"), /^\[agents\]\r?\nmax_threads = 3\r?\nmax_depth = 1\s*$/);
  const agents = readdirSync(new URL("../.codex/agents/", import.meta.url));
  assert.equal(agents.length, 21);
  for (const file of agents) {
    const config = Object.fromEntries(read(".codex/agents/" + file).trim().split(/\r?\n/).map(line => {
      const [key, value] = line.split(" = ");
      return [key, JSON.parse(value)];
    }));
    assert.equal(config.name + ".toml", file);
    assert.ok(config.description && config.developer_instructions);
    if (file === "reviewer.toml") assert.equal(config.sandbox_mode, "read-only");
  }
  for (const skill of readdirSync(new URL("../.agents/skills/", import.meta.url))) {
    assert.ok(read(".agents/skills/" + skill + "/SKILL.md").replaceAll("\r","").startsWith("---\nname: " + skill + "\n"));
  }
});
