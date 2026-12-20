type FeedCommand = 'projects' | 'devRefresh'
const minute = 60_000
const period = { projects: 10 * minute, devRefresh: 15 * minute }
const commands = ['projects', 'devRefresh'] as const

// The native startup issues both requests. Only a response moves the normal
// deadline. A lost event or failed attempt cannot silence a feed indefinitely.
export function contentSchedule(now: () => number = Date.now) {
  const started = now()
  const next = { projects: started + 2 * minute, devRefresh: started + 2 * minute }
  function record(command: FeedCommand, success: boolean) {
    next[command] = now() + (success ? period[command] : 2 * minute)
  }
  function due(active: boolean): FeedCommand[] {
    if (!active) return []
    const time = now()
    return commands.filter(command => {
      if (time < next[command] && next[command] - time <= period[command]) return false
      record(command, false)
      return true
    })
  }
  return { record, due }
}
