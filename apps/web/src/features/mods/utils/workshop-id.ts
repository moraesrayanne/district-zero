import { WorkshopId } from '@dz/shared';

const STEAM_HOSTS = new Set(['steamcommunity.com', 'www.steamcommunity.com']);
const ITEM_PATHS = new Set(['/sharedfiles/filedetails', '/sharedfiles/filedetails/']);

// What the person typed in "Instalar pelo Workshop ID": the number alone, or the address of the
// page of the item on the Steam (`...filedetails/?id=<number>`). Anything else is null, and the
// API is not called.
export function parseWorkshopIdInput(text: string): string | null {
  const value = text.trim();
  if (WorkshopId.safeParse(value).success) return value;

  const url = URL.parse(value);
  if (url?.protocol !== 'https:' && url?.protocol !== 'http:') return null;
  if (!STEAM_HOSTS.has(url.hostname) || !ITEM_PATHS.has(url.pathname)) return null;

  const id = url.searchParams.get('id');
  return id !== null && WorkshopId.safeParse(id).success ? id : null;
}
