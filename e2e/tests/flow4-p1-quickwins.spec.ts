import type { APIRequestContext } from '@playwright/test';
import { API_ORIGIN } from '../playwright.config';
import { expect, test, type SeededWorkspace } from '../fixtures/seed';

/**
 * PT-14 / FR-26, FR-32, FR-33, FR-34 — focused cross-role E2E flows for the P1 quick-win
 * batch. Setup uses the real API with the seeded Owner session so the specs stay fast and
 * deterministic; all user-visible assertions run against the actual web client.
 */

/** Structural subset of Playwright's `playwright` fixture used to spawn extra API contexts. */
interface ApiContextFactory {
  request: {
    newContext(options: {
      baseURL: string;
      extraHTTPHeaders: Record<string, string>;
    }): Promise<APIRequestContext>;
  };
}

interface RoleSession {
  api: APIRequestContext;
  csrfToken: string;
  displayName: string;
  userId: string;
}

function readSetCookie(response: { headers(): Record<string, string> }, name: string): string {
  const raw = response.headers()['set-cookie'] ?? '';
  const prefix = `${name}=`;
  for (const entry of raw.split(/[\n,]/)) {
    const part = entry.trim();
    if (part.startsWith(prefix)) {
      return decodeURIComponent(part.slice(prefix.length).split(';')[0] ?? '');
    }
  }
  throw new Error(`Expected Set-Cookie ${name}`);
}

/** Signs up a fresh user and accepts an Owner-created invite for `role` purely via the API. */
async function createRoleSession(
  playwright: ApiContextFactory,
  ownerRequest: APIRequestContext,
  owner: SeededWorkspace,
  role: 'VIEWER' | 'MEMBER',
): Promise<RoleSession> {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const email = `e2e-${role.toLowerCase()}-${suffix}@example.com`;
  const displayName = `E2E ${role === 'VIEWER' ? 'Viewer' : 'Member'} ${suffix}`;
  const api = await playwright.request.newContext({
    baseURL: API_ORIGIN,
    extraHTTPHeaders: { Accept: 'application/json' },
  });
  try {
    const signup = await api.post('/api/v1/auth/signup', {
      data: { email, password: 'Passw0rd!', displayName },
    });
    expect(signup.status(), 'signup should succeed').toBe(201);
    const csrfToken = readSetCookie(signup, 'ttb_csrf');
    const {
      data: { user },
    } = (await signup.json()) as { data: { user: { id: string; displayName: string } } };

    const invite = await ownerRequest.post(
      `${API_ORIGIN}/api/v1/workspaces/${owner.workspaceId}/invites`,
      { data: { email, role }, headers: { 'X-CSRF-Token': owner.csrfToken } },
    );
    expect(invite.status(), 'invite creation should succeed').toBe(201);
    const {
      data: { inviteUrl },
    } = (await invite.json()) as { data: { inviteUrl: string } };
    const token = inviteUrl.slice(inviteUrl.lastIndexOf('/') + 1);

    const accept = await api.post(`/api/v1/invites/${token}/accept`, {
      headers: { 'X-CSRF-Token': csrfToken },
    });
    expect(accept.status(), 'invite acceptance should succeed').toBe(200);
    return { api, csrfToken, displayName, userId: user.id };
  } catch (error) {
    await api.dispose();
    throw error;
  }
}

function boardPath(seeded: SeededWorkspace): string {
  return `/w/${seeded.workspaceSlug}/projects/${seeded.projectId}/board`;
}

test('FR-33: comment edit/delete, card badge sync and role enforcement', async ({
  appPage: page,
  seeded,
  playwright,
}) => {
  const created = await page.request.post(
    `${API_ORIGIN}/api/v1/projects/${seeded.projectId}/tasks`,
    {
      data: { title: 'FR-33 comment probe' },
      headers: { 'X-CSRF-Token': seeded.csrfToken },
    },
  );
  expect(created.status()).toBe(201);
  const {
    data: { task },
  } = (await created.json()) as { data: { task: { id: string; key: string } } };

  await page.goto(`${boardPath(seeded)}?task=${task.id}`);
  await expect(page.getByTestId('task-title-field')).toBeVisible();

  const card = page.locator(`[data-testid="task-card-${task.id}"]`);
  const actions = page.locator('[data-testid^="comment-actions-"]');

  // Post via the UI composer, then open the author's "Comment actions" menu.
  await page.getByTestId('comment-input').fill('First draft comment');
  await page.getByTestId('comment-submit').click();
  await expect(page.getByTestId('comment-item').getByText('First draft comment')).toBeVisible();
  await expect(actions).toHaveCount(1);
  const commentId = (await actions.first().getAttribute('data-testid'))!.replace(
    'comment-actions-',
    '',
  );
  await expect(card.getByText('1 comment')).toBeVisible();

  // Focus/Esc regression (real Chromium): after "Comment actions" -> Edit the inline editor owns
  // focus, and Esc cancels ONLY the editor (trigger regains focus, ?task= stays, S10 stays open).
  await actions.first().click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const editor = page.getByTestId(`comment-edit-input-${commentId}`);
  await expect(editor).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        (testId) => document.activeElement?.getAttribute('data-testid') === testId,
        `comment-edit-input-${commentId}`,
      ),
    )
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(actions.first()).toBeFocused();
  expect(page.url()).toContain(`?task=${task.id}`);
  await expect(page.getByTestId('task-title-field')).toBeVisible();

  // Edit -> new body, "(edited)" marker, board badge stays 1.
  await actions.first().click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(editor).toBeVisible();
  await editor.fill('Edited comment text');
  await page.getByTestId(`comment-save-${commentId}`).click();
  await expect(page.getByTestId('comment-item').getByText('Edited comment text')).toBeVisible();
  await expect(page.getByTestId('comment-edited')).toHaveText('(edited)');
  await expect(card.getByText('1 comment')).toBeVisible();

  // Delete -> ConfirmDialog -> "Comment deleted" placeholder, no actions, badge 0 without reload.
  await actions.first().click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete this comment?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId('comment-deleted')).toContainText('Comment deleted');
  await expect(page.getByText('Edited comment text')).toHaveCount(0);
  await expect(page.locator('[data-testid^="comment-actions-"]')).toHaveCount(0);
  await expect(card.getByText('1 comment')).toHaveCount(0);

  // Server-side role enforcement (heavy matrix lives in test:int; keep 3 E2E API checks).
  // One extra member session covers all three by toggling their role between Member and Viewer.
  const member = await createRoleSession(playwright, page.request, seeded, 'MEMBER');
  try {
    const ownComment = await member.api.post(`/api/v1/tasks/${task.id}/comments`, {
      data: { body: 'Member own comment' },
      headers: { 'X-CSRF-Token': member.csrfToken },
    });
    expect(ownComment.status()).toBe(201);
    const {
      data: { comment: own },
    } = (await ownComment.json()) as { data: { comment: { id: string } } };

    // Demote the author to Viewer: even their own comment is now read-only (403).
    const roleUrl = `${API_ORIGIN}/api/v1/workspaces/${seeded.workspaceId}/members/${member.userId}`;
    const demote = await page.request.patch(roleUrl, {
      data: { role: 'VIEWER' },
      headers: { 'X-CSRF-Token': seeded.csrfToken },
    });
    expect(demote.status()).toBe(200);
    const viewerPatch = await member.api.patch(
      `/api/v1/tasks/${task.id}/comments/${own.id}`,
      {
        data: { body: 'Viewer edit attempt' },
        headers: { 'X-CSRF-Token': member.csrfToken },
      },
    );
    expect(viewerPatch.status(), 'Viewer cannot edit even own comment').toBe(403);

    // Promote back to Member: still cannot delete another author's comment (403).
    const promote = await page.request.patch(roleUrl, {
      data: { role: 'MEMBER' },
      headers: { 'X-CSRF-Token': seeded.csrfToken },
    });
    expect(promote.status()).toBe(200);
    const ownerComment = await page.request.post(
      `${API_ORIGIN}/api/v1/tasks/${task.id}/comments`,
      {
        data: { body: 'Owner comment to moderate' },
        headers: { 'X-CSRF-Token': seeded.csrfToken },
      },
    );
    expect(ownerComment.status()).toBe(201);
    const {
      data: { comment: owner },
    } = (await ownerComment.json()) as { data: { comment: { id: string } } };
    const memberDelete = await member.api.delete(
      `/api/v1/tasks/${task.id}/comments/${owner.id}`,
      { headers: { 'X-CSRF-Token': member.csrfToken } },
    );
    expect(memberDelete.status(), 'non-author Member cannot delete another author').toBe(403);

    // Owner can delete a Member's comment (200).
    const ownerDelete = await page.request.delete(
      `${API_ORIGIN}/api/v1/tasks/${task.id}/comments/${own.id}`,
      { headers: { 'X-CSRF-Token': seeded.csrfToken } },
    );
    expect(ownerDelete.status(), 'Owner can delete a Member comment').toBe(200);
  } finally {
    await member.api.dispose();
  }
});

test('FR-26: task and project activity feeds with readable sentences and row click', async ({
  appPage: page,
  seeded,
}) => {
  const created = await page.request.post(
    `${API_ORIGIN}/api/v1/projects/${seeded.projectId}/tasks`,
    {
      data: { title: 'FR-26 activity probe', status: 'TODO' },
      headers: { 'X-CSRF-Token': seeded.csrfToken },
    },
  );
  expect(created.status()).toBe(201);
  const {
    data: { task },
  } = (await created.json()) as { data: { task: { id: string; key: string } } };

  const move = await page.request.post(`${API_ORIGIN}/api/v1/tasks/${task.id}/move`, {
    data: { status: 'IN_REVIEW' },
    headers: { 'X-CSRF-Token': seeded.csrfToken },
  });
  expect(move.status()).toBe(200);

  const commentBody = 'Activity body secret marker';
  const comment = await page.request.post(`${API_ORIGIN}/api/v1/tasks/${task.id}/comments`, {
    data: { body: commentBody },
    headers: { 'X-CSRF-Token': seeded.csrfToken },
  });
  expect(comment.status()).toBe(201);

  await page.goto(`${boardPath(seeded)}?task=${task.id}`);
  await expect(page.getByTestId('task-title-field')).toBeVisible();
  const taskActivity = page.getByTestId('activity-list');
  await expect(taskActivity).toBeVisible();
  const taskActivityText = await taskActivity.innerText();
  expect(taskActivityText).toContain(seeded.displayName);
  expect(taskActivityText).toContain(task.key);
  expect(taskActivityText).not.toMatch(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  );
  expect(taskActivityText).not.toContain(commentBody);

  const sentence = `${seeded.displayName} commented on ${task.key}`;
  await expect(page.getByTestId('activity-item').filter({ hasText: sentence })).toBeVisible();

  // Close S10, open the project Activity panel and click the live task entry.
  await page.getByTestId('task-drawer-close').click();
  await expect(page.getByTestId('task-title-field')).toHaveCount(0);
  await page.getByTestId('board-activity-button').click();
  await expect(page.locator('#board-activity-drawer-title')).toBeVisible();
  await expect(page.getByTestId('activity-list')).toBeVisible();

  const projectEntry = page
    .getByTestId('activity-item')
    .filter({ hasText: sentence })
    .getByRole('button');
  await expect(projectEntry).toBeVisible();
  await projectEntry.click();
  await expect(page).toHaveURL(new RegExp(`[?&]task=${task.id}(?:&|$)`));
  await expect(page.getByTestId('task-title-field')).toBeVisible();
  await expect(page.locator('#board-activity-drawer-title')).toHaveCount(0);
});

test('FR-32: board polls a teammate task without reload or skeleton flash', async ({
  appPage: page,
  seeded,
}) => {
  await page.clock.install();
  await page.goto(boardPath(seeded), { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('board-view')).toBeVisible();
  const polledCard = page.locator('[data-testid^="task-card-"]', { hasText: 'Polled teammate task' });
  await expect(polledCard).toHaveCount(0);

  await page.evaluate(() => {
    const store = window as unknown as { __sawBoardSkeleton?: boolean };
    store.__sawBoardSkeleton = false;
    const mark = (): void => {
      if (document.querySelector('[data-testid="board-skeleton"]')) {
        store.__sawBoardSkeleton = true;
      }
    };
    new MutationObserver(mark).observe(document.body, { childList: true, subtree: true });
    mark();
  });

  // page.request shares the Owner session cookies but does NOT touch the open tab's React Query
  // cache, so this create is only discovered through the 15 s board poll.
  const created = await page.request.post(
    `${API_ORIGIN}/api/v1/projects/${seeded.projectId}/tasks`,
    {
      data: { title: 'Polled teammate task' },
      headers: { 'X-CSRF-Token': seeded.csrfToken },
    },
  );
  expect(created.status()).toBe(201);

  await page.clock.runFor(15_500);
  await expect(polledCard).toBeVisible({ timeout: 10_000 });
  const sawSkeleton = await page.evaluate(
    () => (window as unknown as { __sawBoardSkeleton?: boolean }).__sawBoardSkeleton,
  );
  expect(sawSkeleton, 'polling must never flash board skeletons').toBe(false);
});

test('FR-34: profile live preview, partial save and timezone due-date chip', async ({
  appPage: page,
  seeded,
}) => {
  // Fixed instant where Pacific/Kiritimati (UTC+14) is one calendar day ahead of UTC, so the
  // same dueDate changes classification from "due today" to "overdue" without shifting its label.
  await page.clock.install({ time: new Date('2026-12-23T15:00:00Z') });
  const dueDate = '2026-12-23';
  const created = await page.request.post(
    `${API_ORIGIN}/api/v1/projects/${seeded.projectId}/tasks`,
    {
      data: { title: 'FR-34 timezone chip probe', dueDate },
      headers: { 'X-CSRF-Token': seeded.csrfToken },
    },
  );
  expect(created.status()).toBe(201);
  const {
    data: { task },
  } = (await created.json()) as { data: { task: { id: string } } };

  const card = page.locator(`[data-testid="task-card-${task.id}"]`);
  await page.goto(boardPath(seeded));
  await expect(card).toBeVisible();
  const dueChip = card.locator('.MuiChip-root[aria-label^="Due "]');
  await expect(dueChip).toBeVisible();
  const beforeLabel = await dueChip.getAttribute('aria-label');
  const beforeText = await dueChip.innerText();
  const beforeBg = await dueChip.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(beforeLabel).toBe('Due Dec 23, 2026');

  await page.goto('/settings/profile');
  await expect(page.getByRole('heading', { name: 'Your profile' })).toBeVisible();
  const save = page.getByTestId('profile-save');
  await expect(save).toBeDisabled();

  const previewAvatar = page.getByTestId('profile-avatar-preview').locator('.MuiAvatar-root');
  const beforeInitials = await previewAvatar.innerText();
  const beforeColor = await previewAvatar.evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.getByLabel('Display name').fill('Zoe Kiritimati');

  // Pick a palette swatch distinct from the current avatar colour.
  const swatches = page.locator('fieldset button[aria-label]');
  let changedColor = false;
  for (let i = 0; i < (await swatches.count()); i += 1) {
    const swatch = swatches.nth(i);
    const bg = await swatch.evaluate((el) => getComputedStyle(el).backgroundColor);
    if (bg !== beforeColor) {
      await swatch.click();
      changedColor = true;
      break;
    }
  }
  expect(changedColor, 'a distinct palette swatch should exist').toBe(true);

  // Live preview updates before Save.
  await expect(previewAvatar).toHaveText('ZK');
  expect(beforeInitials).not.toBe('ZK');
  const afterColor = await previewAvatar.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(afterColor).not.toBe(beforeColor);
  await expect(save).toBeEnabled();

  const timezone = page.getByRole('combobox', { name: 'Timezone' });
  await timezone.click();
  await timezone.fill('Kiritimati');
  await page.getByRole('option', { name: /Pacific\/Kiritimati/ }).click();
  await expect(timezone).toHaveValue('Pacific/Kiritimati');

  await save.click();
  await expect(page.getByTestId('profile-saved')).toHaveText('Profile saved');

  await page.goto(boardPath(seeded));
  await expect(page.getByRole('button', { name: 'Account menu — ZK' })).toBeVisible();
  await expect(card).toBeVisible();
  await expect(dueChip).toBeVisible();
  expect(await dueChip.innerText(), 'printed due date must not shift').toBe(beforeText);
  expect(await dueChip.getAttribute('aria-label')).toBe(beforeLabel);
  const afterBg = await dueChip.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(afterBg, 'due-date chip status colour must reflect the new timezone').not.toBe(beforeBg);
});
