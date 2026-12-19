import { flushSync, mount, unmount } from 'svelte'
import { writable, type Writable } from 'svelte/store'
import Profile from './Profile.svelte'
import type { ProfileModel } from './model'

let active: { model: Writable<ProfileModel>; instance: ReturnType<typeof mount> } | undefined

export function renderProfile(target: HTMLElement, view: ProfileModel) {
  flushSync(() => {
    if (active) return active.model.set(view)
    target.replaceChildren()
    const model = writable(view)
    active = { model, instance: mount(Profile, { target, props: { model } }) }
  })
}

export function destroyProfile() {
  if (!active) return
  void unmount(active.instance)
  active = undefined
}
