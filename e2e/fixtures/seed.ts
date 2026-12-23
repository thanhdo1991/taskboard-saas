import {
  expect,
  request,
  test as base,
  type APIRequestContext,
  type BrowserContext,
  type Cookie,
  type Page,
} from '@playwright/test';

/** Minimal Playwright storage state with cookies only (no origins needed for session auth). */
interface SessionStorageState {
  cookies: Cookie[];
  origins: [];
}
import { API_ORIGIN, WEB_ORIGIN } from '../playwright.config';

/**
 * T-41 — creates a fresh user, workspace and `General` project through the real API, then
 * exposes the session cookies so a Playwright context starts authenticated without repeating
 * the sign-up UI in every spec.
 */

const PASSWORD = 'Passw0rd!';

export interface SeededWorkspace {
  email: string;
  password: string;
  userId: string;
  displayName: string;
  workspaceId: string;
  workspaceSlug: string;
  workspaceName: string;
  projectId: string;
  projectName: string;
  sessionToken: string;
  csrfToken: string;
}

function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function readSetCookie(response: { headers(): Record<string, string> }, name: string): string {
  const raw = response.headers()['set-cookie'] ?? '';
  // Playwright joins multiple Set-Cookie headers with '\n'; proxies may use ', '.
  const prefix = `${name}=`;
  for (const entry of raw.split(/[\n,]/)) {
    const part = entry.trim();
    if (part.startsWith(prefix)) {
      const value = part.slice(prefix.length).split(';')[0] ?? '';
      return decodeURIComponent(value);
    }
  }
  throw new Error(`Expected Set-Cookie ${name} in response`);
}

/** Calls the public API with a request context bound to the API origin. */
export async function createApiContext(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: API_ORIGIN, extraHTTPHeaders: { Accept: 'application/json' } });
}

export async function seedWorkspace(
  api: APIRequestContext,
  label = 'E2E Workspace',
): Promise<SeededWorkspace> {
  const suffix = uniqueSuffix();
  const email = `e2e-${suffix}@example.com`;
  const displayName = `Owner ${suffix}`;

  const signup = await api.post('/api/v1/auth/signup', {
    data: { email, password: PASSWORD, displayName },
  });
  expect(signup.status(), 'signup should succeed').toBe(201);
  const sessionToken = readSetCookie(signup, 'ttb_session');
  const csrfToken = readSetCookie(signup, 'ttb_csrf');
  const signupPayload = (await signup.json()) as {
    data: { user: { id: string; displayName: string } };
  };

  const createWorkspace = await api.post(
    '/api/v1/workspaces',
    { data: { name: `${label} ${suffix}` }, headers: { 'X-CSRF-Token': csrfToken } },
  );
  expect(createWorkspace.status(), 'workspace creation should succeed').toBe(201);
  const payload = (await createWorkspace.json()) as {
    data: {
      workspace: { id: string; name: string; slug: string };
      project: { id: string; name: string };
    };
  };

  return {
    email,
    password: PASSWORD,
    userId: signupPayload.data.user.id,
    displayName: signupPayload.data.user.displayName,
    workspaceId: payload.data.workspace.id,
    workspaceSlug: payload.data.workspace.slug,
    workspaceName: payload.data.workspace.name,
    projectId: payload.data.project.id,
    projectName: payload.data.project.name,
    sessionToken,
    csrfToken,
  };
}

/** Converts the seeded session + CSRF cookies into a Playwright storage state. */
export function storageStateFor(
  seeded: SeededWorkspace,
  cookieDomain = 'localhost',
): SessionStorageState {
  const base = {
    domain: cookieDomain,
    path: '/',
    expires: -1,
    secure: false,
    httpOnly: false,
    sameSite: 'Lax' as const,
  };
  const cookies: Cookie[] = [
    { ...base, name: 'ttb_session', value: seeded.sessionToken, httpOnly: true },
    { ...base, name: 'ttb_csrf', value: seeded.csrfToken },
  ];
  return { cookies, origins: [] };
}

export const test = base.extend<{
  seeded: SeededWorkspace;
  seededContext: BrowserContext;
  appPage: Page;
}>({
  seeded: async ({ playwright }, use) => {
    const api = await playwright.request.newContext({
      baseURL: API_ORIGIN,
      extraHTTPHeaders: { Accept: 'application/json' },
    });
    try {
      const data = await seedWorkspace(api);
      await use(data);
    } finally {
      await api.dispose();
    }
  },
  // Do NOT override Playwright's `context` fixture: specs using the base `page` (e.g. sign-in
  // a11y) must stay anonymous. Only `appPage` gets the seeded authenticated storage state.
  seededContext: async ({ browser, seeded }, use) => {
    const host = new URL(WEB_ORIGIN).hostname;
    const context = await browser.newContext({ storageState: storageStateFor(seeded, host) });
    await use(context);
    await context.close();
  },
  appPage: async ({ seededContext }, use) => {
    const page = await seededContext.newPage();
    await use(page);
  },
});

export { expect };
