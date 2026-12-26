import { flushSync, mount, unmount } from 'svelte'
import { writable, type Writable } from 'svelte/store'
import Profile from './Profile.svelte'
import type { ProfileModel } from './model'

let active: { model: Writable<ProfileModel>; instance: ReturnType<typeof mount> } | undefined

export function renderProfile(target: HTMLElement, view: ProfileModel) {
  const retry = target.querySelector('.favoritePanel .uiError button:focus')
  flushSync(() => {
    if (active) return active.model.set(view)
    target.replaceChildren()
    const model = writable(view)
    active = { model, instance: mount(Profile, { target, props: { model } }) }
  })
  if (retry && !retry.isConnected) {
    const next = target.querySelector<HTMLButtonElement>('.favoriteEntry') ?? target.querySelector<HTMLButtonElement>('.favoritePanel button')
    next?.focus({ preventScroll: true })
  }
}

export function destroyProfile() {
  if (!active) return
  void unmount(active.instance)
  active = undefined
}
