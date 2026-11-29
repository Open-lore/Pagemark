import { describe, expect, it } from 'vitest';

import { SidebarSection } from '../navigation/nav-item.model';
import {
  arrangeSidebarSections,
  orderShelvesBySidebarLayout,
  type SidebarGroupSort,
  setSidebarGroupSort,
  toggleSidebarItemHidden,
} from './sidebar-layout';

describe('sidebar-layout', () => {
  const sections: SidebarSection[] = [
    {
      id: 'library',
      label: 'Libraries',
      items: [
        { id: 'library:1', label: 'Alpha' },
        { id: 'library:2', label: 'Bravo' },
        { id: 'library:3', label: 'Charlie' },
      ],
    },
    {
      id: 'main',
      items: [{ id: 'bookdrop', label: 'Bookdrop' }],
    },
  ];

  it('applies the saved order only under manual sort, and flags hidden items', () => {
    const saved = { order: ['library:2', 'library:999', 'library:1'], hidden: ['library:1'] };

    const manual = arrangeSidebarSections(
      sections,
      { library:{ ...saved, sort: 'manual' } },
      true,
    );
    expect(manual[0].sort).toBe('manual');
    expect(manual[0].items.map((item) => [item.id, item.hidden])).toEqual([
      ['library:2', false],
      ['library:1', true],
      ['library:3', false],
    ]);

    const sorted = arrangeSidebarSections(
      sections,
      { library:{ ...saved, sort: 'nameAsc' } },
      true,
    );
    expect(sorted[0].sort).toBe('nameAsc');
    expect(sorted[0].items.map((item) => item.id)).toEqual(['library:1', 'library:2', 'library:3']);
  });

  it('sorts by name or creation order with pinned items first, defaulting to creation order', () => {
    const shelves: SidebarSection[] = [{
      id: 'shelf',
      label: 'Shelves',
      items: [
        { id: 'shelfUnshelved', label: 'Unshelved', pinned: true },
        { id: 'shelf:1', label: 'Shelf 10' },
        { id: 'shelf:2', label: 'Kobo', pinned: true },
        { id: 'shelf:3', label: 'Shelf 9' },
      ],
    }];
    const ids = (sort?: SidebarGroupSort | null) =>
      arrangeSidebarSections(shelves, { shelf: { sort, order: [], hidden: [] } }, false)[0].items.map((item) => item.id);

    expect(ids('nameAsc')).toEqual(['shelfUnshelved', 'shelf:2', 'shelf:3', 'shelf:1']);
    expect(ids('nameDesc')).toEqual(['shelfUnshelved', 'shelf:2', 'shelf:1', 'shelf:3']);
    expect(ids('creationDesc')).toEqual(['shelfUnshelved', 'shelf:2', 'shelf:3', 'shelf:1']);
    expect(ids(null)).toEqual(['shelfUnshelved', 'shelf:2', 'shelf:1', 'shelf:3']);
    expect(arrangeSidebarSections(shelves, {}, false)[0].sort).toBe('creationAsc');
  });

  it('switches to manual on reorder, and manual starts from the order currently shown', () => {
    const dragged = setSidebarGroupSort({}, 'library', 'manual', ['library:2', 'library:1']);
    const sorted = setSidebarGroupSort(dragged, 'library', 'creationDesc', ['library:2', 'library:1']);
    const unlocked = setSidebarGroupSort(sorted, 'library', 'manual', ['library:1', 'library:2']);

    expect(dragged['library']).toEqual({ sort: 'manual', order: ['library:2', 'library:1'], hidden: [] });
    expect(sorted['library']).toEqual({ sort: 'creationDesc', order: [], hidden: [] });
    expect(unlocked['library']).toEqual({ sort: 'manual', order: ['library:1', 'library:2'], hidden: [] });
  });

  it('toggles item visibility', () => {
    const hiddenItem = toggleSidebarItemHidden({}, 'library', 'library:1');

    expect(hiddenItem).toEqual({ library:{ order: [], hidden: ['library:1'] } });
    expect(toggleSidebarItemHidden(hiddenItem, 'library', 'library:1')).toEqual({ library: { order: [], hidden: [] } });
  });

  it('moves hidden group items into More, drops hidden main pages, and keeps full lists while editing', () => {
    const layout = { library: { order: [], hidden: ['library:2'] }, main: { order: [], hidden: ['bookdrop'] } };

    const shown = arrangeSidebarSections(sections, layout, false);
    expect(shown.map((section) => [section.id, section.items.map((item) => item.id), section.more.map((item) => item.id)]))
      .toEqual([['library', ['library:1', 'library:3'], ['library:2']]]);

    const editing = arrangeSidebarSections(sections, layout, true);
    expect(editing.map((section) => [section.id, section.items.length, section.more.length]))
      .toEqual([['library', 3, 0], ['main', 1, 0]]);
  });

  it('keeps an empty section only for its create action, which edit mode does not show', () => {
    const empty = [{ id: 'magicShelf', label: 'Magic Shelves', create: { id: 'createMagicShelf', label: 'Create' }, items: [] }];

    expect(arrangeSidebarSections(empty, {}, false).map((section) => section.id)).toEqual(['magicShelf']);
    expect(arrangeSidebarSections(empty, {}, true)).toEqual([]);
  });

  it('orders shelves by sidebarLayout.shelf, pinning Kobo on automatic sorts and keeping hidden shelves', () => {
    const shelves = [
      { id: 3, name: 'Shelf 10' },
      { id: 1, name: 'Zulu' },
      { id: 4, name: 'Kobo', icon: 'pi pi-tablet' },
      { id: 2, name: 'Shelf 2' },
    ];

    expect(orderShelvesBySidebarLayout(shelves, undefined).map((shelf) => shelf.id)).toEqual([4, 1, 2, 3]);
    expect(orderShelvesBySidebarLayout(shelves, {
      shelf: { sort: 'nameAsc', order: [], hidden: ['shelf:2'] },
    }).map((shelf) => shelf.id)).toEqual([4, 2, 3, 1]);
    expect(orderShelvesBySidebarLayout(shelves, {
      shelf: { sort: 'manual', order: ['shelfUnshelved', 'shelf:3', 'shelf:1', 'shelf:4'], hidden: ['shelf:1'] },
    }).map((shelf) => shelf.id)).toEqual([3, 1, 4, 2]);
  });
});
