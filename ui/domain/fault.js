// Never forward a raw message, filename, URL or rejection value.
export function faultCommand(kind, stack) {
  const prefix = 'jsFault:' + kind + '|'
  const locations = []
  if (typeof stack === 'string') {
    for (const match of stack
      .slice(0, 6000)
      .matchAll(
        /(?:https?:\/\/tauri\.localhost|tauri:\/\/localhost)\/((?:(?:core|domain|screens|shell)\/)?[a-z]+\.js):(\d+):(\d+)/gi,
      )) {
      const loc = 'ui/' + match[1] + ':' + match[2] + ':' + match[3]
      if (prefix.length + locations.join(',').length + loc.length + 1 > 160) break
      locations.push(loc)
    }
  }
  return prefix + locations.join(',')
}
