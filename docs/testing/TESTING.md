# Проверки и диагностика сбоев

| Риск | Проверка | Граница |
|---|---|---|
| Выбор клиента, неправильное издание, пустое обнаружение | game/launch.rs, selected_edition_alone_supplies_rage_settings, cargo test | Синтетические пути. Не менять HKCU пользователя |
| Права, восстановление после ошибки, повреждение данных | tests/browser/resilience.spec.ts, scripts/Test-Install.ps1 -Fixture | Мост имитирован. Установщик проверять в одноразовой Windows |
| Двойное нажатие, зависший запрос, тайм-аут обновления, трей и фокус | tests/browser/profile.spec.ts, branding.spec.ts | Проверять отдельно на WebView2 через Measure-Launcher |
| Локальная диагностика, изоляция, восстановление | tests/browser/diagnostics.spec.ts, diagnostics::tests, settings::tests, startup::tests | Проверка axe-core в области центра. Файловый диалог Windows требует отдельного прохода |
| Прерывание записи RAGE MP | game::launch::recovery::tests | Модель реестра. Обычный тест rollback использует отдельный временный раздел |
| Поставка | scripts/Test-BuildChecks.ps1, Test-ReleaseUpgrade.ps1, New-ReleaseBody.ps1 -Preview | Проверка отката требует предыдущего подписанного EXE |
| Доступ к IPC и сети | tests/infrastructure.test.mjs и scripts/CheckBundle.mjs | Только главная страница и декларация разрешений, см. [аудит](../security/launch.md) |

Быстрый workflow проверяет планы, политики, историю Git и npm. Windows собирает приложение, запускает Clippy, Rust, Node, Vitest, Playwright, smoke и обновление. RustSec и CodeQL работают отдельно. Проверку релиза выполняйте по [штатной инструкции](../DEVELOPMENT.md). SHA256SUMS относится к тестовой сборке. frontend.cdx.json отражает npm lock, включая инструменты разработки. Cargo.lock хранится отдельно. Это не полный SBOM исполняемого файла.

При сбое Edge проверьте доступность порта 46392 и запуск браузера в отдельном профиле. Не завершайте чужой процесс. Сохраните ошибку без личных путей. При ошибке CSP проверьте порядок meta и script в dist, затем исходный ui/index.html. При разнице размера сравните build-report.md и состав assets с той же версией Node и переносами строк.

Для проверки новой сборки можно выполнить из корня следующие команды. Второй сценарий получает предыдущий выпуск этого репозитория и проверяет подпись до испытания установщика. Установочные пути и разделы HKCU перенаправлены в тестовую область. Последний сценарий проверяет окно соглашения, переходы по шести разделам, запись тестовых настроек и восстановление после потери связи.

```powershell
./scripts/Invoke-LauncherPreview.ps1 -File out/check/GTA5RP-Launcher.exe -SafeMode
./scripts/Test-ReleaseUpgrade.ps1 -PreviousVersion 0.9.18 -Fetch
./scripts/Test-UiSmoke.ps1
```

До публикации вручную подтвердите Windows 10/11, DPI 100/125/150/200%, отсутствие клиента и прав, долгую работу, потерю сети и возврат из трея. Для реальных клиентов нужна отдельная тестовая машина. Не прикладывайте профили и журналы к публичным Issues.
