import { WorkshopId } from '@dz/shared';

// The page of the item on the Steam Workshop. Built only from a valid Workshop ID (digits), so
// nothing the server sent can turn the link into another address.
export function steamItemUrl(workshopId: string): string | null {
  const parsed = WorkshopId.safeParse(workshopId);
  if (!parsed.success) return null;
  return `https://steamcommunity.com/sharedfiles/filedetails/?id=${parsed.data}`;
}

// Two letters for the tile that stands in for a missing image.
export function abbreviation(title: string): string {
  const words = title.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const [first, second] = words;
  if (first && second) return `${first.charAt(0)}${second.charAt(0)}`.toUpperCase();
  return (first ?? '?').slice(0, 2).toUpperCase();
}
