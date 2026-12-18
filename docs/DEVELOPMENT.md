# Сборка и тестирование

[← На главную](../README.md) · [Руководство игрока](GUIDE.md)

## Устройство проекта

[Карта проекта](ARCHITECTURE.md) · [Проверка прав на материалы](RIGHTS-REVIEW.md) · [Аудит](../AUDIT.md) · [Лицензия Inter](../ui/INTER-LICENSE.txt)

- [Windows](https://github.com/poberezkij/gta5rp-launcher/actions/workflows/windows.yml) собирает EXE, запускает тесты интерфейса и Rust, проверяет форматирование, Clippy и установщик. Тестовые сборки основной ветки доступны семь дней. Для обновлений используются только подписанные метаданные GitHub Releases.
- [CodeQL](https://github.com/poberezkij/gta5rp-launcher/actions/workflows/codeql.yml) анализирует Rust, JavaScript и сценарии GitHub Actions при изменениях в main, в запросах на слияние и раз в неделю.
- [Dependabot](../.github/dependabot.yml) проверяет Cargo и GitHub Actions по понедельникам. Предложения обновлений проходят проверку перед слиянием. При смене версий зависимостей нужно актуализировать уведомления в `ui/legal/licenses.txt`.

## Сборка

Windows x64, PowerShell 7, Rust stable с целевой платформой x86_64-pc-windows-gnu и MinGW-w64 (gcc, windres в PATH). Пользовательский интерфейс на HTML, CSS и JavaScript встроен в ядро Tauri 2. Запуск требует WebView2. При первом запуске EXE распаковывает две библиотеки в %LOCALAPPDATA%\GTA5RP Launcher\Runtime в каталог с идентификатором сборки и проверяет их содержимое. Отдельная установка .NET не нужна.

Для сборки достаточно `.\Build.ps1`. Для проверки нужны также Node.js 22.13+ и компоненты Rust clippy и rustfmt. Установка npm-пакетов не требуется. Проверочная сборка сохраняется отдельно в `out/check`.

```powershell
# Локальные проверки и сборка
.\Check.ps1

# Дополнительно проверить сетевые сервисы и интерфейс приложения
.\Check.ps1 -Live -Preview
```

Сетевые тесты и проверка интерфейса требуют подключения к интернету. Режим `--preview` использует отдельный профиль WebView2. Проверяйте rust-preview.json и снимки rust-*.png в рабочем каталоге. Они могут содержать локальные пути.

### Отдельные проверки

- `node --test "tests/*.test.*"` запускает тесты интерфейса без сборки EXE.
- `node --test tests/hardware.test.cjs` проверяет таблицу оценки оборудования.
- Автотест Rust имитирует сбой запуска во временном ключе Windows и проверяет восстановление параметров RAGE MP.

## Публикация

Обновите версии в `src-tauri/Cargo.toml`, `Cargo.lock`, `tauri.conf.json` и описание в `release-notes.md`. Проверьте установщик и перезапуск командами `pwsh -NoProfile -File ./scripts/Test-Install.ps1` и `./scripts/Test-UpdateHandshake.ps1`. Для предварительного просмотра без подписи выполните `./scripts/New-ReleaseBody.ps1 -File out/check/GTA5RP-Launcher.exe -Preview`. Подготовьте текст релиза из проверенного EXE.

```powershell
./scripts/New-ReleaseBody.ps1 -File out/check/GTA5RP-Launcher.exe
```

Скрипт берёт первый блок `> [!WARNING]` из [README](../README.md) и добавляет к описанию предупреждение и подпись метаданных. Используйте полученный текст целиком для тега vX.Y.Z и загрузите неизменённый EXE под именем GTA5RP-Launcher.exe. Закрытый ключ Windows CNG остаётся на компьютере издателя. Для независимой сборки замените ключ проверки и адреса репозитория своими.
