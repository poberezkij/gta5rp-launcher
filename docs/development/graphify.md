# Локальный Graphify

Проверена цепочка [Graphify-Labs/graphify 0.9.132](https://github.com/Graphify-Labs/graphify/tree/2229fd5871a460d383406b889fe3ba1f7108a418) → [graphifyy на PyPI](https://pypi.org/project/graphifyy/0.9.132/). Лицензия Apache-2.0. Не путать имя дистрибутива и команду graphify. Сценарий проверен на Windows x64 с CPython 3.12.16 и PowerShell 7.7. В [файле фиксации](../../scripts/graphify-windows.lock) закреплены SHA-256 колёс. Нужны только зависимости локального анализа TS, JS, Rust, PowerShell и Python. Универсальный профиль других языков, работа с документами и произвольные команды Graphify не проверялись.

## Подготовка из корня после npm ci

```powershell
python -m venv obj/graph-env
obj/graph-env/Scripts/python.exe -m pip --isolated install --require-hashes --only-binary=:all: --no-deps -r scripts/graphify-windows.lock
$env:PATH="$PWD\obj\graph-env\Scripts;$env:PATH"
$env:GRAPHIFY_BACKEND='none'
$env:GRAPHIFY_NO_AUTO_REFRESH='1'
$env:PYTHONHASHSEED='0'
./Dev.ps1 graph
graphify query "checked_paths"
```

Обновляйте карту после переноса архитектурных изменений в HEAD. Команда ./Dev.ps1 doctor предупреждает, если у существующей карты другая ревизия. Для больших ответов graphify query проверяйте пометку TRUNCATED и ограничивайте глубину поиска. Расширение бюджета не гарантирует компактный вывод. Проверьте совпадение поля commit в graphify-out/metrics.json с git rev-parse HEAD. Метрики TypeScript из рабочего дерева доступны отдельно через node scripts/Architecture-Metrics.mjs. До коммита проверяйте вызовы непосредственно по исходникам.

В исходном прогоне на 69c20d0 обработан 201 файл, 2205 узлов и 6239 связей. Три файла без извлечённых символов — src/components/ui/index.ts, Latest.svelte и PaletteLight.svelte. Для них обязательна проверка импортов и шаблонов. Граф не доказывает отсутствие вызова.

## Границы доступа

Проверены метаданные дистрибутива и точки входа локального режима. Установка без сборки исходников, в колёсах нет запускаемых при старте .pth или sitecustomize.py. Нативные парсеры выполняются с полномочиями процесса. CLI поддерживает облачные провайдеры, чтение переменных окружения и обновление интеграций. Не запускайте install, MCP или семантическую индексацию для проекта. Для карты нужен только update на ограниченном git archive во временном каталоге, без ключей и сетевого доступа. Автоматические хуки не устанавливаются. Не публикуйте graphify-out. Результаты локальных проверок относятся к выбранному набору колёс. При смене интерпретатора или платформы повторите проверку поставки.
