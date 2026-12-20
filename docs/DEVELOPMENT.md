# Сборка и тестирование

[← На главную](../README.md) · [Руководство игрока](GUIDE.md)

## Устройство проекта

[Карта проекта](ARCHITECTURE.md) · [Проверка прав на материалы](RIGHTS-REVIEW.md) · [Архив аудитов](audits/) · [Лицензия Inter](../ui/INTER-LICENSE.txt)

- [Windows](https://github.com/poberezkij/gta5rp-launcher/actions/workflows/windows.yml) собирает EXE, запускает тесты интерфейса и Rust, проверяет форматирование, Clippy и установщик. Тестовые сборки основной ветки доступны семь дней. К установке допускаются только выпуски с проверенной подписью разработчика.
- [CodeQL](https://github.com/poberezkij/gta5rp-launcher/actions/workflows/codeql.yml) анализирует Rust, JavaScript и сценарии GitHub Actions при изменениях в main, в запросах на слияние и раз в неделю.
- [Dependabot](../.github/dependabot.yml) проверяет npm, Cargo и GitHub Actions по понедельникам. Предложения обновлений проходят проверку перед слиянием. При смене версий зависимостей нужно актуализировать уведомления в `ui/legal/licenses.txt`.

## Сборка

Windows x64, PowerShell 7, Rust stable с целевой платформой x86_64-pc-windows-gnu и MinGW-w64 (gcc, windres в PATH). Vite собирает интерфейс из Svelte 5, TypeScript, JavaScript и CSS. Tauri 2 встраивает результат в приложение. Запуск требует WebView2. При первом запуске EXE распаковывает две библиотеки в %LOCALAPPDATA%\GTA5RP Launcher\Runtime в каталог с идентификатором сборки и проверяет их содержимое. Отдельная установка .NET не нужна.

Понадобятся Node.js 22.13+ с npm (в CI используется Node.js 24), rustfmt и Clippy. В корне выполните `npm ci --ignore-scripts`. Повторяйте установку после изменения `package-lock.json`. Команда `.\Build.ps1` сама собирает `dist/`. Перед прямым вызовом Cargo выполните `npm run build`. Проверочная сборка сохраняется отдельно в `out/check`.

```powershell
# Локальные проверки и сборка
.\Check.ps1
npm run test:browser

# Дополнительно проверить сетевые сервисы и интерфейс приложения
.\Check.ps1 -Live -Preview
```

Сетевые тесты и проверка интерфейса требуют подключения к интернету. Режим `--preview` использует отдельный профиль WebView2. Проверяйте rust-preview.json и снимки rust-*.png в рабочем каталоге. Они могут содержать локальные пути.

### Короткая проверка перед выпуском

После сборки выполните `./scripts/Build-Report.ps1 -Smoke`. Проверка запускает копию EXE с временным профилем. В отчёте `out/check/build-report.md` указаны размеры EXE, двух DLL и пяти крупнейших файлов интерфейса до упаковки. Время до окна соглашения и задержка одного события относятся к этому запуску. Диалоги отката проверяются на тестовых данных. Игра и обновление не запускаются.

Windows CI сохраняет отчёт и `ui-smoke.json` вместе с тестовой сборкой. Для сравнения используется кэш измерений предыдущего тега. Первое сравнение использует замеры 0.8.70. Если кэш отсутствует, отчёт отмечает пропуск.

Чтобы проверить готовый пакет до публикации, задайте `GTA5RP_TEST_INDEX` равным полному пути к `index.json` в каталоге, который создал `New-UpdateMirror.ps1`. Рядом с индексом должны находиться папки версий. В `GTA5RP_TEST_PREVIOUS` укажите полный путь к подписанному EXE предыдущего выпуска. Файл копируется во временную папку. Для нового формата подписи нужен также подготовленный индекс. Запустите `./Check.ps1 -Live`. При отсутствии параметров сценарий явно сообщает о пропущенных проверках.

### Отдельные проверки

- `./scripts/Measure-Launcher.ps1 -File out/check/GTA5RP-Launcher.exe` измеряет три старта с чистыми профилями и 50 секунд навигации. Параметр `-SmokeOnly` пропускает навигацию. Момент появления соглашения, длительность сценария, память процессов и размер кучи JavaScript измеряются отдельно.
- `./scripts/Test-UpdateHandshake.ps1` отдельно проверяет сигнал готовности до принятия условий и показ изменений после принятия. Время ожидания сигнала в тесте составляет 15 секунд, в установленном приложении 45 секунд. Полная проверка экранов запускается через `./Check.ps1 -Live -Preview`.

- `npm run check` проверяет строгий TypeScript и компоненты Svelte. `npm run test:ui` запускает Vitest.
- `npm run test:browser` использует установленный Edge и собранный `dist/`. В этих тестах ответы Tauri имитируются, а в WebView2 используется настоящий IPC.
- `node --experimental-strip-types --test "tests/*.test.*"` запускает тесты интерфейса без сборки EXE.
- `node --test tests/hardware.test.cjs` проверяет таблицу оценки оборудования.
- Автотест Rust имитирует сбой запуска во временном ключе Windows и проверяет восстановление параметров RAGE MP.

## Публикация

Обновите версии в `src-tauri/Cargo.toml`, `Cargo.lock`, `tauri.conf.json` и описание в `release-notes.md`. Проверьте установщик и перезапуск командами `pwsh -NoProfile -File ./scripts/Test-Install.ps1` и `./scripts/Test-UpdateHandshake.ps1`. Для предварительного просмотра без подписи выполните `./scripts/New-ReleaseBody.ps1 -File out/check/GTA5RP-Launcher.exe -Preview`. Выпуск подписывается на компьютере издателя. Закрытый ключ Windows CNG на сервер не передаётся.

После проверок зафиксируйте исходники. В примере тег и папка для версии должны быть новыми. Скрипт публикации проверяет тег на GitHub, подписи и контрольные суммы загруженных файлов. Для доступа он использует GH_TOKEN, GITHUB_TOKEN или учётные данные Git для этого репозитория.

```powershell
$tag = 'v' + (Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
$dir = New-Item -ItemType Directory -Path "out/$tag"
Copy-Item out/check/GTA5RP-Launcher.exe $dir.FullName
git rev-parse HEAD | Set-Content "$dir/commit" -NoNewline
./scripts/New-ReleaseBody.ps1 -File "$dir/GTA5RP-Launcher.exe" | Set-Content "$dir/release-notes.md" -NoNewline -Encoding utf8NoBOM
git tag $tag
git push --atomic origin main "refs/tags/$tag"
./scripts/Publish-Release.ps1 -Tag $tag
./scripts/Publish-Release.ps1 -Tag $tag -Publish
```

Первый вызов создаёт черновик с EXE и подписанным каталогом. Второй публикует выпуск и проверяет на [зеркале](UPDATE-MIRROR.md) каталог, файл версии и ссылку с сайта. При повторном запуске проверяется уже созданный релиз. Не изменяйте вручную файлы опубликованной версии. Для независимой сборки замените ключ проверки, адреса репозитория и зеркала своими.
