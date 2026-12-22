import { KiboSkeleton } from '@/components/ui/kibo-primitives';

export default function PlayerLoading() {
  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-8 sm:px-6">
      <KiboSkeleton className="h-24 w-full" />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <KiboSkeleton className="h-80 lg:col-span-8" />
        <KiboSkeleton className="h-80 lg:col-span-4" />
      </div>
      <KiboSkeleton className="h-28 w-full" />
      <KiboSkeleton className="h-72 w-full" />
      <KiboSkeleton className="h-96 w-full" />
    </div>
  );
}
