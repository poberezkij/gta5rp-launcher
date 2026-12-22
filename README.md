<h1 align="center"><img src="docs/images/launcher.svg" alt="5RP Launcher · Неофициальный лаунчер для GTA5RP от 5RP Hub" width="100%"></h1>

<p align="center">
  Сравните пинг на восьми серверах GTA5RP и запустите <strong>GTA V Legacy или Enhanced</strong>.<br>
  Если RAGE MP ещё нет, лаунчер предложит его установить.
</p>

<p align="center">
  <a href="https://5rphub.ru/launcher/v1/GTA5RP-Launcher.exe"><img src="docs/images/download.svg" width="254" alt="Скачать лаунчер для Windows x64"></a>
</p>

<p align="center">
  <a href="https://github.com/poberezkij/gta5rp-launcher/releases/latest/download/GTA5RP-Launcher.exe">Скачать с GitHub</a> &nbsp; · &nbsp;
  <a href="https://github.com/poberezkij/gta5rp-launcher/releases/latest">Что нового</a> &nbsp; · &nbsp;
  <a href="#установка">Установка</a> &nbsp; · &nbsp;
  <a href="#помощь">Помощь</a>
</p>

На снимках ниже показан пример интерфейса с демонстрационными данными. Онлайн и публикации в приложении обновляются по сети.

![Главная страница с выбором сервера, издания GTA V и кнопкой «Играть»](docs/images/home.png)

## Установка

Понадобятся Windows 10 или 11 x64, установленная GTA V и [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/).

1. Скачайте и откройте **[GTA5RP-Launcher.exe](https://5rphub.ru/launcher/v1/GTA5RP-Launcher.exe)**. Этого файла достаточно для установки.
2. Прочитайте [соглашение](ui/legal/terms.txt). Если согласны, нажмите **«Установить и запустить»**.
3. Выберите сервер и издание игры. Нажмите **«Играть»**. Если RAGE MP ещё не установлен, подтвердите **«Установить и играть»** и запрос Windows.
4. Дождитесь загрузки ресурсов. При первом входе может потребоваться несколько десятков гигабайт. [Файлы GTA5RP общие для всех серверов](https://wiki.gta5rp.com/docs/start/install).

> [!WARNING]
> **5RP Launcher — неофициальный лаунчер от 5RP Hub.** Он не связан с GTA5RP, RAGE Multiplayer, Rockstar Games или Take-Two Interactive. Используя сторонний лаунчер, вы принимаете риск ограничения доступа или блокировки аккаунта.
>
> Права на названия, логотипы и материалы сохраняются за их владельцами. [Официальный клиент GTA5RP](https://gta5rp.com/download).
>
> Лаунчер не запрашивает и не хранит пароль GTA5RP. Журнал диагностики доступен локально.

Прямое подключение меняет [параметры RAGE MP в реестре Windows](docs/GUIDE.md#способы-запуска). Разрешение проекта на такой способ подключения через стороннее приложение не подтверждено.

## Что нового в 0.9.19

Разделили данные запуска, серверов, новостей, обновлений, настроек и окна. Профиль и список серверов меняют избранное через один модуль. Если вместе со списком серверов не пришли новости, последняя лента остаётся доступной. Формат настроек сохранён.

[Изменения в 0.9.19](release-notes.md) · [Карта модулей](docs/ARCHITECTURE.md#состояние-интерфейса-с-0919) · [Проверки 0.9.18](docs/audits/0.9.18.md) · [Руководство](docs/GUIDE.md) · [История выпусков](https://github.com/poberezkij/gta5rp-launcher/releases)

## Возможности

| Раздел | Что можно сделать |
| --- | --- |
| [Серверы](docs/GUIDE.md#серверы) | Сравнить пинг и онлайн, добавить сервер в избранное и получить уведомление, когда освободится нужное число мест. |
| [Новости](docs/GUIDE.md#новости) | Найти публикацию по заголовку, открыть обложку в полном размере и посмотреть изменения в игре. |
| [Профиль](docs/GUIDE.md#профиль) | Изменить порядок избранных серверов. Посмотреть параметры запуска GTA V. |
| [Оформление](docs/GUIDE.md#оформление) | Выбрать «Оригинал», OLED или «Белая», настроить масштаб и снегопад. |
| [Обновления](docs/GUIDE.md#обновления) | Установить новый выпуск сразу или после игры, проверить файлы и восстановить лаунчер. |

<details>
<summary><strong>Скриншоты</strong> · серверы, профиль и оформление</summary>

**Выбор сервера**

![Онлайн, пинг и свободные места](docs/images/servers.png)

**Профиль**

![Параметры запуска и избранное](docs/images/profile.png)

**Оформление**

![Предпросмотр трёх тем](docs/images/themes.png)

</details>

## Помощь

<details>
<summary><strong>Лаунчер не нашёл игру</strong></summary>

Откройте **Настройки → Игра → Указать папку**. Выберите каталог с `GTA5.exe` для Legacy или `GTA5_Enhanced.exe` для Enhanced. Затем нажмите **Проверка запуска → Проверить**. [Подробнее о подключении](docs/GUIDE.md#способы-запуска)

</details>

<details>
<summary><strong>Обновление не появляется или прервалось</strong></summary>

Откройте **Настройки → Лаунчер → Проверить**. Для повреждённой установки выберите **«Проверить и восстановить»**. Если проверка недоступна, выйдите из лаунчера через трей и запустите [последний установщик](https://github.com/poberezkij/gta5rp-launcher/releases/latest/download/GTA5RP-Launcher.exe).

</details>

<details>
<summary><strong>Что хранится на компьютере и в облаке?</strong></summary>

Настройки, избранное и журнал диагностики остаются на компьютере. В разделе **Настройки → Лаунчер → Перенос настроек** можно скопировать код параметров интерфейса и применить его на другом ПК. Избранное в код не входит.

</details>

[Руководство игрока](docs/GUIDE.md) · [Сообщить об ошибке](https://github.com/poberezkij/gta5rp-launcher/issues/new?template=bug.yml) · [Предложить идею](https://github.com/poberezkij/gta5rp-launcher/issues/new?template=idea.yml)

Обращения на GitHub публичны. Не прикладывайте пароли, коды или полные журналы. По вопросам данных, безопасности и прав на материалы напишите на **dmitrievich.gtarp@gmail.com**.

---

**Разработка** · [Сборка и тестирование](docs/DEVELOPMENT.md) · [Архитектура](docs/ARCHITECTURE.md) · [Архив аудитов](docs/audits/) · [Безопасность](SECURITY.md)

**Документы** · [Соглашение](ui/legal/terms.txt) · [Конфиденциальность](ui/legal/privacy.txt) · [Права на материалы](ui/legal/rights.txt) · [Лицензии](ui/legal/licenses.txt)

**Участие в проекте** · [Команды и проверки](CONTRIBUTING.md) · [Дизайн](DESIGN.md) · [План](ROADMAP.md) · [Изменения](CHANGELOG.md)
