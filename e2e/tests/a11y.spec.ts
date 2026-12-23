import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { API_ORIGIN } from '../playwright.config';
import { expect, test } from '../fixtures/seed';

/**
 * T-43 / NFR-03 — axe-core scans on S1, S2, S7, S9, S10 and S12 with a zero serious/critical
 * threshold. Modalities (minor / moderate) are reported but do not fail the gate.
 */
async function expectNoSeriousViolations(page: Page, screenName: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  expect(
    serious.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s)`),
    `serious/critical axe violations on ${screenName}`,
  ).toEqual([]);
}

test('a11y: S1 SignInScreen and S2 SignUpScreen', async ({ page }) => {
  await page.goto('/signin');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expectNoSeriousViolations(page, 'S1 SignInScreen');

  await page.goto('/signup');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await expectNoSeriousViolations(page, 'S2 SignUpScreen');
});

test('a11y: S7 ProjectListScreen and S9 BoardScreen', async ({ appPage: page, seeded }) => {
  await page.goto(`/w/${seeded.workspaceSlug}/projects`);
  await expect(
    page.getByRole('main').getByRole('heading', { name: 'Projects', exact: true }),
  ).toBeVisible();
  await expectNoSeriousViolations(page, 'S7 ProjectListScreen');

  await page.goto(`/w/${seeded.workspaceSlug}/projects/${seeded.projectId}/board`);
  await expect(page.getByRole('region', { name: /Todo/ })).toBeVisible();
  await expectNoSeriousViolations(page, 'S9 BoardScreen');
});

test('a11y: S10 TaskDrawer (open dialog)', async ({ appPage: page, seeded }) => {
  const created = await page.request.post(
    `${API_ORIGIN}/api/v1/projects/${seeded.projectId}/tasks`,
    {
      data: { title: 'A11y drawer probe', status: 'TODO' },
      headers: { 'X-CSRF-Token': seeded.csrfToken },
    },
  );
  expect(created.status()).toBe(201);
  const {
    data: { task },
  } = (await created.json()) as { data: { task: { id: string } } };

  await page.goto(
    `/w/${seeded.workspaceSlug}/projects/${seeded.projectId}/board?task=${task.id}`,
  );
  await expect(page.getByTestId('task-title-field')).toBeVisible();
  await expectNoSeriousViolations(page, 'S10 TaskDrawer');
});

test('a11y: S12 MembersScreen', async ({ appPage: page, seeded }) => {
  await page.goto(`/w/${seeded.workspaceSlug}/settings/members`);
  await expect(
    page.getByRole('main').getByRole('heading', { name: 'Members', exact: true }),
  ).toBeVisible();
  await expectNoSeriousViolations(page, 'S12 MembersScreen');
});
