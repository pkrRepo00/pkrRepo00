import { expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

export async function checkAccessibility(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(results.violations.map((v) => [v.id, v.nodes[0].failureSummary, v.nodes[0].target])).toEqual([])
}
