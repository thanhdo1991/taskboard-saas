import { API_ORIGIN } from '../playwright.config';
import { expect, test } from '../fixtures/seed';

/**
 * T-42 / FR-13 — intercept the tasks move endpoint with a 500 and assert that the optimistic card
 * animates back to its source column, the rollback snackbar appears, and no ghost or duplicate
 * card is left behind.
 */
test('flow 3: failed drag reverts the card and keeps the column counts unchanged', async ({
  appPage: page,
  seeded,
}) => {
  const created = await page.request.post(
    `${API_ORIGIN}/api/v1/projects/${seeded.projectId}/tasks`,
    {
      data: { title: 'Rollback probe', status: 'IN_REVIEW' },
      headers: { 'X-CSRF-Token': seeded.csrfToken },
    },
  );
  expect(created.status()).toBe(201);
  const {
    data: { task },
  } = (await created.json()) as { data: { task: { id: string; key: string } } };

  await page.goto(`/w/${seeded.workspaceSlug}/projects/${seeded.projectId}/board`);
  const reviewColumn = page.getByTestId('board-column-IN_REVIEW');
  const doneColumn = page.getByTestId('board-column-DONE');
  const card = reviewColumn.locator(`[data-testid="task-card-${task.id}"]`);
  await expect(card).toBeVisible();
  await expect(reviewColumn.getByTestId('column-count')).toHaveText('1');
  await expect(doneColumn.getByTestId('column-count')).toHaveText('0');

  await page.route('**/api/v1/tasks/*/move', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'boom' } }),
    }),
  );

  await card.dragTo(page.getByTestId('board-column-list-DONE'), {
    targetPosition: { x: 60, y: 40 },
    steps: 12,
  });

  // Rollback: the card is back in In Review, Done is still empty, no duplicate was created.
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('data-status', 'IN_REVIEW');
  await expect(doneColumn.locator('[data-testid^="task-card-"]')).toHaveCount(0);
  await expect(reviewColumn.locator('[data-testid^="task-card-"]')).toHaveCount(1);
  await expect(reviewColumn.getByTestId('column-count')).toHaveText('1');
  await expect(
    page.locator('.MuiSnackbar-root').getByText("Couldn't move task — restored"),
  ).toBeVisible();
  await expect(page.locator('#ttb-live-assertive')).toContainText("Couldn't move task — restored");
});
