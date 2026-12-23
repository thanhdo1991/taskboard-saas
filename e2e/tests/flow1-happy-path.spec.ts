import { expect, test } from '@playwright/test';

/**
 * T-41 / PRD flow 1 — sign-up → create workspace → General board → quick add →
 * drawer inline edit → drag to another column → post a comment.
 */
test('flow 1: sign-up, workspace, quick add, drawer edit, drag and comment', async ({ page }) => {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const email = `flow1-${suffix}@example.com`;
  const workspaceName = `Flow One ${suffix}`;

  // S2 sign-up
  await page.goto('/signup');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Display name').fill('Flow Owner');
  await page.getByLabel('Password').fill('Passw0rd!');
  await page.getByTestId('signup-submit').click();
  await expect(page).toHaveURL(/\/onboarding\/workspace$/);

  // S5 workspace creation (server also creates the General project in one tx)
  await page.getByLabel('Workspace name').fill(workspaceName);
  await page.getByTestId('onboarding-submit').click();
  await expect(page).toHaveURL(/\/w\/[^/]+\/projects\/[^/]+\/board$/);
  await expect(page.getByRole('region', { name: /Todo/ })).toBeVisible();

  // S7 project list still shows General
  const projectListUrl = page.url().replace(/\/projects\/[^/]+\/board$/, '/projects');
  await page.goto(projectListUrl);
  // The sidebar "Main navigation" also has a "General" link, so scope to the project card.
  const generalProjectLink = page
    .locator('[data-testid^="project-card-"]')
    .getByRole('link', { name: 'General' });
  await expect(generalProjectLink).toBeVisible();
  await generalProjectLink.click();
  await expect(page).toHaveURL(/\/projects\/[^/]+\/board$/);

  // S9 quick add in Todo
  await page.getByTestId('quick-add-open-TODO').click();
  await page
    .getByRole('textbox', { name: 'Task title, then Enter' })
    .fill('E2E quick task');
  await page.getByRole('textbox', { name: 'Task title, then Enter' }).press('Enter');
  const card = page.getByRole('button', { name: /E2E quick task/ });
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('data-status', 'TODO');

  // S10 drawer inline title edit
  await card.click();
  const titleField = page.getByTestId('task-title-field');
  await expect(titleField).toHaveValue('E2E quick task');
  await titleField.fill('E2E quick task renamed');
  await titleField.press('Enter');
  await expect(page.getByText('Saved')).toBeVisible();
  await expect(page.getByTestId('task-title-field')).toHaveValue('E2E quick task renamed');

  // Comment on the task while the drawer is open
  await page.getByTestId('comment-input').fill('Reproduced during E2E flow.');
  await page.getByTestId('comment-submit').click();
  // Scope to the rendered comment: the composer textarea briefly shares the same text before
  // the mutation's onSuccess clears it.
  await expect(
    page.getByTestId('comment-item').getByText('Reproduced during E2E flow.'),
  ).toBeVisible();

  await page.getByTestId('task-drawer-close').click();
  const renamedCard = page.getByRole('button', { name: /E2E quick task renamed/ });
  await expect(renamedCard).toBeVisible();

  // Drag from Todo to In Progress
  await renamedCard.dragTo(page.getByTestId('board-column-list-IN_PROGRESS'), {
    targetPosition: { x: 60, y: 40 },
    steps: 12,
  });
  await expect(
    page.locator('[data-testid="board-column-IN_PROGRESS"]').getByRole('button', { name: /E2E quick task renamed/ }),
  ).toBeVisible();
  await expect(page.locator('#ttb-live-polite')).toContainText('Moved');
});
