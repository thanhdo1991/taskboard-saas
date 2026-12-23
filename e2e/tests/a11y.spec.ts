import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { API_ORIGIN } from '../playwright.config';
import { expect, test } from '../fixtures/seed';

/**
 * T-43 / PT-14 / NFR-03 — axe-core scans on S1, S2, S7, S9, S10, S12 and S14 (plus P1
 * popups/drawers) with a zero serious/critical threshold. Modalities (minor / moderate) are
 * reported but do not fail the gate.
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

/** Keyboard reachability sanity: focus must land inside the open overlay. */
async function expectFocusWithin(page: Page, selector: string): Promise<void> {
  const focused = await page.evaluate(
    (sel) => Boolean(document.activeElement?.closest(sel)),
    selector,
  );
  expect(focused, `focus should be inside ${selector}`).toBe(true);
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

test('a11y: S10 comment actions menu and inline comment editor', async ({
  appPage: page,
  seeded,
}) => {
  const created = await page.request.post(
    `${API_ORIGIN}/api/v1/projects/${seeded.projectId}/tasks`,
    {
      data: { title: 'A11y comment probe', status: 'TODO' },
      headers: { 'X-CSRF-Token': seeded.csrfToken },
    },
  );
  expect(created.status()).toBe(201);
  const {
    data: { task },
  } = (await created.json()) as { data: { task: { id: string } } };
  // Created by the seeded Owner — the same user as `appPage`, so Edit is offered.
  const comment = await page.request.post(`${API_ORIGIN}/api/v1/tasks/${task.id}/comments`, {
    data: { body: 'A11y comment probe body' },
    headers: { 'X-CSRF-Token': seeded.csrfToken },
  });
  expect(comment.status()).toBe(201);
  const {
    data: { comment: posted },
  } = (await comment.json()) as { data: { comment: { id: string } } };

  await page.goto(
    `/w/${seeded.workspaceSlug}/projects/${seeded.projectId}/board?task=${task.id}`,
  );
  const trigger = page.getByTestId(`comment-actions-${posted.id}`);
  await expect(trigger).toBeVisible();

  await trigger.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expectFocusWithin(page, '[role="menu"]');
  await expectNoSeriousViolations(page, 'S10 Comment actions menu');

  // `disableRestoreFocus` on <Menu> avoids racing with the editor's autoFocus, so Esc on the
  // menu closes it cleanly (focus restoration on menu-only Escape is a separate known issue).
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  await trigger.click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const editor = page.getByTestId(`comment-edit-input-${posted.id}`);
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await expectNoSeriousViolations(page, 'S10 inline comment editor');

  // Esc cancels only the editor and returns focus to the actions trigger, keeping S10 open.
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.getByTestId('task-title-field')).toBeVisible();
});

test('a11y: S9 board with project Activity panel drawer open', async ({
  appPage: page,
  seeded,
}) => {
  const created = await page.request.post(
    `${API_ORIGIN}/api/v1/projects/${seeded.projectId}/tasks`,
    {
      data: { title: 'A11y project activity probe', status: 'TODO' },
      headers: { 'X-CSRF-Token': seeded.csrfToken },
    },
  );
  expect(created.status()).toBe(201);

  await page.goto(`/w/${seeded.workspaceSlug}/projects/${seeded.projectId}/board`);
  await page.getByTestId('board-activity-button').click();
  await expect(page.locator('#board-activity-drawer-title')).toBeVisible();
  await expect(page.getByTestId('activity-list')).toBeVisible();
  await expectFocusWithin(page, '.MuiDrawer-paper');
  await expectNoSeriousViolations(page, 'S9 project Activity drawer');

  await page.keyboard.press('Escape');
  await expect(page.locator('#board-activity-drawer-title')).toHaveCount(0);
});

test('a11y: S14 profile form and timezone Autocomplete listbox', async ({ appPage: page }) => {
  await page.goto('/settings/profile');
  await expect(page.getByRole('heading', { name: 'Your profile' })).toBeVisible();
  await expectNoSeriousViolations(page, 'S14 ProfileSettings form');

  // The combobox carries the accessible label "Timezone" (shared with the listbox).
  const timezone = page.getByRole('combobox', { name: 'Timezone' });
  await expect(timezone).toBeVisible();
  await timezone.click();
  const listbox = page.getByRole('listbox', { name: 'Timezone' });
  await expect(listbox).toBeVisible();
  await expectFocusWithin(page, '[role="combobox"], [role="listbox"]');
  await expectNoSeriousViolations(page, 'S14 timezone Autocomplete listbox');

  await page.keyboard.press('Escape');
  await expect(listbox).toHaveCount(0);
  await expect(timezone).toBeFocused();
});
