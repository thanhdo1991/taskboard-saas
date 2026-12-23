import { createTaskSchema, moveTaskSchema, updateTaskSchema } from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { parseWith, routeParam } from '../lib/validate';
import {
  requireAuth,
  requireProject,
  requireTask,
  withProject,
  withTask,
} from '../middleware/guards';
import * as taskService from '../services/taskService';

export default async function tasksRoutes(app: FastifyInstance): Promise<void> {
  /** FR-09: create a task; the key is allocated inside the transaction. */
  app.post('/projects/:projectId/tasks', { preHandler: [withProject('MEMBER')] }, async (req, reply) => {
    const project = requireProject(req);
    const auth = requireAuth(req);
    const input = parseWith(createTaskSchema, req.body);
    const task = await taskService.create(app.prisma, { project, actorId: auth.userId, input });
    return reply.status(201).send({ data: { task } });
  });

  app.get('/tasks/:taskId', { preHandler: [withTask('VIEWER')] }, async (req) => {
    const task = requireTask(req);
    return { data: { task: await taskService.getById(app.prisma, task.id) } };
  });

  /** FR-10: inline edit of any field. */
  app.patch('/tasks/:taskId', { preHandler: [withTask('MEMBER')] }, async (req) => {
    const task = requireTask(req);
    const project = requireProject(req);
    const auth = requireAuth(req);
    const input = parseWith(updateTaskSchema, req.body);
    return {
      data: { task: await taskService.update(app.prisma, { task, project, actorId: auth.userId, input }) },
    };
  });

  /** FR-13 / FR-14: reorder or restatus. The body carries neighbours, never a rank. */
  app.post('/tasks/:taskId/move', { preHandler: [withTask('MEMBER')] }, async (req) => {
    const task = requireTask(req);
    const project = requireProject(req);
    const auth = requireAuth(req);
    const input = parseWith(moveTaskSchema, req.body);
    return {
      data: { task: await taskService.move(app.prisma, { task, project, actorId: auth.userId, input }) },
    };
  });

  /** FR-19: soft delete. */
  app.delete('/tasks/:taskId', { preHandler: [withTask('MEMBER')] }, async (req, reply) => {
    const task = requireTask(req);
    const project = requireProject(req);
    const auth = requireAuth(req);
    await taskService.softDelete(app.prisma, { task, project, actorId: auth.userId });
    return reply.status(204).send();
  });

  /** Undo inside the retention window — Admin+, and it must see the soft-deleted row. */
  app.post('/tasks/:taskId/restore', { preHandler: [withTask('ADMIN', { includeDeleted: true })] }, async (req) => {
    const auth = requireAuth(req);
    const taskId = routeParam(req, 'taskId');
    return { data: { task: await taskService.restore(app.prisma, { taskId, actorId: auth.userId }) } };
  });
}
