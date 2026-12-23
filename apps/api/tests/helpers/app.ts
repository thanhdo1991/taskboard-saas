import type { PrismaClient } from '@prisma/client';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildServer } from '../../src/server';
import { getTestPrisma, truncateAll } from './db';

export const API = '/api/v1';
export const TEST_PASSWORD = 'Passw0rd!';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface RequestOptions {
  body?: unknown;
  headers?: Record<string, string>;
  /**
   * `true` (default) echoes the `ttb_csrf` cookie in `X-CSRF-Token`;
   * `false` omits it (CSRF negative tests); a string sends that exact value.
   */
  csrf?: boolean | string;
}

/** Cookie jar + CSRF plumbing on top of `app.inject()` — no socket, no port. */
export class TestClient {
  readonly cookies = new Map<string, string>();

  constructor(private readonly app: FastifyInstance) {}

  get csrf(): string {
    return this.cookies.get('ttb_csrf') ?? '';
  }

  get sessionCookie(): string | undefined {
    return this.cookies.get('ttb_session');
  }

  cookieHeader(): string {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  private absorb(response: LightMyRequestResponse): void {
    const raw = response.headers['set-cookie'];
    const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
    for (const entry of entries) {
      const [pair] = String(entry).split(';');
      if (!pair) continue;
      const separator = pair.indexOf('=');
      if (separator === -1) continue;
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (value.length === 0) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async request(
    method: HttpMethod,
    url: string,
    options: RequestOptions = {},
  ): Promise<LightMyRequestResponse> {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    const cookie = this.cookieHeader();
    if (cookie) headers.cookie = cookie;

    const csrfOption = options.csrf ?? true;
    if (csrfOption === true) {
      if (this.csrf) headers['x-csrf-token'] = this.csrf;
    } else if (typeof csrfOption === 'string') {
      headers['x-csrf-token'] = csrfOption;
    }

    let payload: string | undefined;
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(options.body);
    }

    const response = await this.app.inject({
      method,
      url: url.startsWith('/') ? url : `/${url}`,
      payload,
      headers,
    });
    this.absorb(response);
    return response;
  }

  get(url: string, options?: RequestOptions) {
    return this.request('GET', url, options);
  }

  post(url: string, body?: unknown, options?: RequestOptions) {
    return this.request('POST', url, { ...options, body });
  }

  patch(url: string, body?: unknown, options?: RequestOptions) {
    return this.request('PATCH', url, { ...options, body });
  }

  delete(url: string, body?: unknown, options?: RequestOptions) {
    return this.request('DELETE', url, { ...options, body });
  }

  /** Parses the JSON body of a response. */
  json<T = any>(response: LightMyRequestResponse): T {
    return JSON.parse(response.body) as T;
  }
}

export interface TestContext {
  app: FastifyInstance;
  prisma: PrismaClient;
  /** A fresh cookie jar against the same app instance. */
  client(): TestClient;
  close(): Promise<void>;
}

export async function createTestContext(): Promise<TestContext> {
  const app = await buildServer({ logger: false });
  await app.ready();
  const prisma = getTestPrisma();
  return {
    app,
    prisma,
    client: () => new TestClient(app),
    close: async () => {
      await app.close();
    },
  };
}

export interface TestUser {
  client: TestClient;
  userId: string;
  email: string;
  password: string;
}

/** Registers a user through the real sign-up endpoint and returns an authenticated client. */
export async function signUpUser(
  ctx: TestContext,
  email: string,
  password: string = TEST_PASSWORD,
  displayName?: string,
): Promise<TestUser> {
  const client = ctx.client();
  const response = await client.post(`${API}/auth/signup`, {
    email,
    password,
    ...(displayName ? { displayName } : {}),
  });
  if (response.statusCode !== 201) {
    throw new Error(`signUpUser failed: ${response.statusCode} ${response.body}`);
  }
  const payload = client.json<{ data: { user: { id: string } } }>(response);
  return { client, userId: payload.data.user.id, email, password };
}

export interface WorkspaceBundle {
  workspace: { id: string; name: string; slug: string };
  membership: { id: string; role: string };
  project: { id: string; name: string; keyPrefix: string };
}

export async function createWorkspaceFor(
  user: TestUser,
  name = 'Acme',
): Promise<WorkspaceBundle> {
  const response = await user.client.post(`${API}/workspaces`, { name });
  if (response.statusCode !== 201) {
    throw new Error(`createWorkspaceFor failed: ${response.statusCode} ${response.body}`);
  }
  return user.client.json<{ data: WorkspaceBundle }>(response).data;
}

/** Creates a project in the user's workspace. */
export async function createProjectFor(
  user: TestUser,
  workspaceId: string,
  name: string,
): Promise<{ id: string; name: string; keyPrefix: string }> {
  const response = await user.client.post(`${API}/workspaces/${workspaceId}/projects`, { name });
  if (response.statusCode !== 201) {
    throw new Error(`createProjectFor failed: ${response.statusCode} ${response.body}`);
  }
  return user.client.json<{ data: { project: { id: string; name: string; keyPrefix: string } } }>(
    response,
  ).data.project;
}

export async function createTaskFor(
  user: TestUser,
  projectId: string,
  body: Record<string, unknown> = { title: 'Test task' },
): Promise<{ id: string; key: string; status: string; rank: string }> {
  const response = await user.client.post(`${API}/projects/${projectId}/tasks`, body);
  if (response.statusCode !== 201) {
    throw new Error(`createTaskFor failed: ${response.statusCode} ${response.body}`);
  }
  return user.client.json<{ data: { task: { id: string; key: string; status: string; rank: string } } }>(
    response,
  ).data.task;
}

/**
 * Invites `email` with `role`, registers that user and accepts the invite — the real
 * FR-04/FR-05 flow, which is what the permission matrix needs to build each role.
 */
export async function addMember(
  ctx: TestContext,
  owner: TestUser,
  workspaceId: string,
  email: string,
  role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER',
): Promise<TestUser> {
  const inviteResponse = await owner.client.post(`${API}/workspaces/${workspaceId}/invites`, {
    email,
    role,
  });
  if (inviteResponse.statusCode !== 201) {
    throw new Error(`addMember invite failed: ${inviteResponse.statusCode} ${inviteResponse.body}`);
  }
  const inviteUrl = owner.client.json<{ data: { inviteUrl: string } }>(inviteResponse).data.inviteUrl;
  const token = inviteUrl.split('/invites/')[1] ?? '';

  const member = await signUpUser(ctx, email);
  const acceptResponse = await member.client.post(`${API}/invites/${token}/accept`);
  if (acceptResponse.statusCode !== 200) {
    throw new Error(`addMember accept failed: ${acceptResponse.statusCode} ${acceptResponse.body}`);
  }
  return member;
}

export { truncateAll };
