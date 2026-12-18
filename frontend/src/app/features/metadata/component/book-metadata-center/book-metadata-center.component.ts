import {NgTemplateOutlet} from '@angular/common';
import {computed, Component, DestroyRef, effect, inject, OnInit, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, NavigationSkipped, NavigationStart, Router} from '@angular/router';
import {UserService} from '../../../settings/user-management/user.service';
import {Book} from '../../../book/model/book.model';
import {filter, map, take} from 'rxjs/operators';
import {BookService} from '../../../book/service/book.service';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {translateSignal, TranslocoPipe} from '@jsverse/transloco';
import {LucideBook, LucideFileText, LucidePencil, LucideSearch, LucideX, type LucideIconData} from '@lucide/angular';
import {MetadataViewerComponent} from './metadata-viewer/metadata-viewer.component';
import {MetadataEditorComponent} from './metadata-editor/metadata-editor.component';
import {MetadataSearcherComponent} from './metadata-searcher/metadata-searcher.component';
import {SidecarViewerComponent} from './sidecar-viewer/sidecar-viewer.component';
import {injectQuery} from '@tanstack/angular-query';
import {PageTitleService} from '../../../../shared/service/page-title.service';
import {BookNavigationService} from '../../../book/service/book-navigation.service';
import {AppPageHeaderComponent} from '../../../../shared/layout/page-header/app.page-header.component';
import {AppPageHeaderBreadcrumbsComponent} from '../../../../shared/layout/page-header/app.page-header-breadcrumbs.component';
import {LayoutService} from '../../../../shared/layout/layout.service';
import {AppButtonComponent} from '../../../../shared/ui/button/app-button.component';
import {type PageHeader} from '../../../../shared/layout/page-header/page-header.service';
import {AppTabListComponent, type TabItem} from '../../../../shared/ui/tabs/app-tab-list.component';
import {AppTabContentDirective, AppTabPanelDirective, AppTabsDirective} from '../../../../shared/ui/tabs/app-tabs.directives';
import {injectQueryTab} from '../../../../shared/ui/tabs/query-tab';

enum BookMetadataTab {
  View = 'view',
  Edit = 'edit',
  Match = 'match',
  Sidecar = 'sidecar',
}

@Component({
  selector: 'app-book-metadata-center',
  standalone: true,
  templateUrl: './book-metadata-center.component.html',
  imports: [
    NgTemplateOutlet,
    AppPageHeaderComponent,
    AppPageHeaderBreadcrumbsComponent,
    AppButtonComponent,
    LucideX,
    AppTabListComponent,
    AppTabsDirective,
    AppTabPanelDirective,
    AppTabContentDirective,
    MetadataViewerComponent,
    MetadataEditorComponent,
    MetadataSearcherComponent,
    SidecarViewerComponent,
    TranslocoPipe,
  ],
  styleUrls: ['./book-metadata-center.component.scss'],
})
export class BookMetadataCenterComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly bookService = inject(BookService);
  private readonly userService = inject(UserService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pageTitle = inject(PageTitleService);
  private readonly bookNavigation = inject(BookNavigationService);
  private readonly layoutService = inject(LayoutService);
  readonly config = inject(DynamicDialogConfig, {optional: true});
  readonly ref = inject(DynamicDialogRef, {optional: true});
  protected readonly isMobile = computed(() => !this.layoutService.isDesktop());
  BookMetadataTab = BookMetadataTab;

  private readonly currentBookId = signal<number | null>(this.config?.data?.bookId ?? null);
  private readonly bookQuery = injectQuery(() => {
    const bookId = this.currentBookId();

    if (bookId == null) {
      return {
        queryKey: ['books', 'detail', -1, true] as const,
        queryFn: async (): Promise<Book> => {
          throw new Error('No book selected');
        },
        enabled: false,
      };
    }

    return this.bookService.bookDetailQueryOptions(bookId, true);
  });
  readonly book = computed(() => this.bookQuery.data() ?? null);
  protected readonly libraryPosition = computed(() => {
    const bookIds = this.bookNavigation.contextBookIds();
    const index = bookIds.indexOf(this.currentBookId() ?? -1);
    return index === -1 ? null : {current: index + 1, total: bookIds.length};
  });
  readonly canEditMetadata = computed(() => {
    const user = this.userService.currentUser();
    return user?.permissions?.canEditMetadata ?? false;
  });
  readonly admin = computed(() => {
    const user = this.userService.currentUser();
    return user?.permissions?.admin ?? false;
  });
  get isPhysical(): boolean { return this.book()?.isPhysical ?? false; }
  readonly isLocalStorage = computed(() => this.appSettingsService.appSettings()?.diskType === 'LOCAL');
  get canShowSidecarTab(): boolean {
    const settings = this.appSettingsService.appSettings();
    const sidecarEnabled = settings?.metadataPersistenceSettings?.sidecarSettings?.enabled ?? false;

    return (this.admin() || this.canEditMetadata()) && !this.isPhysical && this.isLocalStorage() && sidecarEnabled;
  }
  private readonly tabConfigs: readonly {id: BookMetadataTab; label: () => string; icon: LucideIconData}[] = [
    {id: BookMetadataTab.View, label: translateSignal('metadata.center.tabView'), icon: LucideBook.icon},
    {id: BookMetadataTab.Edit, label: translateSignal('metadata.center.tabEdit'), icon: LucidePencil.icon},
    {id: BookMetadataTab.Match, label: translateSignal('metadata.center.tabSearch'), icon: LucideSearch.icon},
    {id: BookMetadataTab.Sidecar, label: translateSignal('metadata.center.tabSidecar'), icon: LucideFileText.icon},
  ];
  private readonly openTabIds = computed(() => this.tabConfigs.filter(tab => this.canOpenTab(tab.id)).map(tab => tab.id));
  private readonly queryTab = this.config ? null : injectQueryTab(this.openTabIds, BookMetadataTab.View);
  private readonly dialogTab = signal<string | undefined>(undefined);
  readonly activeTab = computed(() =>
    this.queryTab?.active() ?? this.openTabIds().find(id => id === this.dialogTab()) ?? BookMetadataTab.View);
  protected readonly tabs = computed<TabItem[]>(() => this.tabConfigs
    .filter(tab => this.canOpenTab(tab.id))
    .map(tab => ({id: tab.id, label: tab.label(), icon: tab.icon})));
  protected readonly pageHeader = computed<PageHeader>(() => {
    const book = this.book();
    return {
      title: book ? book.metadata?.title : '\u00a0',
      breadcrumbs: book ? [{label: book.libraryName, commands: ['/library', book.libraryId, 'books']}] : [],
      tabs: this.tabs(),
      selectedTabId: this.activeTab(),
    };
  });
  protected readonly layout = this.config
    ? {
        container: 'flex h-full min-h-0 w-full flex-col',
        panel: 'pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:pt-5',
        editPanel: 'flex min-h-full flex-col pt-4 md:pt-5',
      }
    : {
        container: 'app-page app-page-fill',
        panel: 'pb-[max(1.5rem,env(safe-area-inset-bottom))] md:pb-8',
        editPanel: 'flex flex-1 flex-col',
      };

  private readonly title = translateSignal('metadata.center.title');

  constructor() {
    if (!this.config) {
      effect(() => this.pageTitle.setPageTitle(this.title()));
    }
  }

  ngOnInit(): void {
    if (this.ref) {
      this.router.events
        .pipe(filter(event => event instanceof NavigationStart || event instanceof NavigationSkipped), take(1), takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.ref?.close());
    }
    const bookIdFromDialog: number | undefined = this.config?.data?.bookId;
    if (bookIdFromDialog != null) {
      this.currentBookId.set(bookIdFromDialog);
    } else {
      this.route.paramMap
        .pipe(
          map(params => Number(params.get('bookId'))),
          filter(bookId => !isNaN(bookId)),
          takeUntilDestroyed(this.destroyRef)
        )
        .subscribe(bookId => this.currentBookId.set(bookId));
    }
  }

  protected selectTab(id: string | undefined, scroller?: HTMLElement): void {
    if (!id || id === String(this.activeTab())) {
      return;
    }
    if (!this.queryTab) {
      this.dialogTab.set(id);
    } else {
      this.queryTab.select(id);
    }
    if (scroller) {
      scroller.scrollTop = 0;
    }
  }

  protected stepLibrary(offset: number): void {
    const position = this.libraryPosition();
    if (!position) {
      return;
    }
    const index = position.current - 1 + offset;
    const bookIds = this.bookNavigation.contextBookIds();
    if (index >= 0 && index < bookIds.length) {
      this.showBook(bookIds[index]);
    }
  }

  protected showBook(bookId: number): void {
    if (this.config) {
      this.currentBookId.set(bookId);
      return;
    }
    void this.router.navigate(['/book', bookId], {queryParamsHandling: 'preserve'});
  }

  protected canOpenTab(tab: BookMetadataTab): boolean {
    switch (tab) {
      case BookMetadataTab.View:
        return true;
      case BookMetadataTab.Edit:
      case BookMetadataTab.Match:
        return this.admin() || this.canEditMetadata();
      case BookMetadataTab.Sidecar:
        return this.canShowSidecarTab;
      default:
        return false;
    }
  }

}
