import { describe, expect, it } from 'vitest';

import { Library } from '../../../features/book/model/library.model';
import { Shelf } from '../../../features/book/model/shelf.model';
import { MagicShelf } from '../../../features/magic-shelf/service/magic-shelf.service';
import { ShellNavPermissions } from '../navigation/nav-catalog';
import { NavItem } from '../navigation/nav-item.model';
import { SortPref } from '../sidebar-sort-preferences';
import { buildLibrarySection, buildMagicShelfSection, buildMainSection, buildShelfSection } from './sidebar-sections';

const translate = (key: string): string => key;

function library(overrides: Partial<Library> & { name: string }): Library {
  return { paths: [], watch: false, ...overrides };
}

function shelf(overrides: Partial<Shelf> & { name: string }): Shelf {
  return { ...overrides };
}

function magicShelf(overrides: Partial<MagicShelf> & { name: string }): MagicShelf {
  return { filterJson: '{}', ...overrides };
}

const createAction = (id: string): NavItem => ({ id, label: id, action: () => undefined });

const libraryDeps = {
  health: { isUnhealthy: (id: number) => id === 99 },
  create: null,
};

describe('buildMainSection', () => {
  const counts = { series: 3, authors: 7, bookdropPending: 5 };

  it('lists the browse pages and the permitted manage pages as one unlabelled group', () => {
    const section = buildMainSection(translate, { canEditMetadata: true, canAccessBookdrop: true }, counts);

    expect(section.id).toBe('main');
    expect(section.label).toBeUndefined();
    expect(section.items.map((item) => item.id)).toEqual([
      'dashboard', 'allBooks', 'series', 'authors', 'notebook', 'bookdrop', 'metadataManager',
    ]);
    expect(buildMainSection(translate, {}, counts).items.map((item) => item.id)).toEqual([
      'dashboard', 'allBooks', 'series', 'authors', 'notebook',
    ]);
  });

  it('attaches counts to Series, Authors and pending Bookdrop files', () => {
    const items = Object.fromEntries(
      buildMainSection(translate, { canAccessBookdrop: true }, { ...counts, bookdropPending: 5 }).items
        .map((item) => [item.id, item]),
    );

    expect(items['series'].bookCount).toBe(3);
    expect(items['authors'].bookCount).toBe(7);
    expect(items['dashboard'].bookCount).toBeUndefined();
    expect(items['bookdrop'].bookCount).toBe(5);
  });

  it('shows Stats for either library or reading stats permission', () => {
    const statsLink = (permissions: ShellNavPermissions) =>
      buildMainSection(translate, permissions, counts)
        .items.find((item) => item.id === 'stats')?.routerLink;

    expect(statsLink({ canAccessLibraryStats: true })).toEqual(['/stats']);
    expect(statsLink({ canAccessUserStats: true })).toEqual(['/stats']);
    expect(statsLink({})).toBeUndefined();
  });
});

describe('buildLibrarySection', () => {
  const nameAsc: SortPref = { field: 'name', order: 'asc' };

  it('returns no section when no libraries are persisted and the user cannot create one', () => {
    expect(buildLibrarySection([], nameAsc, translate, libraryDeps)).toEqual([]);
    expect(buildLibrarySection(
      [library({ name: 'pending' })],
      nameAsc,
      translate,
      libraryDeps,
    )).toEqual([]);
  });

  it('keeps an empty section with its create action for users who can create libraries', () => {
    const create = createAction('createLibrary');
    const [section] = buildLibrarySection([], nameAsc, translate, { ...libraryDeps, create });

    expect(section).toMatchObject({ id: 'library', create, items: [] });
  });

  it('sorts by name or by creation order, ascending and descending', () => {
    const libs = [
      library({ id: 1, name: 'Charlie' }),
      library({ id: 2, name: 'Alpha' }),
      library({ id: 3, name: 'Bravo' }),
    ];
    const labels = (sort: SortPref) =>
      buildLibrarySection(libs, sort, translate, libraryDeps)[0].items.map((item) => item.label);

    expect(labels({ field: 'name', order: 'asc' })).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(labels({ field: 'name', order: 'desc' })).toEqual(['Charlie', 'Bravo', 'Alpha']);
    expect(labels({ field: 'id', order: 'asc' })).toEqual(['Charlie', 'Alpha', 'Bravo']);
    expect(labels({ field: 'id', order: 'desc' })).toEqual(['Bravo', 'Alpha', 'Charlie']);
  });

  it('renders each library with route, health, and icon metadata', () => {
    const libs = [library({ id: 5, name: 'Fiction', icon: 'book', iconType: 'LUCIDE' })];

    const [section] = buildLibrarySection(libs, nameAsc, translate, libraryDeps);
    expect(section.items?.[0]).toMatchObject({
      id: 'library:5',
      label: 'Fiction',
      menuTarget: {type: 'library', entity: libs[0]},
      icon: 'book',
      iconType: 'LUCIDE',
      routerLink: ['/library/5/books'],
      unhealthy: false,
    });
  });

  it('flags unhealthy libraries via the injected health service', () => {
    const libs = [library({ id: 99, name: 'Broken' })];

    const [section] = buildLibrarySection(libs, nameAsc, translate, libraryDeps);
    expect(section.items?.[0].unhealthy).toBe(true);
  });
});

describe('buildShelfSection', () => {
  const nameAsc: SortPref = { field: 'name', order: 'asc' };

  it('renders Unshelved even when no shelves are persisted', () => {
    const [section] = buildShelfSection([], nameAsc, translate, null);

    expect(section.items).toEqual([
      expect.objectContaining({
        id: 'shelfUnshelved',
        routerLink: ['/unshelved-books'],
      }),
    ]);
  });

  it('always renders Unshelved as the first item when shelves exist', () => {
    const shelves = [shelf({ id: 1, name: 'Reading' })];
    const [section] = buildShelfSection(shelves, nameAsc, translate, null);

    expect(section.items?.[0]).toMatchObject({
      id: 'shelfUnshelved',
      routerLink: ['/unshelved-books'],
    });
  });

  it('pins the Kobo shelf directly after Unshelved when marked as the system shelf', () => {
    const shelves = [
      shelf({ id: 1, name: 'Reading' }),
      shelf({ id: 2, name: 'Kobo', systemKey: 'kobo' }),
      shelf({ id: 3, name: 'Archive' }),
    ];
    const [section] = buildShelfSection(shelves, nameAsc, translate, null);

    expect(section.items?.map((item) => item.label))
      .toEqual(['layout.menu.unshelved', 'Kobo', 'Archive', 'Reading']);
    expect(section.items?.find((item) => item.label === 'Kobo')?.menuTarget)
      .toEqual({type: 'shelf', entity: shelves[1]});
  });

  it('keeps the standard ordering when no shelf is marked for pinning', () => {
    const shelves = [
      shelf({ id: 1, name: 'Reading' }),
      shelf({ id: 2, name: 'Kobo' }),
      shelf({ id: 3, name: 'Archive' }),
    ];
    const [section] = buildShelfSection(shelves, nameAsc, translate, null);

    expect(section.items?.map((item) => item.label))
      .toEqual(['layout.menu.unshelved', 'Archive', 'Kobo', 'Reading']);
  });

});

describe('buildMagicShelfSection', () => {
  const sort = { field: 'name', order: 'asc' } as const;

  it('keeps the section and its create action when no magic shelves are persisted', () => {
    const create = createAction('createMagicShelf');
    expect(buildMagicShelfSection([], sort, translate, create)).toEqual([
      { id: 'magicShelf', label: 'layout.menu.magicShelves', create, items: [] },
    ]);
  });

  it('renders sorted magic shelves with route and icon metadata', () => {
    const shelves = [
      magicShelf({ id: 2, name: 'Beta', icon: 'sparkles', iconType: 'LUCIDE' }),
      magicShelf({ id: 1, name: 'Alpha' }),
    ];

    const [section] = buildMagicShelfSection(shelves, sort, translate, null);
    expect(section.items).toEqual([
      expect.objectContaining({
        id: 'magicShelf:1', label: 'Alpha', routerLink: ['/magic-shelf/1/books'],
        menuTarget: {type: 'magicShelf', entity: shelves[1]},
      }),
      expect.objectContaining({
        id: 'magicShelf:2', label: 'Beta', icon: 'sparkles', iconType: 'LUCIDE',
        menuTarget: {type: 'magicShelf', entity: shelves[0]},
        routerLink: ['/magic-shelf/2/books'],
      }),
    ]);
  });
});
