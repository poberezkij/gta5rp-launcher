import { button, icon, node } from '../core/dom.js'
import { post } from '../core/bridge.js'
import { savePreference } from '../core/storage.js'

const documents = {
  terms: ['Соглашение', 'scroll-text'],
  privacy: ['Конфиденциальность', 'shield-check'],
  rights: ['Права на материалы', 'award'],
  reports: ['Отчёты об ошибках', 'activity'],
  licenses: ['Лицензии', 'package-check'],
}
const invoke = (action) => window.__TAURI__.core.invoke('agreement', { action })

function surface(title, type, dismiss) {
  const panel = node('dialog', '', 'legalPanel ' + type)
  panel.setAttribute('aria-label', title)
  panel.oncancel = (e) => {
    e.preventDefault()
    dismiss()
  }
  panel.onclose = () => panel.remove()
  document.body.append(panel)
  return panel
}

function heading(panel, glyph, label, title, dismiss) {
  const row = node('div', '', 'legalHeading')
  row.tabIndex = -1
  row.autofocus = true
  const copy = node('div')
  copy.append(node('small', label), node('h2', title))
  row.append(icon(glyph), copy)
  if (dismiss) {
    const cancel = button('', dismiss, 'legalClose')
    cancel.setAttribute('aria-label', 'Закрыть')
    cancel.append(icon('x'))
    row.append(cancel)
  }
  panel.append(row)
}

function summary(panel, glyph, title, description) {
  const row = node('div', '', 'legalPoint')
  const copy = node('div')
  copy.append(node('b', title), node('p', description))
  row.append(icon(glyph), copy)
  panel.append(row)
}

export function documentsButton(key, label) {
  const b = button(label || documents[key][0], () => showDocuments(key), 'legalLink')
  b.prepend(icon(documents[key][1]))
  return b
}

export function showDocuments(key = 'terms') {
  const close = () => panel.close()
  const panel = surface('Документы', 'legalReader', close)
  heading(panel, 'scroll-text', 'GTA5RP Launcher', 'Документы', close)
  const tabs = node('div', '', 'legalTabs')
  const page = node('div', '', 'legalText')
  page.tabIndex = 0
  page.setAttribute('aria-live', 'polite')
  async function read(id) {
    panel.dataset.document = id
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(tab.dataset.key === id))
    page.textContent = 'Загрузка документа…'
    try {
      const file = await fetch('legal/' + id + '.txt')
      if (!file.ok) throw Error()
      const text = (await file.text()).replaceAll('\r', '').trim()
      if (panel.dataset.document !== id || !panel.open) return
      if (id === 'licenses') {
        const pre = node('pre', text)
        page.replaceChildren(pre)
      } else {
        const blocks = text.split('\n\n').map((block) => {
          const [name, ...lines] = block.split('\n')
          const section = node('section')
          section.append(node('h3', name), node('p', lines.join('\n')))
          return section
        })
        page.replaceChildren(...blocks)
      }
      page.scrollTop = 0
    } catch {
      if (panel.dataset.document === id) page.textContent = 'Не удалось прочитать документ. Восстановите установку.'
    }
  }
  for (const [id, [label]] of Object.entries(documents)) {
    const tab = button(label, () => read(id))
    tab.dataset.key = id
    tabs.append(tab)
  }
  const bar = node('div', '', 'legalActions')
  bar.append(button('Назад', close, 'legalPlain'))
  panel.append(tabs, page, bar)
  panel.showModal()
  read(key)
}

function decision(panel, text, reject, decline, accept, confirm) {
  const label = node('label', '', 'legalChoice')
  const check = node('input')
  check.type = 'checkbox'
  check.defaultChecked = !panel.classList.contains('legalReports')
  label.append(check, node('span', text))
  const error = node('p', '', 'legalError')
  error.hidden = true
  error.setAttribute('role', 'alert')
  const cancel = button(reject, decline, 'legalPlain')
  const submit = button(accept, async () => {
    if (!check.checked || submit.disabled) return
    check.disabled = cancel.disabled = submit.disabled = true
    try {
      await confirm()
      panel.close()
    } catch {
      error.textContent = 'Не удалось сохранить выбор. Проверьте доступ к локальным данным и повторите.'
      error.hidden = false
      check.disabled = cancel.disabled = submit.disabled = false
    }
  }, 'legalPrimary')
  submit.disabled = !check.checked
  check.onchange = () => { submit.disabled = !check.checked }
  const bar = node('div', '', 'legalActions')
  bar.append(cancel, submit)
  panel.append(label, error, bar)
}

export async function welcome(preview) {
  document.body.classList.add('choosingTerms')
  try {
    if (!(await invoke('status'))) await showTerms(preview)
    // Only the presentation flag lives here. Uploads require a separate native receipt.
    if (!preview && localStorage.reportOfferV3 === 'dismissed') return
    if (!(await invoke('offerReports'))) return
    const panel = askReporting(true)
    const done = new Promise((resolve) => panel.addEventListener('close', resolve, { once: true }))
    // On manual installs the terms were already accepted in the setup wizard.
    await invoke('shown')
    if (preview) await preview.checkReportOffer(panel)
    await done
    if (!preview) localStorage.reportOfferV3 = 'dismissed'
  } finally {
    document.body.classList.remove('choosingTerms')
  }
}

async function showTerms(preview) {
  const exit = () => post('close')
  const panel = surface('Перед началом работы', 'legalWelcome legalFirst', exit)
  heading(panel, 'shield-check', 'Неофициальный проект', 'Перед началом работы')
  panel.append(node('p', 'GTA5RP Launcher — независимый проект игрока. Автор не представляет GTA5RP, RAGE Multiplayer, Rockstar Games или Take-Two Interactive.', 'legalLead'))
  summary(panel, 'triangle-alert', 'Риск для игрового аккаунта',
    'Сторонние программы могут привести к ограничению доступа или блокировке аккаунта. Решение принимает администрация сервиса.')
  summary(panel, 'lock', 'Безопасность аккаунта',
    'Лаунчер не запрашивает и не хранит пароль. Вход в личный кабинет открывается на gta5rp.com в браузере.')
  const links = node('div', '', 'legalLinks')
  links.append(documentsButton('terms'), documentsButton('privacy'), documentsButton('rights', 'Права и лицензии'))
  panel.append(links)
  const result = new Promise((resolve) => {
    decision(panel, 'Я принимаю пользовательское соглашение', 'Выйти', exit,
      'Принять и продолжить', async () => {
        await invoke('accept')
        resolve()
      })
  })
  panel.showModal()
  await invoke('shown')
  if (preview) await preview.checkWelcome(panel)
  return result
}

export function askReporting(firstRun = false) {
  const cancel = () => {
    if (!panel.querySelector('.legalPlain').disabled) panel.close()
  }
  const panel = surface('Отчёты об ошибках', firstRun ? 'legalReports legalFirst' : 'legalReports', cancel)
  heading(panel, 'activity', 'Диагностика · Sentry', 'Отчёты об ошибках', cancel)
  panel.append(node('p', 'Технические отчёты помогают выявлять и исправлять ошибки лаунчера. Отправка добровольна и не влияет на доступ к игре.', 'legalLead'))
  summary(panel, 'list-checks', 'Состав отчёта',
    'Время и код события, версия лаунчера, сведения о системе, тип ошибки и место сбоя в коде. Пароли, история игр и снимки экрана в отчёт не входят.')
  summary(panel, 'globe', 'Передача и хранение',
    'Sentry принимает отчёты в Германии и видит IP-адрес. Срок хранения зависит от тарифа на дату получения. На Developer — 30 дней, в пробный период и на платных тарифах — 90 дней.')
  const links = node('div', '', 'legalLinks')
  links.append(documentsButton('reports', 'Условия передачи'), documentsButton('privacy'))
  panel.append(links)
  decision(panel, 'Отправлять отчёты об ошибках в Sentry',
    firstRun ? 'Продолжить без отчётов' : 'Оставить выключенным', cancel, 'Разрешить отправку',
    () => window.__TAURI__.core.invoke('dispatch', { message: 'reportsOn' }))
  panel.showModal()
  return panel
}

// Acknowledgement of the local registry change stays on this device.
export function confirmDirect(proceed, install = null) {
  if (!install && localStorage.directNoticeV1 === 'updater') return proceed()
  const cancel = () => panel.close()
  const title = install?.repair ? 'Восстановить RAGE MP?' : install ? 'Установить RAGE MP?' : 'Прямой запуск'
  const panel = surface(title, 'legalDirect', cancel)
  heading(panel, 'gamepad-2', install ? install.server + ' · GTA V ' + install.edition : 'RAGE Multiplayer', title, cancel)
  if (install) {
    panel.append(node('p', install.repair
      ? 'Файлы RAGE MP неполные или загрузчик не прошёл проверку. Скачаем и проверим новый загрузчик в отдельной папке. Старая папка останется без изменений. Может потребоваться повторная загрузка ресурсов.'
      : 'Проверим установщик RAGE MP. Если его нет, скачаем с сервера RAGE MP. Клиент продолжит установку и подключение.', 'legalLead'))
    summary(panel, 'download', 'Общие файлы GTA5RP', 'Для первого входа может потребоваться несколько десятков гигабайт. Файлы подходят для всех серверов проекта.')
  }
  summary(panel, 'shield-check', 'Подтверждение Windows', 'RAGE MP запускает updater.exe с правами администратора. Windows может показать неизвестного издателя.')
  panel.append(node('p', 'Лаунчер передаст RAGE MP адрес и порт выбранного сервера, пути к игре и клиенту. Настройки могут сохраниться после игры. Пароли не меняются.', 'legalLead'))
  summary(panel, 'triangle-alert', 'Проверьте правила сервера',
    'Разрешение на такой способ входа не подтверждено. Возможны ограничения аккаунта.')
  const bar = node('div', '', 'legalActions')
  bar.append(button('Отмена', cancel, 'legalPlain'))
  if (install) bar.append(button(install.repair ? 'Выбрать другую папку' : 'Уже установлен', () => {
    panel.close()
    post('pickRage')
  }, 'legalPlain'))
  bar.append(button(install?.repair ? 'Восстановить и играть' : install ? 'Установить и играть' : 'Продолжить через RAGE MP', () => {
    savePreference('directNoticeV1', 'updater')
    panel.close()
    proceed()
  }, 'legalPrimary'))
  panel.append(bar)
  panel.showModal()
}
