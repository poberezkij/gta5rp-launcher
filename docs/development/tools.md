# Реестр инструментов

[Оркестрация, поиск и сжатие](../ai/README.md) · [Продолжение таблицы для дизайна, HIG и Fluent](../design-system/README.md)

Прочерк означает, что версия не выбрана. Отложенные кандидаты оценены по задаче и наличию аналога. Их установщики, лицензии, разрешения, обращения к окружению и сети не аттестованы. Наличие ссылки не разрешает установку.

Инструмент | Версия | Upstream | Статус | Назначение | Способ интеграции | Результат проверки
---|---|---|---|---|---|---
Graphify|0.9.132|[GitHub](https://github.com/Graphify-Labs/graphify/tree/2229fd5871a460d383406b889fe3ba1f7108a418)|Локально|Граф кода|[Dev.ps1 graph](graphify.md)|204 файла, проверен запрос checked_paths
RTK OSS|1.4.0|[GitHub](https://github.com/rtk-ai/rtk/tree/53db0fe8254ac6589b4c7f8ff8e4d00b880a3a56)|Локально|Сжатие вывода|AIOutput.mjs|Файлы src 6293 → 2608 байт на b08ff19, исходники журналов доступны
ast-grep|0.51.4|[GitHub](https://github.com/ast-grep/ast-grep/tree/b4e26d34ab208745f5af446b287c6939d6c59b9c)|Локально|Структурный поиск|AIOutput.mjs ast|Поиск Rust и TS, diff замены без записи
Ponytail|c018488|[GitHub](https://github.com/DietrichGebert/ponytail)|Принципы|Ограничение объёма изменений|AGENTS.md|Переиспользованы IPC, локальные компоненты и штатная запись
Superpowers|522986d|[GitHub](https://github.com/obra/superpowers)|Приёмы|Разработка через тесты и ревью|tasks и Skills|Отдельный плагин не установлен
Agent Conductor|06bdcf1|[GitHub](https://github.com/eeeGen/agent-conductor)|Отклонён|Оркестрация|Codex и AgentPlan|Два цикла независимой работы в worktree
Codex Token Optimizer|dd2129d|[GitHub](https://github.com/HelloWorld668/codex-token-optimizer)|Отклонён|Контекст|token-efficiency|Дублирует процесс
Headroom MCP|28b0393|[GitHub](https://github.com/headroomlabs-ai/headroom)|Отклонён|Сжатие ответов|Локальные журналы|Исключён промежуточный прокси
Serena|bb82fdf|[GitHub](https://github.com/oraios/serena)|Отложена|Символы|Граф и ast-grep|Не аттестованы языковые серверы
Context7|58bb4de|[GitHub](https://github.com/upstash/context7)|Отклонён|Документация|Первичные источники|Не подключали внешнюю обработку запросов
Beads|d021f43|[GitHub](https://github.com/gastownhall/beads)|Отклонён|Задачи|tasks и Git|Дублирование хранилищ
Repomix|f1ce6d6|[GitHub](https://github.com/yamadashy/repomix)|Отклонён|Подготовка контекста|Ссылки на код|Сводная выгрузка не нужна
Cargo Audit|0.23.0|[GitHub](https://github.com/RustSec/rustsec)|Локально и CI|Уязвимости Cargo|Dev.ps1 audit, rustsec.yml|501 пакет, 0 уязвимостей, 3 предупреждения
Gitleaks|8.30.1|[GitHub](https://github.com/gitleaks/gitleaks)|CLI и CI|Секреты|fast.yml, Dev.ps1 audit|MIT, Windows x64 проверен, Linux ожидает CI
CodeQL|4.39.7 Action|[GitHub](https://github.com/github/codeql-action)|CI|Статический анализ|codeql.yml|Есть Rust, TS, Actions
Playwright|1.66.1|[GitHub](https://github.com/microsoft/playwright)|Действует|Edge|test:browser|Проверены темы, клавиатура и восстановление
Just|-|[GitHub](https://github.com/casey/just)|Отложен|Команды|Dev.ps1|Дублирует PowerShell
Nextest|0.9.154|[GitHub](https://github.com/nextest-rs/nextest/tree/9849ad24192005e6bea8180681ceb80686fcd5ee)|Локально|Тесты Rust|Dev.ps1 test -Nextest|130 прошли в отдельных процессах, 11 исключены по умолчанию
Tracing|-|[GitHub](https://github.com/tokio-rs/tracing)|Транзитивно|События|Cargo.lock|В приложении ограниченная очередь кодов без подписчика tracing и свободного текста
Criterion|-|[GitHub](https://github.com/criterion-rs/criterion.rs)|Кандидат|Микрозамеры|После профиля|Нет выделенной горячей функции
Flamegraph|-|[GitHub](https://github.com/flamegraph-rs/flamegraph)|Отложен|CPU|Разовый профиль|Потребность в повышении прав не обоснована
Tracy|-|[GitHub](https://github.com/wolfpld/tracy)|Отложен|Трассы|Отдельная сборка|Не добавлять агент в EXE
Tokio Console|-|[GitHub](https://github.com/tokio-rs/console)|Отложен|Async|Не подключён|Опрос на потоках, reqwest blocking
Knip|-|[GitHub](https://github.com/webpro-nl/knip)|Кандидат|Лишние пакеты|Пилот на Svelte|Уже есть проверка достижимости модулей
Biome|-|[GitHub](https://github.com/biomejs/biome)|Отложен|Формат|Ручное ревью|Нужна проверка Svelte без массового diff
Cargo Deny|-|[GitHub](https://github.com/EmbarkStudios/cargo-deny)|Кандидат|Лицензии|После перечня разрешённых лицензий|Частично дублирует RustSec
OSV-Scanner|-|[GitHub](https://github.com/google/osv-scanner)|Отложен|Уязвимости|RustSec и npm audit|Пересечение проверок
Semgrep|-|[GitHub](https://github.com/semgrep/semgrep)|Отложен|Анализ кода|CodeQL|Нет специальных правил проекта
Scorecard|-|[GitHub](https://github.com/ossf/scorecard)|Отложен|Практики GitHub|Отдельный аудит|Не изменяли права репозитория
Cargo Fuzz|-|[GitHub](https://github.com/rust-fuzz/cargo-fuzz)|Кандидат|Парсеры|Изолированный harness|Нужна оценка отдельного toolchain
Proptest|-|[GitHub](https://github.com/proptest-rs/proptest)|Кандидат|Свойства|Границы адресов|Сначала фиксированные примеры
Insta|-|[GitHub](https://github.com/mitsuhiko/insta)|Отложен|Снимки|Обычные assert|Небольшие контракты
Cargo Mutants|-|[GitHub](https://github.com/sourcefrog/cargo-mutants)|Отложен|Качество тестов|Разовый запуск|Многократная сборка дорогая
Mise|-|[GitHub](https://github.com/jdx/mise)|Отложен|Версии|doctor|Дополнительный менеджер
Lefthook|-|[GitHub](https://github.com/evilmartians/lefthook)|Отложен|Git hooks|CI|Не изменять локальные hooks
Renovate|-|[GitHub](https://github.com/renovatebot/renovate)|Отклонён|Обновления|Dependabot|Дублирование
Release Please|-|[GitHub](https://github.com/googleapis/release-please)|Отклонён|Версии|Штатная подпись|Конфликт с верификацией выпуска
Git Cliff|-|[GitHub](https://github.com/orhun/git-cliff)|Отложен|История|release-notes.md|Существующий формат читает приложение
Dependency Cruiser|-|[GitHub](https://github.com/sverweij/dependency-cruiser)|Отложен|Границы|Architecture-Metrics|Есть анализ Svelte и TS
jscpd|-|[GitHub](https://github.com/kucherenko/jscpd)|Кандидат|Дубликаты|Сначала отчёт|Нет исходного уровня
cargo-machete|-|[GitHub](https://github.com/bnjbvr/cargo-machete)|Кандидат|Лишние crates|deny(unused_crate_dependencies) в lib.rs|Отдельная проверка build.rs и Windows features при изменении манифеста
cargo-bloat|-|[GitHub](https://github.com/RazrFalcon/cargo-bloat)|Кандидат|Размер DLL|Build-Report|Нужна сборка с символами
axe-core|4.14.1|[GitHub](https://github.com/dequelabs/axe-core/tree/c3f48c6357ceafa6677492091adbf89a72cad527)|В тестах|Доступность|Edge, Playwright|Контраст, фокус, структура шести разделов, диагностика и меню
Storybook|-|[GitHub](https://github.com/storybookjs/storybook)|Отложен|Витрина|Playwright|Не выявлена задача для отдельной сборки
React Scan|-|[GitHub](https://github.com/aidenybai/react-scan)|Отклонён|Рендер|Нет|Интерфейс Svelte
Figma MCP|-|[GitHub](https://github.com/figma/mcp-server-guide)|Отложен|Макет|Нет|Нет подключённого макета

Для AI-кандидатов с указанной ревизией см. [проверенные документы и ограничения](../ai/README.md). Ревизия отложенного проекта обозначает исследованный материал. Исполняемые файлы таких проектов не устанавливались.

## Воспроизводимость локальной проверки

Для испытания использованы переносимые инструменты в игнорируемом obj. Без установки в систему и изменения пользовательского PATH. Пакет npm 11.6.2 проверен по SHA-512 реестра, запуск ci с --ignore-scripts. Rust GNU 1.100.1 и компоненты проверены по SHA-256 [манифеста](https://static.rust-lang.org/dist/2026-11-27/channel-rust-stable.toml). [WinLibs GCC 16.2.0 UCRT r3](https://github.com/brechtsanders/winlibs_mingw/releases/tag/16.2.0posix-23.1.3-14.0.0-ucrt-r3) без LLVM, SHA-256 3c69305081e4a647144339a936244fcf7d3d9e558319e1ad7be2cd2886d4b6a1.

[Gitleaks 8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1), объект тега 83d9cd684c87d95d656c1458ef04895a7f1cbd8e, Windows x64 ZIP SHA-256 d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e. Linux SHA-256 закреплён в fast.yml. Архив извлекается без установщика. Локальный режим git читает историю и конфигурацию, включая GITLEAKS_CONFIG и GITLEAKS_CONFIG_TOML. Запускать без секретов окружения с --redact. Сканер не требует GitHub-токена, в CI checkout не сохраняет учётные данные. Проверка хеша по тому же каналу подтверждает целостность загрузки, независимого аудита бинарника нет.

Для Windows x64 использованы отдельные EXE без установки служб и изменения PATH системы. CLI Rust имеют лицензирование MIT или Apache-2.0. Сверяйте архив до извлечения.

- [cargo-audit 0.23.0](https://github.com/rustsec/rustsec/releases/tag/cargo-audit/v0.23.0) ZIP MSVC, SHA-256 aafeb61206730029601a72e669a12231f8674427e6248d02f6cb382cb36d56b4. Использована публичная база RustSec, без исправления lock. Отмечены [zvariant](https://rustsec.org/advisories/RUSTSEC-2026-0370.html), [zbus_names](https://rustsec.org/advisories/RUSTSEC-2026-0371.html) и [zvariant_derive](https://rustsec.org/advisories/RUSTSEC-2026-0372.html) как неподдерживаемые. В выводе cargo tree --locked --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-gnu их нет. Предупреждения остаются включёнными.
- [cargo-nextest 0.9.154](https://github.com/nextest-rs/nextest/releases/tag/cargo-nextest-0.9.154) ZIP MSVC, SHA-256 5e12f72b603894c6e0a2b2b8c4421e1a3009633ff6ef49be8c85be61f43a9e83. Обычная проверка оставляет cargo test. Дополнительный локальный прогон выполнен с --locked --release --test-threads 2 и CARGO_NET_OFFLINE=true. Инструмент запускает тестируемый код с правами текущего процесса, включая операции с тестовым разделом HKCU.
- axe-core 4.14.1, MPL-2.0, целостность в package-lock.json. Установка npm с --ignore-scripts. Только devDependency. Во время теста Playwright обслуживает скрипт из памяти на локальном origin, внешние запросы заблокированы. Проверка не требует отключения CSP.
