# 5RP Launcher · карта перед рефакторингом

[Текущая архитектура](ARCHITECTURE.md) · [Снимок исходников v0.9.18](https://github.com/poberezkij/gta5rp-launcher/tree/f05417a74870cf6682fa8ee0a2b52af500c1ab49) · [Как повторить замер](#как-повторить-замер)

Базовая ревизия `f05417a74870cf6682fa8ee0a2b52af500c1ab49`. Два места требуют особого внимания. У 18 полей общего состояния несколько файлов записи. Подписка на свободные места удерживает WebView2 активным в трее, поскольку опрос и проверка порога зависят от JavaScript.

## Как проходит действие пользователя

Стрелки показывают передачу управления или данных. Пунктиром отмечена доставка событий. Обратная связь через события возможна даже при отсутствии циклов импортов.

```mermaid
flowchart TB
  subgraph UI["WebView2 · Svelte 5 и TypeScript"]
    entry["app/main.ts · сборка сервисов"] --> runtime["core/runtime.ts"]
    entry --> shell["app/start.ts · оболочка и подписки"]
    shell --> features["features · экраны и контроллеры"]
    features --> domain["domain · правила и расчёты"]
    features --> state["core/state.ts · общие данные"]
    features --> bridge["bridge/commands.ts и bridge/ipc.ts"]
    runtime --> bridge
    events["app/events.ts · обработка orbit"] --> features
    events --> state
  end
  subgraph Native["Tauri 2 · Rust"]
    api["lib.rs · 11 команд Tauri"]
    cmd["commands.rs · launch_game и dispatch"]
    game["game · RAGE MP и GTA V"]
    bg["background.rs · монитор игры и WebView2"]
    feeds["portal, blog, cache · данные и копии"]
    updates["updates · проверка, установка и откат"]
    prefs["settings.rs · локальный снимок"]
    api --> cmd
    api --> prefs
    cmd --> game
    cmd --> feeds
    cmd --> updates
    bg --> game
  end
  bridge -->|invoke| api
  prefs -->|ревизия записи| bridge
  bg -.->|orbit| events
  feeds -.->|orbit| events
  updates -.->|orbit| events
```

[main.ts](../src/app/main.ts) связывает сервисы через `bindRuntime`. [ipc.ts](../src/bridge/ipc.ts) вызывает команды и проверяет входящие события. [lib.rs](../src-tauri/src/lib.rs) регистрирует 11 команд в `generate_handler!`. Одна из них, `dispatch`, обслуживает много строковых сообщений. Для проверки конкретной связи ищите обе стороны сообщения в [commands.ts](../src/bridge/commands.ts), [commands.rs](../src-tauri/src/commands.rs) и [app/events.ts](../src/app/events.ts). Ответ `invoke` может лишь подтвердить приём команды.

## Контрольные сценарии

| Сценарий | Маршрут в 0.9.18 | Что сохранить |
| --- | --- | --- |
| Запуск | [LaunchBar](../src/features/launch/LaunchBar.svelte) → [контроллер](../src/features/launch/controller.ts) → `launch_game` → [game/launch.rs](../src-tauri/src/game/launch.rs) и [setup.rs](../src-tauri/src/game/setup.rs). [Монитор](../src-tauri/src/background.rs) передаёт состояние через `orbit` в [receiveGame](../src/features/launch/events.ts) и [applyGameStatus](../src/domain/gameStatus.ts). | Различать ожидание и работающую игру. Первичный снимок уже запущенной игры не должен сворачивать окно. «Игра запущена» остаётся пассивной. Ошибка вызова также приходит локально через `command: 'server'`. |
| Места в трее | [desktop.ts](../src/app/desktop.ts) → `refresh` → [portal](../src-tauri/src/portal/requests.rs) → `orbit.list` → [collect](../src/features/servers/controller.ts) → [checkSlots](../src/features/servers/slotWatch.ts) → `slotsFree` → [уведомление Windows](../src-tauri/src/platform.rs). | Обрабатывать только свежий список, сохранять пороги, доставлять одно уведомление. При последней подписке передать `slotsFree` до `stopSlots`. Обратный порядок отключит уведомление в Rust. |
| Обновление | [releases.ts](../src/features/updates/releases.ts) → `history` или `manualHistory` → [updates.rs](../src-tauri/src/updates.rs) → [события обновления](../src/features/updates/events.ts). Выход из игры вызывает `checkDeferred`. | Сохранять тайм-аут запроса, блокировку `launch_guard` при запуске и установке, проверку подписи и [подтверждение готовности нового окна](../src-tauri/src/updates/activation.rs) перед сменой резервной копии. |
| Настройки и выход | [storage.ts](../src/core/storage.ts) → [LocalSettings.flush](../src/features/settings/store.ts) → `settings_save` → [settings.rs](../src-tauri/src/settings.rs). Ревизия возвращается напрямую и увеличивается на единицу. | При ошибке оставлять изменения для повтора. При выходе через трей сохранить обработку `exitRequested`. Перед установкой и закрытием дождаться записи или решения пользователя. Сворачивание в трей запускает запись без ожидания. |

**Почему подписка влияет на трей.** [settings.rs](../src-tauri/src/settings.rs) в `can_defer_window` учитывает `watchSlots` ещё до создания окна. [start.ts](../src/app/start.ts) восстанавливает подписки до `ready`. Таймер в `app/desktop.ts` проверяет необходимость опроса каждые 30 секунд. В [background.rs](../src-tauri/src/background.rs) флаг `slots` удерживает видимость WebView2 и блокирует приостановку. Удаление одного условия лишит спящий интерфейс опроса. Для переноса в Rust нужны восстановление подписок при старте, проверка порога, однократное уведомление и синхронизация при возврате. Отдельная автоматическая проверка обновлений уже есть в Rust и при скрытом окне пропускает запрос.

## Что измерено

[Graphify](https://github.com/Graphify-Labs/graphify) 0.9.132 обработал 196 файлов из Git. В выборке 102 файла TypeScript, 54 Svelte, 39 Rust и `src-tauri/install.ps1`. Включены `build.rs` и `portable.rs`. Исключены `*.test.*`, `*.d.ts`, отдельные `tests.rs`, стили, ресурсы, предпросмотр, сайт, серверные службы и инструменты разработки. Встроенные в Rust тестовые блоки остались в файлах.

В графе **2 130 узлов, 5 911 связей, 94 группы**. Из связей 5 593 помечены `EXTRACTED`, ещё 318 помечены `INFERRED` и требуют проверки. Граф содержит также внешние имена. Группы определяет алгоритм. При первом разборе `components/ui/index.ts`, `features/home/Latest.svelte` и `features/settings/PaletteLight.svelte` из `src/` представлены без выделенных символов. Все три входят в отдельный подсчёт импортов.

[Скрипт измерений](../scripts/Architecture-Metrics.mjs) разбирает TypeScript и оба блока скриптов Svelte. Считает каждую направленную пару файлов внутри `src/` один раз. При наличии обычного и типового импорта в одной паре учитывается обычный. Эти числа характеризуют структуру исходников. Частота вызовов, RAM и CPU измеряются отдельно.

| Показатель | v0.9.18 |
| --- | ---: |
| Модули интерфейса | 156 |
| Связи по значениям / только по типам | 497 / 107 |
| Циклы исполнения по тесту импортов | 0 |
| Связи между разными разделами `features` / направлений между разделами | 40 / 27 |
| `app → features` / `features → app` | 49 / 8 |
| Импортируют `core/state.ts` / `core/runtime.ts` / оба | 27 / 25 / 18 |
| Присваивания верхнего уровня `state.x` / файлы / поля с несколькими файлами записи | 87 / 14 / 16 |
| Все учтённые прямые изменения / файлы / затронутые поля / поля с несколькими файлами записи | 104 / 15 / 51 / 18 |

25 импортов модуля `core/runtime.ts` включают `app/main.ts`, где подключается `bindRuntime`. Отсюда прежняя оценка в 24 потребителя. Расширенный подсчёт записей добавляет 5 вложенных присваиваний, 5 удалений, 6 изменений коллекций и 1 `Object.assign`. Изменения через параметры функций, например в `domain/gameStatus.ts`, или косвенные ссылки в счётчик не входят. При сравнении проверяйте, кто фактически управляет данными после переноса.

## Где начать разделение

1. **Записи состояния.** В [app/events.ts](../src/app/events.ts) 21 прямое изменение. В `features/updates/events.ts` и `releases.ts` ещё 17 и 10. Удобный первый участок — `checkingRelease`, `afterGame`, `heldVersion` и `integrity` внутри обновлений. Сохранить обработку ошибок, повтор и отложенную установку. Список файлов для каждого поля находится в `frontend.sharedFieldWriters`.
2. **Связи разделов.** Проверить `favorites` между запуском оболочки, профилем и серверами, `retry` между оболочкой, запуском и серверами. Разделить обработку по владельцам, оставить общую маршрутизацию и постепенно сузить `runtime`. Пары `home ↔ news` и `launch ↔ updates` показывают взаимную зависимость разделов, хотя у отдельных файлов циклов нет.
3. **Фоновые задачи.** Изолировать управление WebView2 из `lib.rs` и `background.rs` от мониторинга игры. Перенести отслеживание мест в Rust с проверкой при свёрнутом окне, после перезапуска, при обрыве связи и при возврате. Проверить отсутствие второго опроса и повторных уведомлений.
4. **Транспорт.** Отделить замер задержки `ping` в `commands.rs` от маршрутизации. Выделять контракты `bridge/ipc.ts` по мере переноса сценариев. Сохранять работающие границы `game`, `updates`, `portal` и `cache`.

## Как повторить замер

В корне лаунчера нужны Git, Node.js с установленными зависимостями проекта и отдельная установка Graphify. Пример для Windows и uv. Команду установки достаточно выполнить один раз.

```powershell
uv tool install --python 3.13 graphifyy==0.9.132
$python = Join-Path (uv tool dir) 'graphifyy/Scripts/python.exe'
& $python scripts/Map-Architecture.py v0.9.18
graphify query "checkSlots" --budget 600
graphify path "checkSlots" "syncWatch"
```

[Map-Architecture.py](../scripts/Map-Architecture.py) берёт только выбранный коммит, запускает локальный разбор во временной папке и сохраняет `graphify-out/graph.html`, `graph.json`, `GRAPH_REPORT.md` и `metrics.json`. HTML открывается без сети. Первый снимок каждого коммита сохраняется под `graphify-out/snapshots/<полный SHA>/`. Каталог исключён из Git. Чтобы сравнить следующий коммит, выполните команды ниже.

```powershell
& $python scripts/Map-Architecture.py HEAD
$base = git rev-parse 'v0.9.18^{commit}'
$before = Get-Content "graphify-out/snapshots/$base/metrics.json" -Raw | ConvertFrom-Json
$after = Get-Content graphify-out/metrics.json -Raw | ConvertFrom-Json
$before.frontend, $after.frontend | Select-Object stateImporters, runtimeImporters, crossFeatureEdges,
    @{Name='sharedFields'; Expression={$_.directWrites.sharedFields}}
node --experimental-strip-types --test tests/modules.test.js
```

Для незакоммиченных изменений интерфейса используйте `node scripts/Architecture-Metrics.mjs`. Проверяйте маршруты вручную по исходникам и тестам [запуска](../tests/launchRecovery.test.js), [состояния игры](../tests/gameStatus.test.js) и [настроек](../src/features/settings/store.test.ts). Карта сама по себе не подтверждает запуск игры, доставку уведомлений Windows и успешную замену EXE.
