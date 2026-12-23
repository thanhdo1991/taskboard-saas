import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  API,
  addMember,
  createTaskFor,
  createTestContext,
  createWorkspaceFor,
  signUpUser,
  truncateAll,
  type TestContext,
  type TestUser,
  type WorkspaceBundle,
} from './helpers/app';
import { disconnectTestPrisma, runMigrations } from './helpers/db';

/** FR-16 — requires PostgreSQL. */
describe('comments', () => {
  let ctx: TestContext;
  let owner: TestUser;
  let workspace: WorkspaceBundle;
  let taskId: string;

  beforeAll(async () => {
    await runMigrations();
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await truncateAll();
    owner = await signUpUser(ctx, 'owner@example.com');
    workspace = await createWorkspaceFor(owner, 'Acme');
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Discuss me' });
    taskId = task.id;
  });

  afterAll(async () => {
    await ctx.close();
    await disconnectTestPrisma();
  });

  it('creates a comment and bumps commentCount', async () => {
    const response = await owner.client.post(`${API}/tasks/${taskId}/comments`, {
      body: 'First comment',
    });
    expect(response.statusCode).toBe(201);
    const data = owner.client.json<{
      data: { comment: { id: string; body: string }; commentCount: number };
    }>(response).data;
    expect(data.comment.body).toBe('First comment');
    expect(data.commentCount).toBe(1);

    const task = await ctx.prisma.task.findUnique({ where: { id: taskId } });
    expect(task?.commentCount).toBe(1);
  });

  it('keeps comments in chronological order', async () => {
    for (const body of ['one', 'two', 'three']) {
      await owner.client.post(`${API}/tasks/${taskId}/comments`, { body });
    }
    const response = await owner.client.get(`${API}/tasks/${taskId}/comments`);
    expect(response.statusCode).toBe(200);
    const list = owner.client.json<{ data: Array<{ body: string }> }>(response).data;
    expect(list.map((comment) => comment.body)).toEqual(['one', 'two', 'three']);
  });

  it('writes a comment.created activity row with no body in changes', async () => {
    await owner.client.post(`${API}/tasks/${taskId}/comments`, { body: 'secret text' });
    const activity = await ctx.prisma.activityLog.findFirst({ where: { verb: 'comment.created' } });
    expect(activity).not.toBeNull();
    expect(activity?.changes).toBeNull();
    expect(JSON.stringify(activity)).not.toContain('secret text');
  });

  it('rejects 5 001 characters with 400', async () => {
    const response = await owner.client.post(`${API}/tasks/${taskId}/comments`, {
      body: 'x'.repeat(5001),
    });
    expect(response.statusCode).toBe(400);
    expect(owner.client.json<{ error: { code: string } }>(response).error.code).toBe(
      'VALIDATION_FAILED',
    );
  });

  it('rejects a whitespace-only body with 400', async () => {
    const response = await owner.client.post(`${API}/tasks/${taskId}/comments`, { body: '    ' });
    expect(response.statusCode).toBe(400);
  });

  it('lets a Viewer read but not comment (403)', async () => {
    const viewer = await addMember(ctx, owner, workspace.workspace.id, 'viewer@example.com', 'VIEWER');

    const read = await viewer.client.get(`${API}/tasks/${taskId}/comments`);
    expect(read.statusCode).toBe(200);

    const write = await viewer.client.post(`${API}/tasks/${taskId}/comments`, { body: 'Nope' });
    expect(write.statusCode).toBe(403);
    expect(viewer.client.json<{ error: { code: string } }>(write).error.code).toBe(
      'FORBIDDEN_ROLE',
    );
  });

  it('lets a Member comment', async () => {
    const member = await addMember(ctx, owner, workspace.workspace.id, 'member@example.com', 'MEMBER');
    const response = await member.client.post(`${API}/tasks/${taskId}/comments`, { body: 'LGTM' });
    expect(response.statusCode).toBe(201);
  });

  it('returns 404 for a task in a foreign workspace', async () => {
    const stranger = await signUpUser(ctx, 'stranger@example.com');
    const response = await stranger.client.post(`${API}/tasks/${taskId}/comments`, { body: 'Nope' });
    expect(response.statusCode).toBe(404);
  });

  describe('FR-33 edit & delete', () => {
    interface WireComment {
      id: string;
      body: string;
      author: { id: string };
      createdAt: string;
      editedAt: string | null;
      deletedAt: string | null;
    }

    async function postComment(
      user: TestUser,
      targetTaskId: string,
      body: string,
    ): Promise<WireComment> {
      const response = await user.client.post(`${API}/tasks/${targetTaskId}/comments`, { body });
      expect(response.statusCode).toBe(201);
      return user.client.json<{ data: { comment: WireComment } }>(response).data.comment;
    }

    function urlFor(targetTaskId: string, commentId: string): string {
      return `${API}/tasks/${targetTaskId}/comments/${commentId}`;
    }

    it('lets the author edit with trimmed body, sets editedAt and leaves activity_logs unchanged', async () => {
      const member = await addMember(ctx, owner, workspace.workspace.id, 'member@example.com', 'MEMBER');
      const comment = await postComment(member, taskId, 'original');
      const beforeLogs = await ctx.prisma.activityLog.count();

      const response = await member.client.patch(urlFor(taskId, comment.id), {
        body: '  edited body\nwith line  ',
      });
      expect(response.statusCode).toBe(200);
      const updated = member.client.json<{ data: { comment: WireComment } }>(response).data.comment;
      expect(updated.body).toBe('edited body\nwith line');
      expect(updated.editedAt).not.toBeNull();
      expect(updated.deletedAt).toBeNull();

      expect(await ctx.prisma.activityLog.count()).toBe(beforeLogs);
    });

    it('validates edit body (whitespace → 400, >5000 → 400, 5000 → 200)', async () => {
      const comment = await postComment(owner, taskId, 'body');
      expect(
        (await owner.client.patch(urlFor(taskId, comment.id), { body: '   ' })).statusCode,
      ).toBe(400);
      expect(
        (await owner.client.patch(urlFor(taskId, comment.id), { body: 'x'.repeat(5001) })).statusCode,
      ).toBe(400);
      expect(
        (await owner.client.patch(urlFor(taskId, comment.id), { body: 'x'.repeat(5000) })).statusCode,
      ).toBe(200);
    });

    it('refuses Owner/Admin editing someone else and non-author Member edit/delete (403 FORBIDDEN_ROLE)', async () => {
      const member = await addMember(ctx, owner, workspace.workspace.id, 'member@example.com', 'MEMBER');
      const member2 = await addMember(ctx, owner, workspace.workspace.id, 'm2@example.com', 'MEMBER');
      const admin = await addMember(ctx, owner, workspace.workspace.id, 'admin@example.com', 'ADMIN');

      const memberComment = await postComment(member, taskId, 'by member');
      for (const editor of [owner, admin]) {
        const res = await editor.client.patch(urlFor(taskId, memberComment.id), { body: 'hijack' });
        expect(res.statusCode).toBe(403);
        expect(editor.client.json<{ error: { code: string } }>(res).error.code).toBe(
          'FORBIDDEN_ROLE',
        );
      }

      const otherComment = await postComment(member2, taskId, 'by member2');
      const editOther = await member.client.patch(urlFor(taskId, otherComment.id), { body: 'no' });
      const deleteOther = await member.client.delete(urlFor(taskId, otherComment.id));
      expect(editOther.statusCode).toBe(403);
      expect(deleteOther.statusCode).toBe(403);
      expect(member.client.json<{ error: { code: string } }>(editOther).error.code).toBe(
        'FORBIDDEN_ROLE',
      );
      expect(member.client.json<{ error: { code: string } }>(deleteOther).error.code).toBe(
        'FORBIDDEN_ROLE',
      );
    });

    it('lets Owner and Admin delete another user\'s comment with redaction and count decrement', async () => {
      const member = await addMember(ctx, owner, workspace.workspace.id, 'member@example.com', 'MEMBER');
      const admin = await addMember(ctx, owner, workspace.workspace.id, 'admin@example.com', 'ADMIN');
      const c1 = await postComment(member, taskId, 'secret one');
      const c2 = await postComment(member, taskId, 'secret two');
      await postComment(owner, taskId, 'keep me');
      const beforeLogs = await ctx.prisma.activityLog.count();

      const res1 = await owner.client.delete(urlFor(taskId, c1.id));
      expect(res1.statusCode).toBe(200);
      expect(res1.body).not.toContain('secret one');
      const data1 = owner.client.json<{
        data: { comment: WireComment; commentCount: number };
      }>(res1).data;
      expect(data1.comment.body).toBe('');
      expect(data1.comment.deletedAt).not.toBeNull();
      expect(data1.commentCount).toBe(2);

      const res2 = await admin.client.delete(urlFor(taskId, c2.id));
      expect(res2.statusCode).toBe(200);
      expect(res2.body).not.toContain('secret two');
      const data2 = admin.client.json<{
        data: { comment: WireComment; commentCount: number };
      }>(res2).data;
      expect(data2.comment.body).toBe('');
      expect(data2.commentCount).toBe(1);

      expect(await ctx.prisma.activityLog.count()).toBe(beforeLogs);
    });

    it('blocks a Viewer from editing or deleting their own prior comment (403 FORBIDDEN_ROLE)', async () => {
      const demoted = await addMember(
        ctx,
        owner,
        workspace.workspace.id,
        'demoted@example.com',
        'MEMBER',
      );
      const own = await postComment(demoted, taskId, 'before demotion');
      await ctx.prisma.membership.update({
        where: { workspaceId_userId: { workspaceId: workspace.workspace.id, userId: demoted.userId } },
        data: { role: 'VIEWER' },
      });

      const patch = await demoted.client.patch(urlFor(taskId, own.id), { body: 'after' });
      const del = await demoted.client.delete(urlFor(taskId, own.id));
      expect(patch.statusCode).toBe(403);
      expect(del.statusCode).toBe(403);
      expect(demoted.client.json<{ error: { code: string } }>(patch).error.code).toBe(
        'FORBIDDEN_ROLE',
      );
    });

    it('returns 404 NOT_FOUND on double delete, edit-after-delete and deleted row in GET list is redacted', async () => {
      const comment = await postComment(owner, taskId, 'ephemeral secret text');
      expect((await owner.client.delete(urlFor(taskId, comment.id))).statusCode).toBe(200);

      const secondDelete = await owner.client.delete(urlFor(taskId, comment.id));
      const editAfter = await owner.client.patch(urlFor(taskId, comment.id), { body: 'again' });
      expect(secondDelete.statusCode).toBe(404);
      expect(editAfter.statusCode).toBe(404);
      expect(owner.client.json<{ error: { code: string } }>(secondDelete).error.code).toBe('NOT_FOUND');

      const list = await owner.client.get(`${API}/tasks/${taskId}/comments`);
      expect(list.statusCode).toBe(200);
      expect(list.body).not.toContain('ephemeral secret text');
      const rows = owner.client.json<{ data: WireComment[] }>(list).data;
      expect(rows).toHaveLength(1);
      expect(rows[0]!.body).toBe('');
      expect(rows[0]!.deletedAt).not.toBeNull();
    });

    it('returns 404 when a valid commentId is used under a wrong taskId or across workspaces', async () => {
      const comment = await postComment(owner, taskId, 'scoped');
      const otherTask = await createTaskFor(owner, workspace.project.id, { title: 'Other task' });

      expect(
        (await owner.client.patch(urlFor(otherTask.id, comment.id), { body: 'wrong' })).statusCode,
      ).toBe(404);
      expect((await owner.client.delete(urlFor(otherTask.id, comment.id))).statusCode).toBe(404);

      const wsBUser = await signUpUser(ctx, 'wsb-owner@example.com');
      const wsB = await createWorkspaceFor(wsBUser, 'Workspace B');
      const taskB = await createTaskFor(wsBUser, wsB.project.id, { title: 'B task' });
      const commentB = await postComment(wsBUser, taskB.id, 'workspace b secret');

      // Member of both workspaces still gets 404 when comment and task do not belong together.
      const dual = await addMember(ctx, owner, workspace.workspace.id, 'dual@example.com', 'MEMBER');
      await ctx.prisma.membership.create({
        data: { workspaceId: wsB.workspace.id, userId: dual.userId, role: 'MEMBER' },
      });
      expect(
        (await dual.client.patch(urlFor(taskB.id, comment.id), { body: 'cross' })).statusCode,
      ).toBe(404);
      expect((await dual.client.delete(urlFor(taskB.id, comment.id))).statusCode).toBe(404);
      expect(
        (await dual.client.patch(urlFor(taskId, commentB.id), { body: 'cross' })).statusCode,
      ).toBe(404);

      // Stranger outside both workspaces gets 404 on both routes.
      const stranger = await signUpUser(ctx, 'foreign@example.com');
      expect(
        (await stranger.client.patch(urlFor(taskB.id, commentB.id), { body: 'x' })).statusCode,
      ).toBe(404);
      expect((await stranger.client.delete(urlFor(taskB.id, commentB.id))).statusCode).toBe(404);
    });

    it('keeps 52 comments (with middle deletions) in original slots with stable cursors and no secret leak', async () => {
      const secrets: string[] = [];
      for (let i = 0; i < 52; i += 1) {
        const body = `comment-${i}-${'s'.repeat(8)}${i}`;
        await postComment(owner, taskId, body);
      }
      const ordered = await ctx.prisma.comment.findMany({
        where: { taskId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      expect(ordered).toHaveLength(52);

      const deletedIndices = [5, 20, 21, 38, 51];
      const expectedIds = ordered.map((row) => row.id);
      const expectedBodies = new Map(ordered.map((row) => [row.id, row.body]));

      for (const index of deletedIndices) {
        const row = ordered[index]!;
        secrets.push(row.body);
        const del = await owner.client.delete(urlFor(taskId, row.id));
        expect(del.statusCode).toBe(200);
      }

      const seenIds: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 20; page += 1) {
        const query = `?limit=7${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
        const res = await owner.client.get(`${API}/tasks/${taskId}/comments${query}`);
        expect(res.statusCode).toBe(200);
        for (const secret of secrets) expect(res.body).not.toContain(secret);

        const body = owner.client.json<{
          data: WireComment[];
          page: { nextCursor: string | null; limit: number };
        }>(res);
        expect(body.page.limit).toBe(7);
        for (const item of body.data) {
          seenIds.push(item.id);
          if (deletedIndices.includes(ordered.findIndex((row) => row.id === item.id))) {
            expect(item.body).toBe('');
            expect(item.deletedAt).not.toBeNull();
          } else {
            expect(item.body).toBe(expectedBodies.get(item.id));
            expect(item.deletedAt).toBeNull();
          }
        }
        cursor = body.page.nextCursor;
        if (!cursor) break;
      }
      expect(seenIds).toEqual(expectedIds);

      const nonDeleted = await ctx.prisma.comment.count({ where: { taskId, deletedAt: null } });
      expect(nonDeleted).toBe(52 - deletedIndices.length);
      const taskRow = await ctx.prisma.task.findUniqueOrThrow({ where: { id: taskId } });
      expect(taskRow.commentCount).toBe(nonDeleted);
    });

    it('handles 5 concurrent DELETEs with exactly one 200, four 404s and one count decrement', async () => {
      await postComment(owner, taskId, 'first');
      const target = await postComment(owner, taskId, 'race target');
      await postComment(owner, taskId, 'third');

      const clients = Array.from({ length: 5 }, () => {
        const client = ctx.client();
        client.cookies.set('ttb_session', owner.client.sessionCookie!);
        client.cookies.set('ttb_csrf', owner.client.csrf);
        return client;
      });

      const results = await Promise.all(
        clients.map((client) => client.delete(urlFor(taskId, target.id))),
      );
      const statuses = results.map((res) => res.statusCode).sort();
      expect(statuses).toEqual([200, 404, 404, 404, 404]);

      const taskRow = await ctx.prisma.task.findUniqueOrThrow({ where: { id: taskId } });
      const nonDeleted = await ctx.prisma.comment.count({ where: { taskId, deletedAt: null } });
      expect(taskRow.commentCount).toBe(2);
      expect(taskRow.commentCount).toBe(nonDeleted);
      expect(nonDeleted).toBe(2);

      const okResult = results.find((res) => res.statusCode === 200)!;
      const body = clients[0]!.json<{
        data: { comment: WireComment; commentCount: number };
      }>(okResult).data;
      expect(body.commentCount).toBe(2);
      expect(body.comment.body).toBe('');
    });

    it('matches POST comment parity on an archived project for edit and delete', async () => {
      const comment = await postComment(owner, taskId, 'pre-archive');
      const archive = await owner.client.post(`${API}/projects/${workspace.project.id}/archive`);
      expect(archive.statusCode).toBe(200);

      const postAfter = await owner.client.post(`${API}/tasks/${taskId}/comments`, {
        body: 'post on archived project',
      });
      const postAllowed = postAfter.statusCode < 300;

      const editRes = await owner.client.patch(urlFor(taskId, comment.id), {
        body: 'edit on archived project',
      });
      const deleteRes = await owner.client.delete(urlFor(taskId, comment.id));

      expect(editRes.statusCode < 300).toBe(postAllowed);
      expect(deleteRes.statusCode < 300).toBe(postAllowed);
      expect(postAllowed).toBe(true);
    });
  });
});
