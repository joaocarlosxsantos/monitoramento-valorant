import { KiboSkeleton } from '@/components/ui/kibo-primitives';

export default function RootLoading() {
  return (
    <div className="mx-auto max-w-[1640px] px-4 py-8 sm:px-6 sm:py-12 2xl:px-8">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        <div className="space-y-6 lg:col-span-7">
          <KiboSkeleton className="h-6 w-52" />
          <KiboSkeleton className="h-24 w-full max-w-2xl" />
          <KiboSkeleton className="h-44 w-full" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 pt-2">
            <KiboSkeleton className="h-32 w-full" />
            <KiboSkeleton className="h-32 w-full" />
            <KiboSkeleton className="h-32 w-full" />
          </div>
        </div>
        <div className="space-y-4 lg:col-span-5">
          <KiboSkeleton className="h-64 w-full" />
          <KiboSkeleton className="h-28 w-full" />
        </div>
      </div>
    </div>
  );
}
