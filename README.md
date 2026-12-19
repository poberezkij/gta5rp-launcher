<h1 align="center">GTA5RP Launcher</h1>

<p align="center">
  Неофициальный лаунчер для <strong>GTA V Legacy и Enhanced</strong>.<br>
  Сравните пинг, дождитесь свободного места и запустите игру на выбранном сервере.
</p>

<p align="center">
  <a href="https://5rphub.ru/launcher/v1/GTA5RP-Launcher.exe"><img src="docs/images/download.svg" width="254" alt="Скачать GTA5RP-Launcher.exe для Windows 10 и 11 x64"></a>
</p>

<p align="center">
  <a href="#установка">Установка</a> &nbsp;·&nbsp;
  <a href="https://github.com/poberezkij/gta5rp-launcher/releases/latest">Что нового</a> &nbsp;·&nbsp;
  <a href="docs/GUIDE.md">Руководство</a> &nbsp;·&nbsp;
  <a href="#помощь">Помощь</a>
</p>

> [!WARNING]
> **Это неофициальный проект.** Автор не представляет GTA5RP, RAGE Multiplayer, Rockstar Games или Take-Two Interactive. Используя сторонний лаунчер, вы принимаете риск ограничения доступа или блокировки аккаунта.
>
> Права на названия, логотипы и материалы сохраняются за их владельцами. [Официальный клиент GTA5RP](https://gta5rp.com/download).
>
> Лаунчер не запрашивает и не хранит пароль GTA5RP. Отправка отчётов в Sentry требует отдельного подтверждения.

![Главная страница лаунчера с новостями, списком серверов и выбором версии GTA V](docs/images/home.png)

## Установка

Понадобятся **Windows 10 или 11 x64**, установленная GTA V, RAGE MP и [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/). [Официальный клиент GTA5RP](https://gta5rp.com/download) можно использовать отдельно.

1. **[Скачайте GTA5RP-Launcher.exe](https://5rphub.ru/launcher/v1/GTA5RP-Launcher.exe)** и откройте файл. [Запасная ссылка на GitHub](https://github.com/poberezkij/gta5rp-launcher/releases/latest/download/GTA5RP-Launcher.exe). Файл `index.json` и архивы исходного кода для установки не нужны.
2. **Установите лаунчер.** Прочитайте [соглашение](ui/legal/terms.txt) и, если согласны, нажмите «Установить и запустить». При первом запуске можно выбрать «Продолжить без отчётов». Все функции останутся доступны.
3. **Выберите сервер и версию GTA V**, затем нажмите «Играть». Лаунчер подключится через RAGE MP. Пути к файлам можно проверить в «Настройки → Игра».

Прямой запуск меняет [параметры RAGE MP в реестре Windows](docs/GUIDE.md#способы-запуска). Разрешение на такой способ подключения для сторонней программы не подтверждено.

## Что можно делать в лаунчере

| Задача | Где найти |
| --- | --- |
| Получить уведомление, когда появятся места для всей компании | [Серверы](docs/GUIDE.md#серверы) → нажмите «Мест нет» или число свободных мест и укажите, сколько нужно |
| Сравнить онлайн на трёх серверах за месяц | [Серверы → График](docs/GUIDE.md#серверы) → «30 дней» |
| Найти новость или изменения в игре | [Новости и обновления игры](docs/GUIDE.md#новости) → поиск по заголовку или архив по годам |
| Сохранить настройки и избранное | [Профиль](docs/GUIDE.md#аккаунт-5rp-hub) → «Войти через Discord» → «Облачная копия» |
| Изменить порядок избранных серверов | [Профиль](docs/GUIDE.md#моя-игра-и-избранное) → «Избранное» |
| Выбрать тему «Оригинал», OLED или «Белая» | [Настройки → Оформление](docs/GUIDE.md#оформление) |

<details>
<summary><strong>Посмотреть ещё три экрана</strong> · серверы, профиль и оформление</summary>

![Серверы с онлайном, пингом и уведомлениями о местах](docs/images/servers.png)

![Аккаунт 5RP Hub, параметры запуска и избранные серверы](docs/images/profile-account.png)

![Три темы оформления с предпросмотром](docs/images/themes.png)

</details>

*Онлайн и пинг на скриншотах зафиксированы в момент съёмки.*

## Помощь

<details>
<summary><strong>Лаунчер не нашёл GTA V</strong></summary>

Откройте «Настройки → Игра → Указать папку». Выберите папку с `GTA5.exe` для Legacy или `GTA5_Enhanced.exe` для Enhanced. Пути к клиентам проверяются в разделе «Пути к файлам».

</details>

<details>
<summary><strong>Как обновиться, если проверка не работает?</strong></summary>

Откройте «Настройки → Лаунчер → Проверить». Во время игры установку можно отложить кнопкой «После игры». Если установленный файл повреждён, в том же разделе нажмите «Проверить и восстановить». Если проверка по-прежнему не проходит, закройте лаунчер через трей и запустите `GTA5RP-Launcher.exe` из [последнего выпуска](https://github.com/poberezkij/gta5rp-launcher/releases/latest). [Обновление и восстановление](docs/GUIDE.md#обновления)

</details>

<details>
<summary><strong>Какие данные остаются на компьютере?</strong></summary>

Играть можно без регистрации. В «Профиле» доступен добровольный вход через Discord в 5RP Hub. Облачная копия настроек и избранного создаётся вручную. Игровое время не подсчитывается. Вход в кабинет GTA5RP открывается в браузере. Отправку технических отчётов можно отключить в «Настройки → Лаунчер → Отчёты об ошибках». [Подробнее о диагностике](docs/GUIDE.md#диагностика)

</details>

[Сообщить об ошибке](https://github.com/poberezkij/gta5rp-launcher/issues/new?template=bug.yml) · [Предложить идею](https://github.com/poberezkij/gta5rp-launcher/issues/new?template=idea.yml) · [История версий](https://github.com/poberezkij/gta5rp-launcher/releases)

Обращения на GitHub видны всем. По вопросам данных, безопасности и прав на материалы пишите на **dmitrievich.gtarp@gmail.com**. Не отправляйте пароли и коды входа.

## Документы

[Соглашение](ui/legal/terms.txt) · [Конфиденциальность](ui/legal/privacy.txt) · [Условия отправки отчётов](ui/legal/reports.txt) · [Права на материалы](ui/legal/rights.txt) · [Лицензии](ui/legal/licenses.txt)

**Для разработчиков** · [Сборка и тестирование](docs/DEVELOPMENT.md) · [Архитектура](docs/ARCHITECTURE.md) · [Проверка прав](docs/RIGHTS-REVIEW.md)
