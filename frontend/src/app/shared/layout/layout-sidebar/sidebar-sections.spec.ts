import { describe, expect, it } from 'vitest';

import { Library } from '../../../features/book/model/library.model';
import { Shelf } from '../../../features/book/model/shelf.model';
import { MagicShelf } from '../../../features/magic-shelf/service/magic-shelf.service';
import { ShellNavPermissions } from '../navigation/nav-catalog';
import { NavItem } from '../navigation/nav-item.model';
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
  it('offers the create action only to users who can create libraries, and skips unsaved ones', () => {
    expect(buildLibrarySection([library({ name: 'pending' })], translate, libraryDeps))
      .toMatchObject({ id: 'library', create: undefined, items: [] });
    const create = createAction('createLibrary');
    expect(buildLibrarySection([], translate, { ...libraryDeps, create }))
      .toMatchObject({ id: 'library', create, items: [] });
  });

  it('lists libraries in creation order', () => {
    const libs = [library({ id: 3, name: 'Charlie' }), library({ id: 1, name: 'Alpha' })];

    const section = buildLibrarySection(libs, translate, libraryDeps);
    expect(section.items.map((item) => item.id)).toEqual(['library:1', 'library:3']);
  });

  it('renders each library with route, health, and icon metadata', () => {
    const libs = [library({ id: 5, name: 'Fiction', icon: 'book', iconType: 'LUCIDE' })];

    const section = buildLibrarySection(libs, translate, libraryDeps);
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

    const section = buildLibrarySection(libs, translate, libraryDeps);
    expect(section.items?.[0].unhealthy).toBe(true);
  });
});

describe('buildShelfSection', () => {
  it('renders Unshelved even when no shelves are persisted', () => {
    const section = buildShelfSection([], translate, null);

    expect(section.items).toEqual([
      expect.objectContaining({
        id: 'shelfUnshelved',
        routerLink: ['/unshelved-books'],
      }),
    ]);
  });

  it('always renders Unshelved as the first item when shelves exist', () => {
    const shelves = [shelf({ id: 1, name: 'Reading' })];
    const section = buildShelfSection(shelves, translate, null);

    expect(section.items?.[0]).toMatchObject({
      id: 'shelfUnshelved',
      routerLink: ['/unshelved-books'],
    });
  });

  it('pins Unshelved and the Kobo system shelf', () => {
    const shelves = [
      shelf({ id: 1, name: 'Reading' }),
      shelf({ id: 2, name: 'Kobo', systemKey: 'kobo' }),
    ];
    const section = buildShelfSection(shelves, translate, null);

    expect(section.items.map((item) => [item.id, item.pinned])).toEqual([
      ['shelfUnshelved', true],
      ['shelf:1', false],
      ['shelf:2', true],
    ]);
    expect(section.items[2].menuTarget).toEqual({type: 'shelf', entity: shelves[1]});
  });
});

describe('buildMagicShelfSection', () => {
  it('keeps the section and its create action when no magic shelves are persisted', () => {
    const create = createAction('createMagicShelf');
    expect(buildMagicShelfSection([], translate, create)).toEqual(
      { id: 'magicShelf', label: 'layout.menu.magicShelves', create, items: [] },
    );
  });

  it('renders magic shelves in creation order with route and icon metadata', () => {
    const shelves = [
      magicShelf({ id: 2, name: 'Beta', icon: 'sparkles', iconType: 'LUCIDE' }),
      magicShelf({ id: 1, name: 'Alpha' }),
    ];

    const section = buildMagicShelfSection(shelves, translate, null);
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
