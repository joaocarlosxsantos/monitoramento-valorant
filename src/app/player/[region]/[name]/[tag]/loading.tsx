import { KiboSkeleton } from '@/components/ui/kibo-primitives';

export default function PlayerLoading() {
  return (
    <div className="mx-auto max-w-[1640px] space-y-5 px-4 py-6 sm:px-6 sm:py-8 2xl:px-8">
      <KiboSkeleton className="h-24 w-full" />
      <KiboSkeleton className="hidden h-12 w-full lg:max-[1439px]:block" />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_340px] min-[1440px]:grid-cols-[208px_minmax(0,1fr)_340px] 2xl:grid-cols-[228px_minmax(0,1fr)_380px] 2xl:gap-6">
        <KiboSkeleton className="hidden h-96 min-[1440px]:col-start-1 min-[1440px]:row-start-1 min-[1440px]:row-span-2 min-[1440px]:block" />
        <KiboSkeleton className="h-80 xl:col-start-1 xl:row-start-1 min-[1440px]:col-start-2" />
        <KiboSkeleton className="h-80 xl:col-start-2 xl:row-start-1 min-[1440px]:col-start-3" />
        <div className="space-y-5 xl:col-start-1 xl:row-start-2 min-[1440px]:col-start-2">
          <KiboSkeleton className="h-28 w-full" />
          <KiboSkeleton className="h-32 w-full" />
          <KiboSkeleton className="h-72 w-full" />
          <KiboSkeleton className="h-96 w-full" />
        </div>
        <div className="space-y-5 xl:col-start-2 xl:row-start-2 min-[1440px]:col-start-3">
          <KiboSkeleton className="h-56 w-full" />
          <KiboSkeleton className="h-72 w-full" />
          <KiboSkeleton className="h-64 w-full" />
        </div>
      </div>
    </div>
  );
}
