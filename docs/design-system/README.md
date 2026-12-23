# Проверка интерфейса

1. Зафиксируйте задачу, ревизию, тему, размер окна, DPI и версию Edge. На одинаковых фиктивных данных сделайте снимок до изменения. Сравните варианты по числу действий до запуска и видимости выбранного сервера.
2. Примените [систему проекта](../../DESIGN.md). Уберите лишние градиенты, повторные рамки и анимацию ради украшения. [Ресурсы Apple](https://developer.apple.com/design/resources/) служат визуальным справочником. [Liquid Glass](https://developer.apple.com/documentation/TechnologyOverviews/liquid-glass) рассматривайте только для вспомогательных слоёв навигации и меню. Не накладывайте размытие на таблицы и не делайте его обязательным.
3. В Windows 10 и 11 проверьте масштаб 100, 125 и 150%, системную контрастную тему, выключенную прозрачность, уменьшенное движение, Narrator, Tab, Shift+Tab, Enter и Escape. Сверьте [Fluent 2](https://fluent2.microsoft.design/accessibility) и [WCAG 2.2](https://www.w3.org/TR/WCAG22/). Цели контраста составляют 4,5 к 1 для обычного текста, 3 к 1 для крупного текста и значимых границ контролов. Измеряйте итоговые цвета с учётом подложки.
4. После сборки frontend выполните из корня команду ниже. Playwright запускает локальный preview и Edge. Тест блокирует внешнюю сеть и подменяет Tauri.

```powershell
node node_modules/@playwright/test/cli.js test tests/browser/branding.spec.ts
```

Тесты бренда проверяют 1320×820, 850×620 и 960×720 в разных темах. Проверка клавиатуры отдельно сравнивает PNG навигации внутри одного запуска. При смене фокуса снимок должен измениться и восстановиться при возврате. Вложение navigation-<тема> доступно в результатах Playwright. Постоянные изменения навигации проверяйте визуально.

Для центра диагностики Playwright сравнивает область компонента с [тремя эталонными снимками](../../tests/browser/diagnostics.spec.ts-snapshots) в Windows при 960×620 после загрузки шрифтов. axe-core проверяет центр в трёх темах и изолированном режиме. Ошибки serious и critical останавливают тест. Проверки deviceScaleFactor 1,25, 1,5 и 2 в Edge при 850×620 охватывают перенос текста и фокус после раскрытия JSON. Для системного масштабирования, нативных окон и Narrator нужен отдельный проход.

При изменении экрана изучите actual, expected и diff в результатах Playwright. Если изменение принято, на тестовой Windows обновите целевые снимки командой `node node_modules/@playwright/test/cli.js test diagnostics --update-snapshots`. Просмотрите все три изображения и повторите тест без обновления. Не перезаписывайте эталоны автоматически в CI.

5. Сопоставьте реальные снимки до и после при одинаковом DPI. Попросите независимого рецензента проверить обрезку, порядок акцентов, видимость фокуса и перекрытия. Запишите расхождения с шагами воспроизведения. Для эффектов измерьте время кадра, CPU, GPU и память лаунчера с дочерними WebView2 при прокрутке и после сворачивания. Edge с подменой IPC не покрывает системное окно.

## Реестр источников и инструментов

Сверены открытые описания и область применения. Прочерк означает отсутствие закреплённой версии. Внешний код не устанавливался, безопасность скриптов и совместимость конкретных релизов не подтверждены. Интеграция внешних методик ручная через этапы [локального навыка](../../.agents/skills/apple-hig/SKILL.md). Перед запуском стороннего кода проверьте конкретную ревизию, лицензию, сетевые обращения и права записи. Не передавайте исходники сторонним сервисам.

Инструмент | Версия | Upstream | Статус | Назначение | Способ интеграции | Результат проверки
---|---|---|---|---|---|---
Apple HIG | — | [Apple](https://developer.apple.com/design/human-interface-guidelines/) | справочник | иерархия | apple-hig | рекомендации адаптированы под Windows
Fluent | 2 | [Microsoft](https://fluent2.microsoft.design/accessibility) | справочник | доступность | ручной обход | применимо к клавиатуре и контрасту
UI UX Pro Max | — | [GitHub](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | методика | палитра и типографика | этап 1 | варианты ограничены токенами 5RP
Impeccable | — | [сайт](https://impeccable.style/) | методика | визуальная критика | этап 2 | подходит для ревью без генерации темы
Design Director | — | [GitHub](https://github.com/drundoor/design-director-orchestrator) | методика | организация ревью | этапы 1 и 5 | заявлен Codex, автоматизация не проверена
UX Quality Check | — | [GitHub](https://github.com/ktmud/ux-quality-check-skill) | методика | поиск дефектов | этапы 3–5 | заявлен Codex, измерения выполняет локальный Playwright
Awesome Design Systems | — | [GitHub](https://github.com/alexpate/awesome-design-systems) | каталог | примеры систем | справочно | не задаёт правила продукта
Awesome Design Tools | — | [GitHub](https://github.com/goabstract/Awesome-Design-Tools) | каталог | подбор средств | справочно | требует отдельной проверки каждого пакета
Apple HIG Codex Skills | — | [GitHub](https://github.com/0xKoru/apple-hig-codex-skills) | кандидат | HIG | без установки | покрытие WebView2 не подтверждено
Codex Apple Skills | — | [GitHub](https://github.com/icurnvs/codex-apple-skills) | кандидат | macOS Tahoe | справочно | платформенные советы требуют адаптации
Apple Liquid Glass Skill | — | [GitHub](https://github.com/DanielJamesTronca/apple-liquid-glass-skill) | кандидат | материалы | справочно | нет замеров 5RP
CoreAI Design System | — | [GitHub](https://github.com/microsoft/coreai-design-system) | отложен | Fluent для Foundry | без подключения | другая продуктовая система
AccessLint Skills | — | [GitHub](https://github.com/AccessLint/skills) | кандидат | доступность | без подключения | нужен отдельный аудит доступа к странице
Frontend Design | — | [Microsoft](https://github.com/microsoft/agent-academy/blob/main/.github/skills/frontend-design/SKILL.md) | справочник | визуальная индивидуальность | ревью | общие идеи ограничены брендом
