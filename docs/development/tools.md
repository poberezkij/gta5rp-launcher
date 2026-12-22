# Реестр инструментов

[Оркестрация, поиск и сжатие](../ai/README.md) · [Дизайн](../design-system/README.md)

Прочерк означает, что версия не выбрана. Отложенные кандидаты оценены по задаче и наличию аналога. Их установщики, лицензии, разрешения, обращения к окружению и сети не аттестованы. Наличие ссылки не разрешает установку.

Инструмент | Версия | Upstream | Статус | Назначение | Способ интеграции | Результат проверки
---|---|---|---|---|---|---
Cargo Audit|0.23.0|[GitHub](https://github.com/RustSec/rustsec)|CI|Уязвимости Cargo|rustsec.yml|Зафиксирован в workflow, локально отсутствует
Gitleaks|8.30.1|[GitHub](https://github.com/gitleaks/gitleaks)|CLI и CI|Секреты|fast.yml, Dev.ps1 audit|MIT, Windows x64 проверен, Linux ожидает CI
CodeQL|4.39.7 Action|[GitHub](https://github.com/github/codeql-action)|CI|Статический анализ|codeql.yml|Есть Rust, TS, Actions
Playwright|1.66.1|[GitHub](https://github.com/microsoft/playwright)|Действует|Edge|test:browser|39 тестов прошли
Just|-|[GitHub](https://github.com/casey/just)|Отложен|Команды|Dev.ps1|Дублирует PowerShell
Nextest|-|[GitHub](https://github.com/nextest-rs/nextest)|Отложен|Тесты Rust|cargo test|Сначала сравнить время и изоляцию тестов с общей DLL
Tracing|-|[GitHub](https://github.com/tokio-rs/tracing)|Транзитивно|События|Cargo.lock|Нет подписчика приложения, требуется политика удаления личных данных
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
cargo-machete|-|[GitHub](https://github.com/bnjbvr/cargo-machete)|Кандидат|Лишние crates|Вручную проверить build.rs|Нужен учёт Windows features
cargo-bloat|-|[GitHub](https://github.com/RazrFalcon/cargo-bloat)|Кандидат|Размер DLL|Build-Report|Нужна сборка с символами
axe-core|-|[GitHub](https://github.com/dequelabs/axe-core)|Кандидат|Доступность|После аудита пакета|Пока ручные проверки и Playwright
Storybook|-|[GitHub](https://github.com/storybookjs/storybook)|Отложен|Витрина|Playwright|Не выявлена задача для отдельной сборки
React Scan|-|[GitHub](https://github.com/aidenybai/react-scan)|Отклонён|Рендер|Нет|Интерфейс Svelte
Figma MCP|-|[GitHub](https://github.com/figma/mcp-server-guide)|Отложен|Макет|Нет|Нет подключённого макета

## Воспроизводимость локальной проверки

Для испытания использованы переносимые инструменты в игнорируемом obj. Без установки в систему и изменения пользовательского PATH. Пакет npm 11.6.2 проверен по SHA-512 реестра, запуск ci с --ignore-scripts. Rust GNU 1.100.1 и компоненты проверены по SHA-256 [манифеста](https://static.rust-lang.org/dist/2026-11-27/channel-rust-stable.toml). [WinLibs GCC 16.2.0 UCRT r3](https://github.com/brechtsanders/winlibs_mingw/releases/tag/16.2.0posix-23.1.3-14.0.0-ucrt-r3) без LLVM, SHA-256 3c69305081e4a647144339a936244fcf7d3d9e558319e1ad7be2cd2886d4b6a1.

[Gitleaks 8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1), объект тега 83d9cd684c87d95d656c1458ef04895a7f1cbd8e, Windows x64 ZIP SHA-256 d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e. Linux SHA-256 закреплён в fast.yml. Архив извлекается без установщика. Локальный режим git читает историю и конфигурацию, включая GITLEAKS_CONFIG и GITLEAKS_CONFIG_TOML. Запускать без секретов окружения с --redact. Сканер не требует GitHub-токена, в CI checkout не сохраняет учётные данные. Проверка хеша по тому же каналу подтверждает целостность загрузки, независимого аудита бинарника нет.
