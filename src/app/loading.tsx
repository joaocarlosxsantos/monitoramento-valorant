import { KiboSkeleton } from '@/components/ui/kibo-primitives';

export default function RootLoading() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <div className="space-y-6">
        <KiboSkeleton className="h-12 w-72" />
        <KiboSkeleton className="h-44 w-full" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <KiboSkeleton className="h-32 w-full" />
          <KiboSkeleton className="h-32 w-full" />
          <KiboSkeleton className="h-32 w-full" />
        </div>
      </div>
    </div>
  );
}
