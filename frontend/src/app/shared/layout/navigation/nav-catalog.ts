import { NavItem } from './nav-item.model';

export interface ShellNavPermissions {
  admin?: boolean;
  canManageLibrary?: boolean;
  canEditMetadata?: boolean;
  canUpload?: boolean;
  canAccessLibraryStats?: boolean;
  canAccessUserStats?: boolean;
  canAccessBookdrop?: boolean;
}

export interface ShellActionHandlers {
  createLibrary: () => void;
  createShelf: () => void;
  createMagicShelf: () => void;
  uploadBook: () => void;
}

type TranslateFn = (key: string) => string;

interface PageDefinition {
  id: string;
  labelKey: string;
  icon: string;
  routerLink: string[];
  queryParams?: Record<string, string>;
  isVisible?: (permissions: ShellNavPermissions) => boolean;
}

interface ActionDefinition {
  id: string;
  labelKey: string;
  icon: string;
  run: (handlers: ShellActionHandlers) => () => void;
  isVisible?: (permissions: ShellNavPermissions) => boolean;
}

function canManageLibraries(permissions: ShellNavPermissions): boolean {
  return !!permissions.admin || !!permissions.canManageLibrary;
}

function canAccessLibraryStats(permissions: ShellNavPermissions): boolean {
  return !!permissions.admin || !!permissions.canAccessLibraryStats;
}

function canAccessUserStats(permissions: ShellNavPermissions): boolean {
  return !!permissions.admin || !!permissions.canAccessUserStats;
}

function canAccessBookdrop(permissions: ShellNavPermissions): boolean {
  return !!permissions.admin || !!permissions.canAccessBookdrop;
}

function canEditMetadata(permissions: ShellNavPermissions): boolean {
  return !!permissions.admin || !!permissions.canEditMetadata;
}

function canUploadBooks(permissions: ShellNavPermissions): boolean {
  return !!permissions.admin || !!permissions.canUpload;
}

const BROWSE_PAGE_DEFINITIONS: readonly PageDefinition[] = [
  {
    id: 'dashboard',
    labelKey: 'layout.menu.dashboard',
    icon: 'house',
    routerLink: ['/dashboard'],
  },
  {
    id: 'allBooks',
    labelKey: 'layout.menu.allBooks',
    icon: 'library-big',
    routerLink: ['/all-books'],
  },
  {
    id: 'series',
    labelKey: 'layout.menu.series',
    icon: 'book-copy',
    routerLink: ['/series'],
  },
  {
    id: 'authors',
    labelKey: 'layout.menu.authors',
    icon: 'users',
    routerLink: ['/authors'],
  },
  {
    id: 'notebook',
    labelKey: 'layout.menu.notebook',
    icon: 'notebook-pen',
    routerLink: ['/notebook'],
  },
] as const;

const SECONDARY_PAGE_DEFINITIONS: readonly PageDefinition[] = [
  {
    id: 'settings',
    labelKey: 'layout.menu.settings',
    icon: 'settings',
    routerLink: ['/settings'],
  },
  {
    id: 'libraryStats',
    labelKey: 'layout.menu.libraryStats',
    icon: 'chart-line',
    routerLink: ['/stats'],
    queryParams: { tab: 'library' },
    isVisible: canAccessLibraryStats,
  },
  {
    id: 'readingStats',
    labelKey: 'layout.menu.readingStats',
    icon: 'chart-column',
    routerLink: ['/stats'],
    queryParams: { tab: 'reading' },
    isVisible: canAccessUserStats,
  },
  {
    id: 'metadataManager',
    labelKey: 'layout.menu.metadataManager',
    icon: 'tags',
    routerLink: ['/metadata-manager'],
    isVisible: canEditMetadata,
  },
  {
    id: 'bookdrop',
    labelKey: 'layout.menu.bookdrop',
    icon: 'inbox',
    routerLink: ['/bookdrop'],
    isVisible: canAccessBookdrop,
  },
] as const;

const CREATE_ACTION_DEFINITIONS: readonly ActionDefinition[] = [
  {
    id: 'createLibrary',
    labelKey: 'layout.menu.createLibrary',
    icon: 'folder',
    run: (handlers) => handlers.createLibrary,
    isVisible: canManageLibraries,
  },
  {
    id: 'createShelf',
    labelKey: 'book.shelfCreator.title',
    icon: 'bookmark',
    run: (handlers) => handlers.createShelf,
  },
  {
    id: 'createMagicShelf',
    labelKey: 'layout.menu.createMagicShelf',
    icon: 'sparkles',
    run: (handlers) => handlers.createMagicShelf,
  },
] as const;

const ACTION_DEFINITIONS: readonly ActionDefinition[] = [
  ...CREATE_ACTION_DEFINITIONS,
  {
    id: 'uploadBook',
    labelKey: 'layout.menu.uploadBook',
    icon: 'upload',
    run: (handlers) => handlers.uploadBook,
    isVisible: canUploadBooks,
  },
] as const;

function isVisible<T extends { isVisible?: (permissions: ShellNavPermissions) => boolean }>(
  definition: T,
  permissions: ShellNavPermissions,
): boolean {
  return definition.isVisible ? definition.isVisible(permissions) : true;
}

function toPageNavItem(definition: PageDefinition, translate: TranslateFn): NavItem {
  return {
    id: definition.id,
    label: translate(definition.labelKey),
    icon: definition.icon,
    routerLink: definition.routerLink,
    queryParams: definition.queryParams,
  };
}

function buildStatsNavItem(
  translate: TranslateFn,
  permissions: ShellNavPermissions,
): NavItem | null {
  if (!canAccessLibraryStats(permissions) && !canAccessUserStats(permissions)) {
    return null;
  }

  return {
    id: 'stats',
    label: translate('layout.menu.stats'),
    icon: 'chart-line',
    routerLink: ['/stats'],
  };
}

export function buildBrowseNavItems(
  translate: TranslateFn,
  permissions: ShellNavPermissions,
): NavItem[] {
  const items = BROWSE_PAGE_DEFINITIONS.map((definition) => toPageNavItem(definition, translate));
  const statsItem = buildStatsNavItem(translate, permissions);
  return statsItem ? [...items, statsItem] : items;
}

export function buildAllNavPages(
  translate: TranslateFn,
  permissions: ShellNavPermissions,
): NavItem[] {
  return [...BROWSE_PAGE_DEFINITIONS, ...SECONDARY_PAGE_DEFINITIONS]
    .filter((definition) => isVisible(definition, permissions))
    .map((definition) => toPageNavItem(definition, translate));
}

function toActionNavItem(definition: ActionDefinition, translate: TranslateFn, handlers: ShellActionHandlers): NavItem {
  return {
    id: definition.id,
    label: translate(definition.labelKey),
    icon: definition.icon,
    action: definition.run(handlers),
  };
}

export function buildQuickActionNavItems(
  translate: TranslateFn,
  permissions: ShellNavPermissions,
  handlers: ShellActionHandlers,
): NavItem[] {
  return ACTION_DEFINITIONS
    .filter((definition) => isVisible(definition, permissions))
    .map((definition) => toActionNavItem(definition, translate, handlers));
}

export function findQuickActionNavItem(
  id: string,
  translate: TranslateFn,
  permissions: ShellNavPermissions,
  handlers: ShellActionHandlers,
): NavItem | null {
  const definition = ACTION_DEFINITIONS.find((action) => action.id === id);
  if (!definition || !isVisible(definition, permissions)) {
    return null;
  }
  return toActionNavItem(definition, translate, handlers);
}

const ALL_PAGE_DEFINITIONS: readonly PageDefinition[] = [
  ...BROWSE_PAGE_DEFINITIONS,
  ...SECONDARY_PAGE_DEFINITIONS,
] as const;

export function findPageNavItem(
  id: string,
  translate: TranslateFn,
  permissions: ShellNavPermissions,
): NavItem | null {
  const definition = ALL_PAGE_DEFINITIONS.find((page) => page.id === id);
  if (!definition || !isVisible(definition, permissions)) {
    return null;
  }
  return toPageNavItem(definition, translate);
}
