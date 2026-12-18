import { button, icon, node } from '../core/dom.js'
import { post } from '../core/bridge.js'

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
  bar.append(button('Официальный клиент ↗', () => post('download'), 'legalLink'), button('Назад', close, 'legalPlain'))
  panel.append(tabs, page, bar)
  panel.showModal()
  read(key)
}

function decision(panel, text, reject, decline, accept, confirm) {
  const label = node('label', '', 'legalChoice')
  const check = node('input')
  check.type = 'checkbox'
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
  submit.disabled = true
  check.onchange = () => { submit.disabled = !check.checked }
  const bar = node('div', '', 'legalActions')
  bar.append(cancel, submit)
  panel.append(label, error, bar)
}

export async function welcome(checkPreview) {
  if (await invoke('status')) return
  const exit = () => post('close')
  const panel = surface('Перед началом работы', 'legalWelcome', exit)
  heading(panel, 'shield-check', 'Неофициальный проект', 'Перед началом работы')
  panel.append(node('p', 'GTA5RP Launcher — независимая разработка игрока. Проект не связан с администрацией GTA5RP, RAGE Multiplayer, Rockstar Games или Take-Two Interactive.', 'legalLead'))
  summary(panel, 'triangle-alert', 'Риск для игрового аккаунта',
    'Использование сторонней программы может привести к ограничениям или блокировке. Автор не управляет решениями игровых сервисов.')
  summary(panel, 'lock', 'Пароль от GTA5RP не нужен',
    'Вход в кабинет открывается в браузере. Отправка отчётов в Sentry выключена и требует отдельного согласия.')
  const links = node('div', '', 'legalLinks')
  links.append(documentsButton('terms'), documentsButton('privacy'), documentsButton('rights', 'Права и лицензии'))
  const official = button('Официальный лаунчер ↗', () => post('download'), 'legalLink')
  panel.append(links)
  const result = new Promise((resolve) => {
    decision(panel, 'Я ознакомился с пользовательским соглашением и принимаю его условия', 'Выйти', exit,
      'Принять и продолжить', async () => {
        await invoke('accept')
        resolve()
      })
  })
  panel.lastChild.prepend(official)
  panel.showModal()
  await invoke('shown')
  if (checkPreview) await checkPreview(panel)
  return result
}

export function askReporting() {
  const cancel = () => panel.close()
  const panel = surface('Облачная диагностика', 'legalReports', cancel)
  heading(panel, 'activity', 'По желанию', 'Отчёты об ошибках', cancel)
  panel.append(node('p', 'Отчёты помогают разработчику находить причины сбоев. Все функции доступны и без отправки.', 'legalLead'))
  summary(panel, 'list-checks', 'Что получает разработчик',
    'Время, номер события, версии, компонент, этап, тип ошибки и позиции кода. Возможны категория причины, издание GTA V и отметка о незавершённом сеансе.')
  summary(panel, 'globe', 'Передача за рубеж · Sentry',
    'Адрес приёма в Германии. Сервис видит IP-адрес. Срок хранения в облаке не подтверждён. Выключение очищает очередь и останавливает новые отправки.')
  const links = node('div', '', 'legalLinks')
  links.append(documentsButton('reports', 'Текст согласия'), documentsButton('privacy'))
  panel.append(links)
  decision(panel, 'Я даю отдельное согласие на обработку и передачу технических отчётов в Sentry',
    'Оставить выключенным', cancel, 'Разрешить отправку', () => window.__TAURI__.core.invoke('dispatch', { message: 'reportsOn' }))
  panel.showModal()
}

// The launch-mode preference is portable. Acknowledgement of the local registry change is not.
export function confirmDirect(proceed) {
  if (localStorage.directNoticeV1 === 'seen') return proceed()
  const cancel = () => panel.close()
  const panel = surface('Прямой запуск', 'legalDirect', cancel)
  heading(panel, 'gamepad-2', 'RAGE Multiplayer', 'Прямой запуск', cancel)
  panel.append(node('p', 'Лаунчер изменит адрес, порт и пути в настройках RAGE MP и очистит поле пароля сервера. Изменения могут сохраниться после игры. Пароль аккаунта GTA5RP не затрагивается.', 'legalLead'))
  summary(panel, 'triangle-alert', 'Проверьте правила сервера',
    'Разрешение на такой способ входа не подтверждено. Возможны ограничения аккаунта. В настройках игры можно выбрать официальный клиент.')
  const bar = node('div', '', 'legalActions')
  bar.append(button('Отмена', cancel, 'legalPlain'), button('Продолжить через RAGE MP', () => {
    localStorage.directNoticeV1 = 'seen'
    panel.close()
    proceed()
  }, 'legalPrimary'))
  panel.append(bar)
  panel.showModal()
}

export function profilePrivacy() {
  const band = node('div', '', 'privacyStrip')
  for (const [glyph, text] of [
    ['lock', 'Не запрашиваем пароль GTA5RP'],
    ['shield-check', 'Вход в кабинет на gta5rp.com'],
    ['hard-drive', 'Профиль и статистика на этом ПК'],
  ]) {
    const part = node('span', text)
    part.prepend(icon(glyph))
    band.append(part)
  }
  band.append(documentsButton('privacy', 'Документы'))
  return band
}
