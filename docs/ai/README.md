# Инструменты разработки 5RP

На базе 673a995 есть скрипт карты и правила Ponytail. В таблице указаны результаты проверки описаний upstream и локальных файлов. Прочерк означает отсутствие выбранной версии. Сторонние пакеты, хуки и MCP в этом этапе не устанавливались. Проверка upstream не подтверждает безопасность поставки.

Инструмент | Версия | Upstream | Статус | Назначение | Способ интеграции | Результат проверки
---|---|---|---|---|---|---
Graphify | 0.9.132 в историческом замере | [Graphify-Labs](https://github.com/Graphify-Labs/graphify) | Опционально | Граф | scripts/Map-Architecture.py | В рабочем дереве агента CLI не найден, см. [методику](../ARCHITECTURE-0.9.18.md)
Ponytail | — | [DietrichGebert](https://github.com/DietrichGebert/ponytail) | Принципы применены | Минимальные изменения | AGENTS.md | Codex получает правила проекта без установки skill
RTK | — | [rtk-ai](https://github.com/rtk-ai/rtk) | Отложен | Фильтр вывода | Явный CLI после аудита | CLI не найден, совместимость Windows PowerShell и Codex не испытана
Superpowers | — | [obra](https://github.com/obra/superpowers) | Отложен | TDD и планирование | Локальные навыки | Пересечение с debugging и testing
Agent Conductor | — | [заявленный источник](https://github.com/eeeGen/agent-conductor) | Не подключён | Координация | Штатные роли и AgentPlan.mjs | Upstream подтвердить не удалось
Codex Token Optimizer | — | [HelloWorld668](https://github.com/HelloWorld668/codex-token-optimizer) | Отложен | Сжатие | token-efficiency | Зависит от сценария RTK
Headroom MCP | — | [headroomlabs-ai](https://github.com/headroomlabs-ai/headroom/blob/main/docs/content/docs/mcp.mdx) | Отложен | Сжатие контекста | Только после проверки восстановления оригинала | Не проверена сохранность диагностических деталей
Serena | — | [oraios](https://github.com/oraios/serena) | Отложен | Поиск символов | Пока rg и граф | Не проверено покрытие Svelte и Rust
Context7 | — | [upstash](https://github.com/upstash/context7) | Отложен | Документация | Пока первичные источники | Сетевые запросы требуют контроля состава
ast-grep | — | [ast-grep](https://github.com/ast-grep/ast-grep) | Кандидат | Поиск по синтаксису | Сначала просмотр совпадений | Нет текущей массовой замены
Beads | — | [gastownhall](https://github.com/gastownhall/beads) | Отложен | Зависимости задач | tasks/ в Git | Исходная ссылка steveyegge перенаправляет, отдельная база не требуется
Repomix | — | [yamadashy](https://github.com/yamadashy/repomix) | Отложен | Упаковка контекста | Пока ссылки на функции | Риск включения лишних файлов

До установки проверяй владельца, активность, лицензию, зафиксированные версию и SHA, установщик, права, доступ к окружению и токенам GitHub, сетевые адреса, передачу кода, опасные инструкции и конфликты. Изолированно проверь Windows, PowerShell и Codex на обезличенном примере. Запиши пользу и способ удаления. Не добавляй инструменты в сборку лаунчера.

## Сокращение вывода в PowerShell

Начни с git status --short, git diff --stat, git log -5 --oneline, rg -l с именем символа и git ls-files с путём раздела. Для Cargo из src-tauri используй cargo check -q, cargo test -q и cargo build -q, для Node указывай отдельный тест. При сбое повтори исходную команду без фильтров. В длинном журнале используй Select-String с -Context и проверь полный оригинал перед выводами.

Для сравнения на одной ревизии выполни `(git diff | Out-String).Length` и `(git diff --stat | Out-String).Length`. Это длины разных представлений в символах. Для оценки фильтра сравни также коды возврата, предупреждения и пути на одинаковом наборе ошибок. Для логов, документации, ответов инструментов и отчётов проверяй доступность исходника и точность цитирования. Расход лимита Codex этим способом не измеряется.
