import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {injectQuery} from '@tanstack/angular-query';
import {lastValueFrom} from 'rxjs';
import {map} from 'rxjs/operators';
import {API_CONFIG} from '../../../core/config/api-config';
import {QUERY_DEFAULTS} from '../../../core/data/query-transport';
import {bookQueryKeys} from '../../../features/book/data/book-query-keys';
import {BookQueryService} from '../../../features/book/data/book-query.service';
import {AuthorQueryService} from '../../../features/author/data/author-query.service';
import type {AuthorQueryFacetKey, AuthorQuerySortKey} from '../../../features/author/data/author-query-params';
import type {BrowseCollectionFilterParams, BrowsePageParams} from '../../../core/data/browse-query-params';
import type {BookQueryFacetKey} from '../../../features/book/data/book-query-params';
import type {BookBrowseScope} from '../../../features/book/browse/book-browse-scope';
import {browseFacetEntries} from '../../browse/facets';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AppSidebarSectionComponent } from './app.sidebar-section.component';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MessageService } from '@openng/optimus-ui/api';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { BookDialogHelperService } from '../../../features/book/service/book-dialog-helper.service';
import { UnifiedNotificationBoxComponent } from '../../components/unified-notification-popover/unified-notification-popover-component';
import { AppButtonDirective } from '../../components/button/app-button.directive';
import { AppButtonComponent } from '../../ui/button/app-button.component';
import { buttonVariants } from '../../ui/button/app-button.variants';
import {
  LucideArrowUpRight,
  LucideBell,
  LucideCheck,
  LucideChevronDown,
  LucideChevronsLeft,
  LucideChevronsRight,
  LucideCircleQuestionMark,
  LucideDynamicIcon,
  LucideLogOut,
  LucidePalette,
  LucidePencil,
  LucideSearch,
  LucideSettings,
  LucideUpload,
  LucideUserPen,
  LucideX,
} from '@lucide/angular';
import { LibraryService } from '../../../features/book/service/library.service';
import { LibraryHealthService } from '../../../features/book/service/library-health.service';
import { ShelfService } from '../../../features/book/service/shelf.service';
import { UserService } from '../../../features/settings/user-management/user.service';
import { MagicShelfService } from '../../../features/magic-shelf/service/magic-shelf.service';
import { DialogLauncherService } from '../../services/dialog-launcher.service';
import { CommandPaletteService } from '../../../features/command-palette/command-palette.service';
import { AuthService } from '../../service/auth.service';
import { LayoutService } from '../layout.service';
import { TranslocoDirective, TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { toSignal } from '@angular/core/rxjs-interop';
import { findQuickActionNavItem, ShellActionHandlers } from '../navigation/nav-catalog';
import { buildLibrarySection, buildMagicShelfSection, buildMainSection, buildShelfSection } from './sidebar-sections';
import {
  arrangeSidebarSections,
  setSidebarGroupSort,
  type SidebarGroupSort,
  type SidebarLayout,
  toggleSidebarItemHidden,
} from './sidebar-layout';
import { VersionService } from '../../service/version.service';
import { MetadataProgressService } from '../../service/metadata-progress.service';
import { BookdropFileService } from '../../../features/bookdrop/service/bookdrop-file.service';
import { MetadataBatchStatus } from '../../model/metadata-batch-progress.model';
import { LibraryImportProgressService } from '../../service/library-import-progress.service';
import { AppThemeService } from '../../service/app-theme.service';
import type { AppearancePreference } from '../../model/app-state.model';
import { APPEARANCE_OPTIONS } from '../theme/appearance-options';
import {AppTooltipDirective} from '../../ui/tooltip/app-tooltip.directive';
import {cn} from '../../ui/cn';
import { SIDEBAR_ICON_BUTTON_CLASS } from './sidebar-styles';

const SETTINGS_LINK_CLASS =
  '[&_svg]:size-[1em] [&_svg]:shrink-0 aria-[current=page]:bg-active-surface aria-[current=page]:text-primary-text';

const USER_MENU_ITEM_BASE_CLASS =
  'flex min-h-7 w-full cursor-pointer items-center gap-2 rounded-sm border-0 ' +
  'bg-transparent px-2.5 py-1 text-left text-app-base no-underline ' +
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ' +
  'aria-disabled:pointer-events-none aria-disabled:cursor-not-allowed aria-disabled:text-text-secondary ' +
  'pointer-coarse:min-h-11 pointer-coarse:px-3';

const DOCUMENTATION_URL = 'https://grimmory.org/docs/getting-started';
// Keyed under book collections so every book change refreshes this count.
const SERIES_COUNT_QUERY_KEY = [...bookQueryKeys.collections(), 'series-count'] as const;
const UNFILTERED_BOOKS: BrowseCollectionFilterParams<BookQueryFacetKey> = {facets: {}};
const ALL_AUTHORS: BrowsePageParams<AuthorQueryFacetKey, AuthorQuerySortKey> = {facets: {}, sort: [], size: 1};
type SidebarCountFacet = 'library' | 'shelf' | 'shelf_status';
const isSidebarCountFacet = (key: string): key is SidebarCountFacet =>
  key === 'library' || key === 'shelf' || key === 'shelf_status';
const ABOVE_ALIGN_LEFT: ConnectedPosition[] = [
  { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -8 },
  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 8 },
];
const RIGHT_ALIGN_BOTTOM: ConnectedPosition[] = [
  { originX: 'end', originY: 'bottom', overlayX: 'start', overlayY: 'bottom', offsetX: 8 },
  { originX: 'end', originY: 'top', overlayX: 'start', overlayY: 'top', offsetX: 8 },
  { originX: 'start', originY: 'bottom', overlayX: 'end', overlayY: 'bottom', offsetX: -8 },
  { originX: 'start', originY: 'top', overlayX: 'end', overlayY: 'top', offsetX: -8 },
];
const BELOW_ALIGN_END: ConnectedPosition[] = [
  { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 8 },
  { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top', offsetY: 8 },
];

function computeInitials(name: string | null | undefined, username: string | null | undefined): string {
  const source = (name?.trim() || username?.trim() || '').trim();
  if (!source) return '';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return parts[0][0].toUpperCase();
}

function detectSearchShortcut(userAgent: string): string {
  return /Mac|iPhone|iPad|iPod/i.test(userAgent) ? '⌘K' : 'Ctrl+K';
}

type SemanticVersion = readonly [number, number, number];

function parseSemanticVersion(version: string | undefined): SemanticVersion | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version?.trim() ?? '');
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function formatVersionLabel(version: string): string {
  const value = version.trim();
  if (!value) return 'unknown';
  const semanticVersion = parseSemanticVersion(value);
  return semanticVersion ? `v${semanticVersion.join('.')}` : value;
}

function isSemanticVersion(version: string | undefined): boolean {
  return parseSemanticVersion(version) !== null;
}

function isNewerVersion(latest: string | undefined, current: string | undefined): boolean {
  const latestVersion = parseSemanticVersion(latest);
  const currentVersion = parseSemanticVersion(current);
  if (!latestVersion || !currentVersion) return false;

  if (latestVersion[0] !== currentVersion[0]) return latestVersion[0] > currentVersion[0];
  if (latestVersion[1] !== currentVersion[1]) return latestVersion[1] > currentVersion[1];
  return latestVersion[2] > currentVersion[2];
}

@Component({
  selector: 'app-sidebar',
  imports: [
    AppSidebarSectionComponent,
    AppButtonComponent,
    AppButtonDirective,
    LucideArrowUpRight,
    LucideBell,
    LucideCheck,
    LucideChevronDown,
    LucideChevronsLeft,
    LucideChevronsRight,
    LucideCircleQuestionMark,
    LucideDynamicIcon,
    LucideLogOut,
    LucidePalette,
    LucidePencil,
    LucideSearch,
    LucideSettings,
    LucideUpload,
    LucideUserPen,
    LucideX,
    AppTooltipDirective,
    UnifiedNotificationBoxComponent,
    RouterLink,
    RouterLinkActive,
    TranslocoDirective,
    TranslocoPipe,
    CdkScrollable,
    CdkTrapFocus,
    CdkConnectedOverlay,
    CdkOverlayOrigin,
  ],
  templateUrl: './app.sidebar.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppSidebarComponent {
  private readonly libraryService = inject(LibraryService);
  private readonly libraryHealthService = inject(LibraryHealthService);
  private readonly shelfService = inject(ShelfService);
  private readonly dialogLauncherService = inject(DialogLauncherService);
  private readonly commandPaletteService = inject(CommandPaletteService);
  private readonly bookDialogHelperService = inject(BookDialogHelperService);
  private readonly authService = inject(AuthService);
  readonly layoutService = inject(LayoutService);
  private readonly userService = inject(UserService);
  private readonly messageService = inject(MessageService);
  private readonly versionService = inject(VersionService);
  private readonly magicShelfService = inject(MagicShelfService);
  private readonly http = inject(HttpClient);
  private readonly bookQuery = inject(BookQueryService);
  private readonly authorQuery = inject(AuthorQueryService);
  private readonly t = inject(TranslocoService);
  private readonly metadataProgressService = inject(MetadataProgressService);
  private readonly bookdropFileService = inject(BookdropFileService);
  private readonly libraryImportProgressService = inject(LibraryImportProgressService);
  private readonly themeService = inject(AppThemeService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly iconButtonClass = SIDEBAR_ICON_BUTTON_CLASS;
  protected readonly closeButtonClass = cn(
    SIDEBAR_ICON_BUTTON_CLASS,
    'mobile-shell:landscape:border-transparent mobile-shell:landscape:bg-transparent',
    'mobile-shell:landscape:text-text-secondary mobile-shell:landscape:shadow-none',
    'mobile-shell:landscape:hover:bg-surface-hover mobile-shell:landscape:hover:text-text-strong',
  );
  protected readonly footerButtonClass =
    `${SIDEBAR_ICON_BUTTON_CLASS} group-data-[collapsed]/sidebar:size-8 pointer-coarse:group-data-[collapsed]/sidebar:size-10`;
  protected readonly notificationBadgeClass =
    'pointer-events-none absolute -top-1 -right-1 z-1 h-3.5 min-w-3.5 rounded-full ' +
    'bg-primary px-1 text-center text-app-xs leading-3.5 font-bold text-primary-contrast';
  protected readonly landscapeSettingsLinkClass = cn(
    buttonVariants({ variant: 'ghost', size: 'sm', iconOnly: true, rounded: true }),
    SIDEBAR_ICON_BUTTON_CLASS,
    SETTINGS_LINK_CLASS,
    'hidden mobile-shell:landscape:inline-flex',
  );
  protected readonly footerSettingsLinkClass = cn(
    buttonVariants({ variant: 'ghost', size: 'md', iconOnly: true }),
    SIDEBAR_ICON_BUTTON_CLASS,
    SETTINGS_LINK_CLASS,
    'group-data-[collapsed]/sidebar:size-8',
    'pointer-coarse:group-data-[collapsed]/sidebar:size-10',
  );
  protected readonly userMenuActionClass = `${USER_MENU_ITEM_BASE_CLASS} text-text hover:bg-surface-hover`;
  protected readonly userMenuAppearanceOptionClass =
    `${this.userMenuActionClass} aria-pressed:text-primary! aria-pressed:[&_svg]:text-primary!`;
  protected readonly userMenuLogoutClass =
    `${USER_MENU_ITEM_BASE_CLASS} text-red-400 hover:bg-danger/12 focus-visible:bg-danger/12`;

  readonly currentUser = this.userService.currentUser;
  private readonly savedSidebarLayout = computed(() => this.currentUser()?.userSettings.sidebarLayout ?? {});
  private readonly sidebarDraft = signal<SidebarLayout>({});
  protected readonly savingSidebar = signal(false);
  private readonly sidebarLayout = computed(
    () => (this.layoutService.sidebarEditing() ? this.sidebarDraft() : this.savedSidebarLayout()),
  );
  protected readonly activeLang = toSignal(this.t.langChanges$, { initialValue: this.t.getActiveLang() });
  protected readonly versionInfo = toSignal(this.versionService.getVersion(), { initialValue: null });
  protected readonly appVersionLabel = computed(() => formatVersionLabel(this.versionInfo()?.current ?? '...'));
  protected readonly updateAvailable = computed(() => {
    const version = this.versionInfo();
    return isSemanticVersion(version?.current)
      && isSemanticVersion(version?.latest)
      && isNewerVersion(version?.latest, version?.current);
  });
  private readonly translate = (key: string): string => this.t.translate(key);
  protected readonly userPopoverOpen = signal(false);
  protected readonly userPopoverOrigin = signal<CdkOverlayOrigin | null>(null);
  protected readonly appearanceMenuOpen = signal(false);
  protected readonly appearanceOptions = APPEARANCE_OPTIONS;
  protected readonly selectedAppearancePreference = this.themeService.appearancePreference;
  protected readonly selectedAppearanceLabel = computed(() => {
    this.activeLang();
    const selectedOption = APPEARANCE_OPTIONS.find(option => option.value === this.selectedAppearancePreference());
    return selectedOption ? this.translate(selectedOption.labelKey) : '';
  });
  protected readonly canUploadBooks = computed(() => {
    const user = this.currentUser();
    return !!user && (user.permissions.admin || user.permissions.canUpload);
  });

  readonly searchShortcutLabel = detectSearchShortcut(
    typeof navigator !== 'undefined' ? navigator.userAgent : ''
  );

  private readonly browseCountsEnabled = computed(() =>
    this.authService.isAuthenticated() && this.layoutService.areSidebarCountsVisible('main'));
  // Temporary: Using the /app/ endpoint until the new one is ready. It works for now, easy enough to swap when ready.
  private readonly seriesCountQuery = injectQuery(() => ({
    queryKey: SERIES_COUNT_QUERY_KEY,
    queryFn: () => lastValueFrom(this.http
      .get<{totalElements: number}>(`${API_CONFIG.BASE_URL}/api/v1/app/series`, {params: {page: 0, size: 1}})
      .pipe(map(response => response.totalElements))),
    enabled: this.browseCountsEnabled(),
    ...QUERY_DEFAULTS,
  }));
  private readonly authorCountQuery = injectQuery(() => ({
    ...this.authorQuery.page(ALL_AUTHORS),
    select: page => page.page.totalElements,
    enabled: this.browseCountsEnabled(),
  }));

  private readonly facetCounts = {
    library: this.facetCountsQuery('library', ['library']),
    shelf: this.facetCountsQuery('shelf', ['shelf', 'magicShelf']),
    shelf_status: this.facetCountsQuery('shelf_status', ['main', 'shelf']),
  };

  private facetCountsQuery(facet: SidebarCountFacet, sections: readonly string[]) {
    return injectQuery(() => ({
      ...this.bookQuery.facet(facet, UNFILTERED_BOOKS),
      enabled: this.authService.isAuthenticated()
        && sections.some(section => this.layoutService.areSidebarCountsVisible(section)),
    }));
  }

  private bookCount(scope: BookBrowseScope | null): number | undefined {
    if (scope === null) {
      return this.facetTotal('shelf_status');
    }
    const countFacet = browseFacetEntries(scope.facets, isSidebarCountFacet).at(0);
    return countFacet === undefined ? undefined : this.facetTotal(countFacet[0], countFacet[1].include);
  }

  private facetTotal(facet: SidebarCountFacet, values?: readonly string[]): number | undefined {
    return this.facetCounts[facet].data()?.values
      .filter(value => values === undefined || values.includes(value.value))
      .reduce((total, value) => total + value.count, 0);
  }

  private readonly actionHandlers: ShellActionHandlers = {
    createLibrary: () => void this.dialogLauncherService.openLibraryCreateDialog().catch(() => undefined),
    createShelf: () => void this.bookDialogHelperService.openShelfCreatorDialog().catch(() => undefined),
    createMagicShelf: () => void this.dialogLauncherService.openMagicShelfCreateDialog().catch(() => undefined),
    uploadBook: () => this.openUploadDialog(),
  };

  private readonly builtSections = computed(() => {
    this.activeLang();
    const permissions = this.currentUser()?.permissions ?? {};
    const createAction = (id: string) => findQuickActionNavItem(id, this.translate, permissions, this.actionHandlers);
    return [
      buildMainSection(
        this.translate,
        permissions,
        {
          series: this.seriesCountQuery.data() ?? 0,
          authors: this.authorCountQuery.data() ?? 0,
          bookdropPending: this.bookdropFileService.pendingCount(),
        },
      ),
      buildLibrarySection(
        this.libraryService.libraries(),
        this.translate,
        { health: this.libraryHealthService, create: createAction('createLibrary') },
      ),
      buildShelfSection(
        this.shelfService.shelves(),
        this.translate,
        createAction('createShelf'),
      ),
      buildMagicShelfSection(
        this.magicShelfService.shelves(),
        this.translate,
        createAction('createMagicShelf'),
      ),
    ].map(section => ({
      ...section,
      items: section.items.map(item =>
        item.bookScope === undefined ? item : {...item, bookCount: this.bookCount(item.bookScope)}),
    }));
  });

  readonly sections = computed(() => arrangeSidebarSections(
    this.builtSections(),
    this.sidebarLayout(),
    this.layoutService.sidebarEditing(),
  ));

  readonly userInitials = computed(() => {
    const user = this.currentUser();
    return user ? computeInitials(user.name, user.username) : '';
  });

  protected readonly notificationPopoverOrigin = signal<CdkOverlayOrigin | null>(null);
  protected readonly notificationsOpen = computed(() => this.notificationPopoverOrigin() !== null);
  private readonly notificationPopoverPlacement = signal<'above' | 'below'>('above');
  protected readonly aboveMenuPositions = ABOVE_ALIGN_LEFT;
  protected readonly notificationPopoverPositions = computed(() => {
    if (this.layoutService.desktopSidebarCollapsed()) {
      return RIGHT_ALIGN_BOTTOM;
    }
    return this.notificationPopoverPlacement() === 'below' ? BELOW_ALIGN_END : ABOVE_ALIGN_LEFT;
  });
  private readonly activeMetadataTasks = toSignal(this.metadataProgressService.activeTasks$, { initialValue: {} });
  private readonly latestProgress = toSignal(this.metadataProgressService.progressUpdates$, { initialValue: null });
  private readonly progressHighlight = computed(() =>
    this.latestProgress()?.status === MetadataBatchStatus.IN_PROGRESS
  );
  private readonly hasPendingBookdropFiles = this.bookdropFileService.hasPendingFiles;
  private readonly hasActiveLibraryImport = this.libraryImportProgressService.hasActiveImport;
  protected readonly completedTaskCount = computed(() => {
    const metadataTaskCount = Object.keys(this.activeMetadataTasks()).length;
    const bookdropFileTaskCount = this.hasPendingBookdropFiles() ? 1 : 0;
    const libraryImportTaskCount = this.hasActiveLibraryImport() ? 1 : 0;
    return metadataTaskCount + bookdropFileTaskCount + libraryImportTaskCount;
  });
  protected readonly shouldShowNotificationBadge = computed(() =>
    this.completedTaskCount() > 0 && !this.progressHighlight()
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.layoutService.sidebarEditing.set(false);
    });
  }

  openSearch(): void {
    this.commandPaletteService.open();
  }

  closeMobileSidebar(): void {
    this.layoutService.closeMobileSidebar();
  }

  protected startEditingSidebar(): void {
    if (this.savingSidebar()) return;
    this.sidebarDraft.set(this.savedSidebarLayout());
    this.layoutService.sidebarEditing.set(true);
    this.closeUserPopover();
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLInputElement>('app-checkbox input')?.focus(),
      { injector: this.injector },
    );
  }

  protected onToggleSectionItemHidden(sectionId: string, itemId: string): void {
    this.sidebarDraft.update(layout => toggleSidebarItemHidden(layout, sectionId, itemId));
  }

  protected onSortSection(sectionId: string, { sort, order }: { sort: SidebarGroupSort; order: string[] }): void {
    this.sidebarDraft.update(layout => setSidebarGroupSort(layout, sectionId, sort, order));
  }

  protected resetSidebarDraft(): void {
    this.sidebarDraft.set({});
  }

  protected endSidebarEdit(): void {
    this.layoutService.sidebarEditing.set(false);
    afterNextRender(() => {
      const profile: unknown = this.userPopoverOrigin()?.elementRef.nativeElement;
      if (profile instanceof HTMLElement) profile.focus();
    }, { injector: this.injector });
  }

  protected saveSidebar(): void {
    const user = this.currentUser();
    if (!user || this.savingSidebar()) return;

    this.savingSidebar.set(true);
    this.userService.updateUserSetting(
      user.id,
      'sidebarLayout',
      this.sidebarDraft(),
      () => {
        this.savingSidebar.set(false);
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('common.error'),
          detail: this.t.translate('layout.menu.saveSidebarFailed'),
        });
      },
      () => {
        this.savingSidebar.set(false);
        if (this.layoutService.sidebarEditing()) {
          this.endSidebarEdit();
        }
      },
    );
  }

  protected toggleUserPopover(origin: CdkOverlayOrigin): void {
    if (this.userPopoverOpen() && this.userPopoverOrigin() === origin) {
      this.closeUserPopover();
      return;
    }

    this.userPopoverOrigin.set(origin);
    this.userPopoverOpen.set(true);
  }

  protected closeUserPopover(): void {
    this.userPopoverOpen.set(false);
    this.appearanceMenuOpen.set(false);
  }

  protected toggleAppearanceMenu(): void {
    this.appearanceMenuOpen.update(open => !open);
  }

  protected updateAppearancePreference(appearancePreference: AppearancePreference): void {
    this.themeService.setAppearancePreference(appearancePreference);
  }

  protected openDocumentation(): void {
    window.open(DOCUMENTATION_URL, '_blank', 'noopener,noreferrer');
    this.closeUserPopover();
  }

  protected openAccountSettings(): void {
    void this.dialogLauncherService.openUserProfileDialog().catch(() => undefined);
    this.closeUserPopover();
  }

  protected openChangelogDialog(): void {
    void this.dialogLauncherService.openVersionChangelogDialog().catch(() => undefined);
    this.closeUserPopover();
  }

  protected openUploadDialog(): void {
    void this.dialogLauncherService.openFileUploadDialog().catch(() => undefined);
  }

  protected logout(): void {
    this.authService.logout();
    this.closeUserPopover();
  }

  protected onUserPopoverKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeUserPopover();
    }
  }

  protected onNotificationsPopoverKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeNotificationsPopover();
    }
  }

  protected toggleHeaderNotificationsPopover(origin: CdkOverlayOrigin): void {
    this.toggleNotificationsPopover(origin, 'below');
  }

  protected toggleFooterNotificationsPopover(origin: CdkOverlayOrigin): void {
    this.toggleNotificationsPopover(origin, 'above');
  }

  private toggleNotificationsPopover(origin: CdkOverlayOrigin, placement: 'above' | 'below'): void {
    if (this.notificationPopoverOrigin() === origin) {
      this.closeNotificationsPopover();
      return;
    }

    this.notificationPopoverPlacement.set(placement);
    this.notificationPopoverOrigin.set(origin);
  }

  protected closeNotificationsPopover(): void {
    this.notificationPopoverOrigin.set(null);
  }

}
