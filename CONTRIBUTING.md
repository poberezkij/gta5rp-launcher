# Работа с 5RP Launcher

Прочитайте [правила проекта](AGENTS.md), [карту](docs/ARCHITECTURE.md) и [подготовку Windows](docs/DEVELOPMENT.md). Для UI используйте [дизайн-систему](DESIGN.md). Начните с воспроизведения и теста на изолированных данных. Сохраните незавершённые правки владельца. Не включайте в PR профили, секреты, локальные пути и реальные журналы.

## Команды PowerShell 7.3+

Запускайте из корня, например `./Dev.ps1 doctor`. Для Windows GNU выберите Rust stable x86_64-pc-windows-gnu, MinGW x64 и Node 24. Обёртка использует PATH текущего процесса и настройки scripts/Initialize-Rust.ps1. Глобальных установок нет.

| Аргумент | Действие |
|---|---|
| doctor | Показывает пути CLI. Псевдоним WindowsApps для Python ещё не означает рабочий интерпретатор |
| setup | npm ci пересоздаёт node_modules без lifecycle-скриптов, Cargo получает пакеты по lock |
| dev | Однократная сборка и локальный Vite preview без родных команд Tauri. Для имитации IPC используйте фикстуры Playwright |
| build | Сборка EXE в out/check и проверка dist |
| check | Штатный Check.ps1 и контроль dist. Edge запускается отдельно |
| test | Node, Vitest, Vite, Playwright в Edge, Cargo release. Для отдельного процесса на каждый Rust-тест используйте `./Dev.ps1 test -Nextest` |
| lint | svelte-check, rustfmt и Clippy. Сначала соберите dist |
| format | Переформатирует Rust, включая portable.rs. Проверьте diff |
| bench | Три запуска WebView2 и навигация на собранном EXE в одноразовых профилях |
| audit | Gitleaks из PATH, npm audit и cargo-audit. Требуются установленные CLI и сеть для баз уязвимостей |
| graph | [Graphify](docs/development/graphify.md) для HEAD при наличии CLI и Python с модулем graphify. Иначе метрики рабочего дерева после setup |
| release | Check.ps1 -Release с чистым деревом и предыдущей сборкой, проверка dist и предпросмотр текста. Без подписи и публикации |

Проверка опциональных [RTK и ast-grep](docs/ai/README.md) в doctor сверяет хеши EXE. Для графа проверяется ревизия. Если менялись файлы после последнего коммита, проверяйте их отдельно.

После изменения структуры сверяйте свежий отчёт `node scripts/Architecture-Metrics.mjs` с исходным. В mostDecisions указаны ветвления функций без учёта вложенных функций. Для Svelte номер строки отсчитывается от начала блока скрипта. identicalBodies показывает точные повторы тел из нескольких инструкций. Оба списка помогают при ревью и не блокируют сборку.

[Локальная сверка сборки](docs/releases/verification.md) · [Матрица проверок](docs/testing/TESTING.md) · [Решения](docs/decisions/0001-toolchain.md) · [Реестр](docs/development/tools.md) · [План](ROADMAP.md) · [Отчёт о модернизации](docs/audits/infrastructure-2.md)
