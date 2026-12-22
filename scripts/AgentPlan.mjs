import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";

const agents = readdirSync(new URL("../.codex/agents/", import.meta.url));
const fields = {
  id: "Task ID", role: "Role", objective: "Objective", context: "Context",
  scope: "Scope", files: "Allowed Files", depends: "Dependencies",
  requirements: "Requirements", constraints: "Constraints",
  acceptance: "Acceptance Criteria", tests: "Required Tests", deliverables: "Deliverables"
};

export function plan(tasks) {
  if (!Array.isArray(tasks) || !tasks.length) throw Error("Нужен список заданий");
  const pending = new Map();
  for (const task of tasks) {
    for (const key of Object.keys(fields)) {
      const item = task[key];
      const valid = value => typeof value === "string" && value.trim() && !/[\r\n]/.test(value);
      if (!(["files","depends"].includes(key) ? Array.isArray(item) && item.every(valid) : valid(item)))
        throw Error("Проверьте поле " + key);
    }
    if (!/^[a-z0-9_-]+$/.test(task.id) || pending.has(task.id)) throw Error("Недопустимый ID");
    if (!agents.includes(task.role + ".toml")) throw Error("Неизвестная роль");
    for (const file of task.files) {
      if (file.split("/").some(part => !/^[\p{L}\p{N}_.-]+$/u.test(part) || part.endsWith(".") || /^\.git$/i.test(part)))
        throw Error("Требуется точный путь относительно проекта");
    }
    pending.set(task.id, task);
  }
  const done = new Set();
  const waves = [];
  while (pending.size) {
    const files = new Set();
    const wave = [];
    for (const task of pending.values()) {
      if (!task.depends.every(id => done.has(id))) continue;
      const paths = task.files.map(file => file.normalize().toLowerCase());
      if (paths.some(path => files.has(path))) continue;
      paths.forEach(path => files.add(path));
      const lines = Object.entries(fields).map(([key,label]) => {
        const value = task[key];
        return label + ": " + (Array.isArray(value) ? value.join(", ") || "нет" : value);
      });
      lines.push("Forbidden Files: запись вне Allowed Files, секреты, профили и журналы пользователя",
        "Report Format: ID, SHA или без изменений, проверки и результаты, риски, блокеры");
      wave.push(lines.join("\n"));
      pending.delete(task.id);
      if (wave.length === 3) break;
    }
    if (!wave.length) throw Error("Цикл или неизвестная зависимость");
    waves.push(wave);
    for (const task of tasks) if (!pending.has(task.id)) done.add(task.id);
  }
  return waves;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tasks = JSON.parse(readFileSync(process.argv[2], "utf8").replace(/^\uFEFF/, ""));
  plan(tasks).forEach((wave, i) => console.log("## Этап " + (i + 1) + "\n\n" + wave.join("\n\n")));
}
