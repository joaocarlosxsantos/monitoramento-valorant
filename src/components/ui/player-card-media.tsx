'use client';

import Image from 'next/image';
import { useState } from 'react';
import { getPlayerInitials, resolvePlayerCardUrl } from '@/domain/player-card';
import { cn } from '@/lib/format';

export interface PlayerCardAvatarProps {
  cardSmallUrl: string | null | undefined;
  gameName: string;
  size?: number;
  className?: string;
}

export function PlayerCardAvatar({
  cardSmallUrl,
  gameName,
  size = 48,
  className,
}: PlayerCardAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = resolvePlayerCardUrl(cardSmallUrl, failedUrl);

  if (!url) {
    return (
      <div
        className={cn(
          'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#FF4655]/30 bg-gradient-to-br from-[#FF4655]/25 to-[#181F2C] font-mono text-lg font-extrabold text-white',
          className,
        )}
      >
        {getPlayerInitials(gameName)}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/20 bg-[#181F2C] shadow-md shadow-black/40',
        className,
      )}
    >
      <Image
        src={url}
        alt={`Card de ${gameName}`}
        width={size}
        height={size}
        unoptimized
        draggable={false}
        onError={() => setFailedUrl(url)}
        className="h-full w-full object-cover select-none"
      />
    </div>
  );
}

export interface PlayerCardBannerProps {
  cardWideUrl: string | null | undefined;
  className?: string;
}

export function PlayerCardBanner({ cardWideUrl, className }: PlayerCardBannerProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = resolvePlayerCardUrl(cardWideUrl, failedUrl);

  if (!url) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      <Image
        src={url}
        alt=""
        fill
        sizes="(max-width: 1152px) 100vw, 1152px"
        unoptimized
        draggable={false}
        onError={() => setFailedUrl(url)}
        className="object-cover object-center opacity-80 select-none"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-[#0E131C]/90 via-[#0E131C]/72 to-[#0E131C]/65 lg:from-[#0E131C]/88 lg:via-[#0E131C]/65 lg:to-[#0E131C]/20" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#0E131C]/55 via-transparent to-[#0E131C]/25" />
    </div>
  );
}
