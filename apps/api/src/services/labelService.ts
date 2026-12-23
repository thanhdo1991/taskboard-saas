import type { CreateLabelInput, LabelDto, PaletteColor, UpdateLabelInput } from '@ttb/shared';
import { LABELS_PER_TASK } from '@ttb/shared';
import type { Label, PrismaClient } from '@prisma/client';
import { ConflictError, ValidationError } from '../lib/errors';
import { withTransaction, type Tx } from '../lib/transaction';

export function toLabelDto(label: Label, usageCount = 0): LabelDto {
  return {
    id: label.id,
    name: label.name,
    color: label.color as PaletteColor,
    usageCount,
  };
}

/** Workspace labels with their usage count (FR-15). */
export async function list(prisma: PrismaClient, workspaceId: string): Promise<LabelDto[]> {
  const labels = await prisma.label.findMany({
    where: { workspaceId, deletedAt: null },
    orderBy: { name: 'asc' },
    include: { _count: { select: { tasks: true } } },
  });
  return labels.map((label) => toLabelDto(label, label._count.tasks));
}

async function assertNameFree(
  tx: Tx,
  workspaceId: string,
  name: string,
  exceptLabelId?: string,
): Promise<void> {
  const duplicate = await tx.label.findFirst({
    where: {
      workspaceId,
      deletedAt: null,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptLabelId ? { id: { not: exceptLabelId } } : {}),
    },
    select: { id: true },
  });
  if (duplicate) throw new ConflictError('LABEL_EXISTS');
}

export async function create(
  prisma: PrismaClient,
  workspaceId: string,
  actorId: string,
  input: CreateLabelInput,
): Promise<LabelDto> {
  return withTransaction(prisma, async (tx) => {
    await assertNameFree(tx, workspaceId, input.name);
    const label = await tx.label.create({
      data: {
        workspaceId,
        name: input.name,
        color: input.color,
        createdById: actorId,
        updatedById: actorId,
      },
    });
    return toLabelDto(label, 0);
  });
}

export async function update(
  prisma: PrismaClient,
  label: Label,
  actorId: string,
  input: UpdateLabelInput,
): Promise<LabelDto> {
  return withTransaction(prisma, async (tx) => {
    if (input.name !== undefined && input.name !== label.name) {
      await assertNameFree(tx, label.workspaceId, input.name, label.id);
    }
    const next = await tx.label.update({
      where: { id: label.id },
      data: {
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.color === undefined ? {} : { color: input.color }),
        updatedById: actorId,
      },
      include: { _count: { select: { tasks: true } } },
    });
    return toLabelDto(next, next._count.tasks);
  });
}

/** Soft-deletes the label and hard-detaches it from every task in the same transaction. */
export async function softDelete(prisma: PrismaClient, label: Label): Promise<void> {
  await withTransaction(prisma, async (tx) => {
    await tx.label.update({ where: { id: label.id }, data: { deletedAt: new Date() } });
    await tx.taskLabel.deleteMany({ where: { labelId: label.id } });
  });
}

export interface ReplaceLabelsParams {
  taskId: string;
  workspaceId: string;
  labelIds: string[];
  actorId: string;
}

/**
 * Applies the ≤ 5 labels per task rule (FR-15) and syncs `task_labels`.
 * Called by `taskService` inside the task mutation transaction, so the count check and the
 * write cannot interleave with another writer.
 */
export async function replaceTaskLabels(tx: Tx, params: ReplaceLabelsParams): Promise<void> {
  const { taskId, workspaceId, actorId } = params;
  const labelIds = Array.from(new Set(params.labelIds));

  if (labelIds.length > LABELS_PER_TASK) {
    throw new ConflictError('LABEL_LIMIT_REACHED');
  }

  if (labelIds.length > 0) {
    const labels = await tx.label.findMany({
      where: { id: { in: labelIds }, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (labels.length !== labelIds.length) {
      throw new ValidationError({
        issues: [{ path: 'labelIds', message: 'One or more labels do not exist in this workspace' }],
      });
    }
  }

  if (labelIds.length > 0) {
    await tx.taskLabel.deleteMany({ where: { taskId, labelId: { notIn: labelIds } } });
  } else {
    await tx.taskLabel.deleteMany({ where: { taskId } });
  }

  for (const labelId of labelIds) {
    await tx.taskLabel.upsert({
      where: { taskId_labelId: { taskId, labelId } },
      create: { taskId, labelId, createdById: actorId },
      update: {},
    });
  }
}

export const labelService = {
  list,
  create,
  update,
  softDelete,
  replaceTaskLabels,
  toLabelDto,
};
