import { expect, test } from '../fixtures/seed';

/**
 * T-41 / PRD flow 2 — Owner creates a Viewer invite, copies the link, a new user signs up
 * through the invite, Owner assigns a task to them, and the Viewer sees the read-only banner.
 */
test('flow 2: invite, accept as a new user, assign a task and read-only Viewer', async ({
  appPage: ownerPage,
  browser,
  seeded,
}) => {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const inviteeEmail = `viewer-${suffix}@example.com`;

  // Owner opens S12 Members and creates a Viewer invite.
  await ownerPage.goto(`/w/${seeded.workspaceSlug}/settings/members`);
  await ownerPage.getByTestId('open-invite-dialog').click();
  await ownerPage.getByLabel('Email').fill(inviteeEmail);
  await ownerPage.getByRole('dialog').getByLabel('Role').click();
  await ownerPage.getByRole('option', { name: 'Viewer' }).click();
  await ownerPage.getByTestId('invite-submit').click();

  const inviteLink = ownerPage.getByTestId('invite-link');
  await expect(inviteLink).toBeVisible();
  const url = await inviteLink.inputValue();
  expect(url).toMatch(/\/invites\/[a-f0-9]{64}$/);

  // A brand-new browser context follows the link (anonymous visitor).
  const viewerContext = await browser.newContext();
  try {
    const viewerPage = await viewerContext.newPage();
    await viewerPage.goto(url);
    await expect(viewerPage.getByTestId('invite-valid')).toContainText(seeded.workspaceName);
    await viewerPage.getByRole('link', { name: 'Create an account to accept' }).click();
    await expect(viewerPage).toHaveURL(/\/signup\?next=/);

    await viewerPage.getByLabel('Email').fill(inviteeEmail);
    await viewerPage.getByLabel('Display name').fill('E2E Viewer');
    await viewerPage.getByLabel('Password').fill('Passw0rd!');
    await viewerPage.getByTestId('signup-submit').click();
    await expect(viewerPage).toHaveURL(/\/invites\/[a-f0-9]{64}$/);
    await viewerPage.getByTestId('invite-accept').click();
    await expect(viewerPage).toHaveURL(/\/w\/[^/]+\/projects$/);

    // Owner assigns a task on the General board to the new Viewer.
    await ownerPage.goto(`/w/${seeded.workspaceSlug}/projects/${seeded.projectId}/board`);
    await ownerPage.getByTestId('quick-add-open-TODO').click();
    await ownerPage.getByRole('textbox', { name: 'Task title, then Enter' }).fill('Assign to viewer');
    await ownerPage.getByRole('textbox', { name: 'Task title, then Enter' }).press('Enter');
    const ownerCard = ownerPage.getByRole('button', { name: /Assign to viewer/ });
    await expect(ownerCard).toBeVisible();
    await ownerCard.click();

    await ownerPage.getByTestId('task-assignee-field').locator('[role="combobox"]').click();
    await ownerPage.getByRole('option', { name: 'E2E Viewer' }).click();
    await expect(
      ownerPage.getByTestId('task-assignee-field').locator('[role="combobox"]'),
    ).toHaveText('E2E Viewer');
    // The temporary Drawer hides the board from the a11y tree; close it before checking the card avatar.
    await ownerPage.getByTestId('task-drawer-close').click();
    await expect(
      ownerPage.getByRole('img', { name: 'Assigned to E2E Viewer' }),
    ).toBeVisible();

    // The Viewer sees the read-only banner and cannot edit the task.
    await viewerPage.goto(`/w/${seeded.workspaceSlug}/projects/${seeded.projectId}/board`);
    await expect(viewerPage.getByText('Read-only: your role is Viewer.')).toBeVisible();
    // dnd-kit marks non-draggable Viewer cards aria-disabled="true", so Playwright refuses a
    // direct click; the overflow menu's "Open" action is the enabled path to the read-only drawer.
    await viewerPage.locator('[data-testid^="task-menu-button-"]').click();
    await viewerPage.getByRole('menuitem', { name: 'Open' }).click();
    await expect(viewerPage.getByTestId('task-title-field')).toBeDisabled();
    await expect(viewerPage.getByText('You have read-only access to tasks.')).toBeVisible();
  } finally {
    await viewerContext.close();
  }
});
