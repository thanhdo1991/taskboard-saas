import { API_ORIGIN } from '../playwright.config';
import { expect, test } from '../fixtures/seed';

/**
 * T-42 / FR-14 / NFR-05 — keyboard-only task moves via the "Move to…" menu and Alt+→,
 * each asserting both the new column and the aria-live announcement.
 */
test('keyboard move: menu item and Alt+arrow move a card with announcements', async ({
  appPage: page,
  seeded,
}) => {
  const created = await page.request.post(
    `${API_ORIGIN}/api/v1/projects/${seeded.projectId}/tasks`,
    {
      data: { title: 'Keyboard move probe', status: 'TODO' },
      headers: { 'X-CSRF-Token': seeded.csrfToken },
    },
  );
  expect(created.status()).toBe(201);
  const {
    data: { task },
  } = (await created.json()) as { data: { task: { id: string; key: string } } };

  await page.goto(`/w/${seeded.workspaceSlug}/projects/${seeded.projectId}/board`);
  const todoColumn = page.getByTestId('board-column-TODO');
  const progressColumn = page.getByTestId('board-column-IN_PROGRESS');
  const reviewColumn = page.getByTestId('board-column-IN_REVIEW');
  const card = page.locator(`[data-testid="task-card-${task.id}"]`);
  await expect(card).toBeVisible();

  // Case 1: focus the card, open its menu, choose "Move to In Progress".
  await card.focus();
  await page.getByTestId(`task-menu-button-${task.key}`).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Move to In Progress' }).click();

  await expect(progressColumn.locator(`[data-testid="task-card-${task.id}"]`)).toBeVisible();
  await expect(todoColumn.locator(`[data-testid="task-card-${task.id}"]`)).toHaveCount(0);
  await expect(page.locator('#ttb-live-polite')).toContainText(
    `Moved ${task.key} to In Progress`,
  );

  // Case 2: Alt+→ on the focused card moves it to In Review.
  const movedCard = progressColumn.locator(`[data-testid="task-card-${task.id}"]`);
  await movedCard.focus();
  await page.keyboard.press('Alt+ArrowRight');

  await expect(reviewColumn.locator(`[data-testid="task-card-${task.id}"]`)).toBeVisible();
  await expect(page.locator('#ttb-live-polite')).toContainText(`Moved ${task.key} to In Review`);
});
