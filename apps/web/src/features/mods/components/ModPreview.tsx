import { useState } from 'react';

import { ModTile } from '@/shared/ui/ModTile';

import { abbreviation } from '../utils/steam';

const IMAGE_SIZES = {
  row: 'size-10 rounded-[7px]',
  dialog: 'h-[54px] w-24 rounded-[8px]',
} as const;

interface ModPreviewProps {
  title: string;
  previewUrl: string | null;
  size?: keyof typeof IMAGE_SIZES;
}

// The preview of the item. Without one, or when it fails to load, the striped tile takes its
// place at the same size, so the row does not jump.
export function ModPreview({ title, previewUrl, size = 'row' }: ModPreviewProps) {
  const [failed, setFailed] = useState(false);
  if (!previewUrl || failed) return <ModTile abbr={abbreviation(title)} size={size} />;

  return (
    <img
      src={previewUrl}
      alt={title}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        setFailed(true);
      }}
      className={`${IMAGE_SIZES[size]} flex-none bg-surface-3 object-cover`}
    />
  );
}
