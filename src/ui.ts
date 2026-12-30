import { createElement, Check, X, type IconNode } from 'lucide'

export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: (Node | string)[]
) {
  const el = document.createElement(tag)
  el.className = className
  el.append(...children)
  return el
}

export const div = (className: string, ...children: (Node | string)[]) => node('div', className, ...children)
export const icon = (shape: IconNode, size = 18) =>
  createElement(shape, { width: size, height: size, 'aria-hidden': 'true' })

export function button(label: string, symbol: IconNode | null, click: () => void, className = '', size = 18) {
  const el = node('button', className, symbol ? icon(symbol, size) : label)
  el.type = 'button'
  el.ariaLabel = label
  el.title = label
  el.onclick = click
  return el
}

export function item(
  label: string,
  symbol: IconNode | null,
  click: () => void,
  options: { hint?: string; danger?: boolean; active?: boolean; disabled?: boolean } = {},
) {
  const el = button(label, symbol, click, 'item' + (options.danger ? ' danger' : ''), 17)
  if (!symbol) el.replaceChildren()
  el.append(node('span', '', label))
  el.disabled = !!options.disabled
  if (options.hint) el.append(node('kbd', '', options.hint))
  if (options.active) {
    const check = icon(Check, 16)
    check.classList.add('check')
    el.append(check)
  }
  return el
}

export function fileInput(accept: string, open: (file: File) => void) {
  const input = node('input')
  input.type = 'file'
  input.accept = accept
  input.hidden = true
  input.onchange = () => {
    const file = input.files?.[0]
    input.value = ''
    if (file) open(file)
  }
  return input
}

export function checkbox(label: string, checked: boolean, change: (value: boolean) => void) {
  const input = node('input')
  input.type = 'checkbox'
  input.checked = checked
  input.onchange = () => change(input.checked)
  return node('label', '', input, label)
}

export function swatches(
  colors: (string | { name: string; value: string })[],
  current: string,
  label: string,
  set: (color: string) => void,
) {
  const row = div('swatches')
  for (const swatch of colors) {
    const { name, value } = typeof swatch === 'string' ? { name: swatch, value: swatch } : swatch
    const choice = button(label + ' ' + name, null, () => set(value))
    choice.replaceChildren()
    choice.style.setProperty('--swatch', value)
    choice.ariaPressed = String(value === current)
    row.append(choice)
  }
  return row
}

export class Popup {
  private active?: HTMLElement
  private trigger?: HTMLButtonElement
  constructor(signal: AbortSignal) {
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.active?.contains(e.target as Node) && !this.trigger?.contains(e.target as Node))
          this.close()
      },
      { signal, capture: true },
    )
  }

  close() {
    this.active?.remove()
    if (this.trigger) this.trigger.ariaExpanded = 'false'
    this.active = undefined
    this.trigger = undefined
  }

  escape() {
    if (!this.active) return false
    this.trigger?.focus()
    this.close()
    return true
  }

  toggle(trigger: HTMLButtonElement, className: string, fill: (menu: HTMLElement) => void) {
    const same = trigger === this.trigger
    this.close()
    if (same) return
    this.trigger = trigger
    trigger.ariaExpanded = 'true'
    this.active = div('panel popover ' + className)
    // Menu actions dismiss the current popup before possibly opening another.
    this.active.addEventListener(
      'click',
      (e) => {
        if ((e.target as Element).closest('.item')) this.close()
      },
      { capture: true },
    )
    trigger.parentElement!.append(this.active)
    fill(this.active)
  }
}

export function dialog(host: HTMLElement, title: string) {
  const modal = node('dialog')
  modal.ariaLabel = title
  const form = node('form')
  form.append(
    div(
      'dialog-heading',
      node('h2', '', title),
      button('Close', X, () => modal.close()),
    ),
  )
  modal.append(form)
  modal.onclose = () => modal.remove()
  modal.onpointerdown = (e) => {
    if (e.target === modal) modal.close()
  }
  host.append(modal)
  return { modal, form }
}

export function boardDialog(
  host: HTMLElement,
  action: 'rename' | 'clear' | 'delete',
  name: string,
  submit: (value: string) => void,
) {
  const verb = { rename: 'Rename', delete: 'Delete', clear: 'Clear' }[action]
  const { modal, form } = dialog(host, verb + ' board')
  const input = node('input')
  if (action === 'rename') {
    input.ariaLabel = 'Board name'
    input.required = true
    input.maxLength = 100
    input.pattern = '.*\\S.*'
    input.value = name
    form.append(input)
  } else
    form.append(
      node(
        'p',
        '',
        action === 'delete'
          ? 'Permanently delete “' + name + '” from this browser?'
          : 'Remove everything from “' + name + '”? You can undo this change.',
      ),
    )
  const save = node(
    'button',
    action === 'rename' ? 'primary' : 'primary destructive',
    action === 'rename' ? 'Save' : verb,
  )
  form.append(
    div(
      'dialog-buttons',
      button('Cancel', null, () => modal.close()),
      save,
    ),
  )
  form.onsubmit = (e) => {
    e.preventDefault()
    modal.close()
    submit(input.value.trim())
  }
  modal.showModal()
  if (action === 'rename') input.select()
}
