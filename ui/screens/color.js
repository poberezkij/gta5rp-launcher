import { button, dialog, node, popup } from '../core/dom.js'

export function paintTrack(slider) {
  slider.style.setProperty(
    '--fill',
    (100 * (slider.value - slider.min)) / (slider.max - slider.min) + '%',
  )
}

export function chooseColor(title, initial, apply) {
  const panel = node('div', '', 'colorPanel')
  const preview = node('div', '', 'colorSample')
  const code = node('b')
  preview.append(node('span'), code)
  panel.append(preview)
  const channels = initial
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16))
  function draw() {
    const hex = '#' + channels.map((n) => n.toString(16).padStart(2, '0')).join('')
    preview.firstChild.style.backgroundColor = hex
    code.textContent = hex.toUpperCase()
    return hex
  }
  for (const [i, name] of ['Красный', 'Зелёный', 'Синий'].entries()) {
    const line = node('label')
    const slider = node('input')
    slider.type = 'range'
    slider.min = 0
    slider.max = 255
    slider.value = channels[i]
    const value = node('span', slider.value)
    slider.style.setProperty('--track', ['#f66969', '#48c78c', '#579aff'][i])
    slider.oninput = () => {
      channels[i] = slider.valueAsNumber
      value.textContent = slider.value
      paintTrack(slider)
      draw()
    }
    paintTrack(slider)
    line.append(node('span', name), slider, value)
    panel.append(line)
  }
  draw()
  const actions = node('div', '', 'colorActions')
  actions.append(
    button('Отмена', () => dialog.close()),
    button('Применить', () => {
      apply(draw())
      dialog.close()
    }),
  )
  panel.append(actions)
  popup(title, [panel])
}
