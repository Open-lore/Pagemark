import {SortOption} from './sort.model';
import {IconType} from '../../../shared/icons/icon-selection';

export type ShelfSystemKey = 'kobo';

const KOBO_SHELF_NAME = 'Kobo';
const KOBO_SHELF_ICON = 'pi pi-tablet';

export function isKoboShelf(shelf: {name: string; icon?: string | null; systemKey?: ShelfSystemKey | null}): boolean {
  return shelf.systemKey === 'kobo' || (shelf.name === KOBO_SHELF_NAME && shelf.icon === KOBO_SHELF_ICON);
}

export interface Shelf {
  id?: number;
  name: string;
  icon?: string | null;
  iconType?: IconType | null;
  sort?: SortOption;
  publicShelf?: boolean;
  userId?: number;
  bookCount?: number;
  systemKey?: ShelfSystemKey | null;
}
