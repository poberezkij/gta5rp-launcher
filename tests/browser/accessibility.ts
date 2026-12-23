import { expect, type Locator } from '@playwright/test'
import axe from 'axe-core'

declare global { interface Window { axe: typeof axe } }

export async function checkAccess(scope: Locator) {
  const page = scope.page()
  if (!await page.evaluate(() => !!window.axe)) {
    await page.route('**/test-axe.js', route => route.fulfill({
      contentType: 'application/javascript', body: axe.source,
    }), { times: 1 })
    await page.addScriptTag({ url: '/test-axe.js' })
  }
  const violations = await scope.evaluate(async element => {
    await document.fonts.ready
    const root = element === document.documentElement
    const { violations } = await window.axe.run(root ? document : element)
    return violations.filter(v => root || ['serious', 'critical'].includes(v.impact ?? '')).map(v =>
      [v.id, v.nodes.map(node => [node.target, node.failureSummary])])
  })
  expect(violations).toEqual([])
}
