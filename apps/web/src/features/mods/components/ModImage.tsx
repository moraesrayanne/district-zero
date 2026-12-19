import { useState } from 'react';

import { cn } from '@/shared/utils/cn';

import { abbreviation } from '../utils/steam';

interface ModImageProps {
  title: string;
  previewUrl: string | null;
  // The title is written right beside it: the image adds nothing for a screen reader.
  decorative?: boolean;
  className?: string;
}

// The 16:9 image of a Workshop item. Without one, or when it fails to load, the striped tile with
// two letters keeps the same space.
export function ModImage({ title, previewUrl, decorative = false, className }: ModImageProps) {
  const [failed, setFailed] = useState(false);
  const frame = cn('aspect-video w-full', className);
  if (!previewUrl || failed) {
    return (
      <div
        aria-hidden
        className={`${frame} grid place-items-center bg-[repeating-linear-gradient(-45deg,var(--dz-hover)_0_8px,var(--dz-hatch-card)_8px_16px)] font-mono text-xl font-semibold text-text-subtle`}
      >
        {abbreviation(title)}
      </div>
    );
  }

  return (
    <img
      src={previewUrl}
      alt={decorative ? '' : title}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        setFailed(true);
      }}
      className={`${frame} bg-surface-3 object-cover`}
    />
  );
}
