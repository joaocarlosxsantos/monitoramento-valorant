'use client';

import Image from 'next/image';
import { type ReactNode, useState } from 'react';
import { getRankIconUrl, getTierMeta, type RankIconVariant } from '@/domain/ranks';
import { cn } from '@/lib/format';

export interface RankIconProps {
  tierId: number | null | undefined;
  tierName?: string | null;
  size?: number;
  variant?: RankIconVariant;
  className?: string;
  fallback?: ReactNode;
}

export function RankIcon({
  tierId,
  tierName,
  size = 24,
  variant,
  className,
  fallback = null,
}: RankIconProps) {
  const resolvedVariant: RankIconVariant = variant ?? (size >= 40 ? 'large' : 'small');
  const url = getRankIconUrl(tierId, resolvedVariant);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (!url || failedUrl === url) {
    return fallback ? <>{fallback}</> : null;
  }

  const alt = tierName?.trim() || getTierMeta(tierId).name;

  return (
    <Image
      src={url}
      alt={alt}
      width={size}
      height={size}
      unoptimized
      draggable={false}
      onError={() => setFailedUrl(url)}
      className={cn('shrink-0 object-contain select-none', className)}
    />
  );
}
