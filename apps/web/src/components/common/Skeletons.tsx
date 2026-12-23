import { Skeleton } from '@mui/material';

/**
 * Loading placeholders sized like the real content so the board does not shift when data
 * arrives (T-27 "no layout shift on load").
 */

export function CardSkeleton(): JSX.Element {
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-surface-border bg-surface-paper p-3"
      style={{ minHeight: 92 }}
    >
      <Skeleton variant="text" width="35%" height={14} />
      <Skeleton variant="text" width="92%" height={18} />
      <div className="flex gap-1">
        <Skeleton variant="rounded" width={54} height={20} />
        <Skeleton variant="rounded" width={38} height={20} />
      </div>
    </div>
  );
}

export function ColumnSkeleton(): JSX.Element {
  return (
    <div
      className="flex w-column min-w-column flex-col gap-2 rounded-xl bg-surface-column p-3"
      style={{ minHeight: 460 }}
      aria-hidden="true"
    >
      <Skeleton variant="text" width="55%" height={24} />
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
    </div>
  );
}

export function BoardSkeleton({ columns = 4 }: { columns?: number }): JSX.Element {
  return (
    <div className="flex gap-3 p-1" aria-hidden="true" data-testid="board-skeleton">
      {Array.from({ length: columns }).map((_, index) => (
        <ColumnSkeleton key={index} />
      ))}
    </div>
  );
}

export function DrawerSkeleton(): JSX.Element {
  return (
    <div className="flex flex-col gap-4 p-5" aria-hidden="true" data-testid="drawer-skeleton">
      <Skeleton variant="text" width="30%" height={16} />
      <Skeleton variant="text" width="85%" height={32} />
      <Skeleton variant="rounded" width="100%" height={96} />
      <div className="grid grid-cols-2 gap-3">
        <Skeleton variant="rounded" width="100%" height={40} />
        <Skeleton variant="rounded" width="100%" height={40} />
        <Skeleton variant="rounded" width="100%" height={40} />
        <Skeleton variant="rounded" width="100%" height={40} />
      </div>
      <Skeleton variant="rounded" width="100%" height={120} />
    </div>
  );
}

export function ProjectGridSkeleton({ count = 6 }: { count?: number }): JSX.Element {
  return (
    <div
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      aria-hidden="true"
      data-testid="project-grid-skeleton"
    >
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="rounded-xl border border-surface-border bg-surface-paper p-4">
          <Skeleton variant="text" width="60%" height={22} />
          <Skeleton variant="text" width="85%" height={16} />
          <Skeleton variant="rounded" width="50%" height={20} />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 4 }: { rows?: number }): JSX.Element {
  return (
    <div className="flex flex-col gap-2" aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <Skeleton key={index} variant="rounded" width="100%" height={52} />
      ))}
    </div>
  );
}
