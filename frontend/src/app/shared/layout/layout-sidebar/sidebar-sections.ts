import { Library } from '../../../features/book/model/library.model';
import { Shelf } from '../../../features/book/model/shelf.model';
import { MagicShelf } from '../../../features/magic-shelf/service/magic-shelf.service';
import { LibraryHealthService } from '../../../features/book/service/library-health.service';

import {
  libraryBrowseScope,
  magicShelfBrowseScope,
  shelfBrowseScope,
  UNSHELVED_BROWSE_SCOPE,
} from '../../../features/book/browse/book-browse-scope';
import { NavItem, SidebarLeaf, SidebarSection } from '../navigation/nav-item.model';
import { buildBrowseNavItems, findPageNavItem, ShellNavPermissions } from '../navigation/nav-catalog';
import { SortPref } from '../sidebar-sort-preferences';

export interface MainCounts {
  series: number;
  authors: number;
  bookdropPending: number;
}

export interface LibrarySectionDeps {
  health: Pick<LibraryHealthService, 'isUnhealthy'>;
  create: NavItem | null;
}

type TranslateFn = (key: string) => string;

/**
 * The sidebar only renders persisted entities. Models keep `id` optional
 * because they double as create-form payloads, so narrow at this boundary
 * and drop anything mid-create.
 */
type WithId<T extends { id?: number | null }> = T & { id: number };

function withIds<T extends { id?: number | null }>(items: T[]): WithId<T>[] {
  return items.filter((item): item is WithId<T> => item.id != null);
}

function sortEntities<T extends { id: number; name: string }>(items: T[], pref: SortPref): T[] {
  const sorted = [...items].sort((a, b) =>
    pref.field === 'id' ? a.id - b.id : a.name.localeCompare(b.name)
  );
  return pref.order === 'desc' ? sorted.reverse() : sorted;
}

export function buildMainSection(
  translate: TranslateFn,
  permissions: ShellNavPermissions,
  counts: MainCounts,
): SidebarSection {
  const bookdrop = findPageNavItem('bookdrop', translate, permissions);
  const metadataManager = findPageNavItem('metadataManager', translate, permissions);

  return {
    id: 'main',
    items: [
      ...buildBrowseNavItems(translate, permissions).map((item) => ({
        ...item,
        bookScope: item.id === 'allBooks' ? null : undefined,
        bookCount: browseItemBookCount(item.id, counts),
      })),
      ...(bookdrop
        ? [{ ...bookdrop, bookCount: counts.bookdropPending }]
        : []),
      ...(metadataManager ? [metadataManager] : []),
    ],
  };
}

function browseItemBookCount(itemId: string, counts: MainCounts): number | undefined {
  switch (itemId) {
    case 'series': return counts.series;
    case 'authors': return counts.authors;
    default: return undefined;
  }
}

export function buildLibrarySection(
  libraries: Library[],
  sort: SortPref,
  translate: TranslateFn,
  deps: LibrarySectionDeps,
): SidebarSection[] {
  const sorted = sortEntities(withIds(libraries), sort);
  if (sorted.length === 0 && !deps.create) return [];

  return [{
    id: 'library',
    label: translate('layout.menu.libraries'),
    create: deps.create ?? undefined,
    items: sorted.map((library) => ({
      id: `library:${library.id}`,
      label: library.name,
      menuTarget: {type: 'library', entity: library},
      icon: library.icon || undefined,
      iconType: library.iconType ?? undefined,
      routerLink: [`/library/${library.id}/books`],
      bookScope: libraryBrowseScope(library.id),
      unhealthy: deps.health.isUnhealthy(library.id),
    })),
  }];
}

export function buildShelfSection(
  shelves: Shelf[],
  sort: SortPref,
  translate: TranslateFn,
  create: NavItem | null,
): SidebarSection[] {
  const sorted = sortEntities(withIds(shelves), sort);
  const pinned = sorted.find((shelf) => shelf.systemKey === 'kobo');

  return [{
    id: 'shelf',
    label: translate('layout.menu.shelves'),
    create: create ?? undefined,
    items: [
      {
        id: 'shelfUnshelved',
        label: translate('layout.menu.unshelved'),
        icon: 'book-dashed',
        routerLink: ['/unshelved-books'],
        bookScope: UNSHELVED_BROWSE_SCOPE,
      },
      ...(pinned ? [toShelfNavItem(pinned)] : []),
      ...sorted.filter((shelf) => shelf !== pinned).map(toShelfNavItem),
    ],
  }];
}

function toShelfNavItem(shelf: WithId<Shelf>): SidebarLeaf {
  return {
    id: `shelf:${shelf.id}`,
    label: shelf.name,
    menuTarget: {type: 'shelf', entity: shelf},
    icon: shelf.icon || undefined,
    iconType: shelf.iconType ?? undefined,
    routerLink: [`/shelf/${shelf.id}/books`],
    bookScope: shelfBrowseScope(shelf.id),
  };
}

export function buildMagicShelfSection(
  shelves: MagicShelf[],
  sort: SortPref,
  translate: TranslateFn,
  create: NavItem | null,
): SidebarSection[] {
  return [{
    id: 'magicShelf',
    label: translate('layout.menu.magicShelves'),
    create: create ?? undefined,
    items: sortEntities(withIds(shelves), sort).map((shelf) => ({
      id: `magicShelf:${shelf.id}`,
      label: shelf.name,
      menuTarget: {type: 'magicShelf', entity: shelf},
      icon: shelf.icon || undefined,
      iconType: shelf.iconType ?? undefined,
      routerLink: [`/magic-shelf/${shelf.id}/books`],
      bookScope: magicShelfBrowseScope(shelf.id),
    })),
  }];
}
