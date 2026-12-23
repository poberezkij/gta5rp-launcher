import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";

const agentsDir = new URL("../.codex/agents/", import.meta.url);
const agents = readdirSync(agentsDir).filter(name => name.endsWith(".toml"));
const readOnly = new Set(agents.filter(name =>
  /^sandbox_mode = "read-only"$/m.test(readFileSync(new URL(name, agentsDir), "utf8"))
).map(name => name.slice(0, -5)));
const skills = readdirSync(new URL("../.agents/skills/", import.meta.url));

// First matching profile wins. Specific tasks precede general source directories.
const hints = {
  security: [/безопасност|security|угроз/, ["security-review"]],
  release: [/релиз|выпуск|release/, ["release"]],
  ux_inspector: [/аудит (?:ui|ux|интерфейса)|ревью (?:ui|ux|интерфейса)|\b(?:ui|ux) (?:review|audit)\b/, ["code-review", "ui-ux", "apple-hig", "accessibility"]],
  reviewer: [/ревью|\breview\b|проверить diff/, ["code-review"]],
  architect: [/архитектур|architecture/, ["architecture"]],
  debugger: [/диагностик|воспроизвести|debug/, ["debugging", "testing"]],
  planner: [/планировщик|план заданий/, ["token-efficiency"]],
  hig: [/\bhig\b/, ["apple-hig"]],
  accessibility: [/клавиатур|доступност[ьи] (интерфейс|экран|кноп|форм)|accessibility|a11y/, ["accessibility", "testing"]],
  performance: [/производительност|памят|performance/, ["optimization", "testing"]],
  tokens: [/токены тем|дизайн-систем|(?:tokens|theme)\.css/, ["design-system"]],
  design: [/дизайн|\bux\b/, ["ui-ux", "apple-hig"]],
  devops: [/\.github\/workflows|\bci\b/, ["security-review"]],
  tauri: [/\bipc\b|(?:^|\s)tauri\b|tauri\.conf\.json|src\/bridge|src-tauri\/src\/commands\.rs/, ["implementation", "security-review", "testing"]],
  refactor: [/рефактор|refactor/, ["architecture", "testing"]],
  rust: [/\brust\b|src-tauri|\.rs\b|cargo\.toml/, ["implementation", "testing"]],
  frontend: [/svelte|\bui\b|интерфейс|src\/(?:features|components|styles)|\.css\b/, ["implementation", "ui-ux", "testing"]],
  windows: [/windows|win32/, ["implementation", "testing"]],
  qa: [/тест|\btests?\b|\.spec\./, ["testing"]],
  docs: [/документаци|docs\/|readme\.md/, ["documentation"]]
};

function assignment(task) {
  const auto = task.role === "auto";
  let role = task.role;
  if (auto) {
    const text = [task.objective, task.scope, ...task.files].join(" ").toLowerCase();
    role = Object.keys(hints).find(name =>
      (!task.files.length || !readOnly.has(name)) && hints[name][0].test(text));
    if (!role) throw Error(task.id + ": укажите роль явно");
  }
  if (!agents.includes(role + ".toml")) throw Error("Неизвестная роль");
  let selected = task.skills;
  if (selected === "auto" || (auto && selected === undefined)) selected = hints[role]?.[1] ?? [];
  if (selected !== undefined && (!Array.isArray(selected) || selected.some(name => !skills.includes(name))
    || new Set(selected).size !== selected.length)) throw Error(task.id + ": проверьте skills");
  return { role, skills: selected };
}

function overlaps(a, b) {
  return a === b || a.startsWith(b + "/") || b.startsWith(a + "/");
}

function writePaths(task) {
  const paths = [];
  for (const file of task.files) {
    const normalized = file.normalize();
    if (normalized.split("/").some(part => !/^[\p{L}\p{N}_.-]+$/u.test(part) || part.endsWith(".") ||
      part.toUpperCase() === ".GIT" || /^(CON|PRN|AUX|NUL|(?:COM|LPT)[1-9¹²³])(?:\.|$)/i.test(part)))
      throw Error(task.id + ": требуется точный путь относительно проекта");
    const path = normalized.toLowerCase().toUpperCase();
    if (paths.some(other => overlaps(path, other))) throw Error("Конфликт путей в " + task.id);
    paths.push(path);
  }
  return paths;
}

const fields = {
  id: "Task ID", role: "Role", objective: "Objective", context: "Context",
  scope: "Scope", files: "Allowed Files", depends: "Dependencies",
  requirements: "Requirements", constraints: "Constraints",
  acceptance: "Acceptance Criteria", tests: "Required Tests", deliverables: "Deliverables"
};

function prompt(task) {
  const lines = [];
  for (const [key, label] of Object.entries(fields)) {
    const value = task[key];
    lines.push(label + ": " + (Array.isArray(value) ? value.join(", ") || "нет" : value));
    if (key === "role" && task.skills) lines.push("Skills: " + (task.skills.join(", ") || "нет"));
  }
  if (task.files.length && readOnly.has(task.role))
    lines.push("Warning: профиль read-only, для записи нужен другой исполнитель");
  lines.push("Forbidden Files: запись вне Allowed Files, секреты, профили и журналы пользователя",
    "Report Format: ID, SHA или без изменений, проверки и результаты, риски, блокеры");
  return lines.join("\n");
}

export function plan(tasks) {
  if (!Array.isArray(tasks) || !tasks.length) throw Error("Нужен список заданий");
  const pending = new Map();
  for (const task of tasks) {
    for (const key of Object.keys(fields)) {
      const item = task?.[key];
      const valid = value => typeof value === "string" && value.trim() && !/[\x00-\x1f\u2028\u2029]/.test(value);
      if (!(["files","depends"].includes(key) ? Array.isArray(item) && item.every(valid) : valid(item)))
        throw Error("Проверьте поле " + key);
    }
    if (!/^[a-z0-9_-]+$/.test(task.id) || pending.has(task.id)) throw Error("Недопустимый ID");
    pending.set(task.id, { ...task, paths: writePaths(task), ...assignment(task) });
  }
  for (const task of pending.values()) {
    const seen = new Set();
    for (const id of task.depends) {
      if (!pending.has(id)) throw Error(task.id + ": неизвестная зависимость " + id);
      if (seen.has(id)) throw Error(task.id + ": повтор зависимости " + id);
      seen.add(id);
    }
  }
  const waves = [];
  while (pending.size) {
    const files = [];
    const wave = [];
    for (const task of pending.values()) {
      if (task.depends.some(id => pending.has(id))) continue;
      if (task.paths.some(path => files.some(other => overlaps(path, other)))) continue;
      files.push(...task.paths);
      wave.push(task);
      if (wave.length === 3) break;
    }
    if (!wave.length) throw Error("Цикл блокирует задания " + [...pending.keys()].join(", "));
    waves.push(wave.map(prompt));
    for (const task of wave) pending.delete(task.id);
  }
  return waves;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tasks = JSON.parse(readFileSync(process.argv[2], "utf8").replace(/^\uFEFF/, ""));
  plan(tasks).forEach((wave, i) => console.log("## Этап " + (i + 1) + "\n\n" + wave.join("\n\n")));
}
