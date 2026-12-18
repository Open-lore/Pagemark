import {computed, Component, DestroyRef, inject, OnInit, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, Router} from '@angular/router';
import {UserService} from '../../../settings/user-management/user.service';
import {Book} from '../../../book/model/book.model';
import {distinctUntilChanged, filter, map} from 'rxjs/operators';
import {BookService} from '../../../book/service/book.service';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {Tab, TabList, TabPanel, TabPanels, Tabs,} from '@openng/optimus-ui/tabs';
import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {Button} from '@openng/optimus-ui/button';
import {TranslocoDirective, TranslocoService} from '@jsverse/transloco';
import {MetadataViewerComponent} from './metadata-viewer/metadata-viewer.component';
import {MetadataEditorComponent} from './metadata-editor/metadata-editor.component';
import {MetadataSearcherComponent} from './metadata-searcher/metadata-searcher.component';
import {SidecarViewerComponent} from './sidecar-viewer/sidecar-viewer.component';
import {injectQuery} from '@tanstack/angular-query';
import {PageTitleService} from '../../../../shared/service/page-title.service';
import {BookNavigationService} from '../../../book/service/book-navigation.service';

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
    Tabs,
    TabList,
    Tab,
    TabPanels,
    TabPanel,
    MetadataViewerComponent,
    MetadataEditorComponent,
    MetadataSearcherComponent,
    SidecarViewerComponent,
    Button,
    TranslocoDirective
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
  private readonly t = inject(TranslocoService);
  private readonly bookNavigation = inject(BookNavigationService);
  readonly config = inject(DynamicDialogConfig, {optional: true});
  readonly ref = inject(DynamicDialogRef, {optional: true});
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
  private _tab: BookMetadataTab = BookMetadataTab.View;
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
  private readonly validTabs = Object.values(BookMetadataTab);

  get tab(): BookMetadataTab {
    return this._tab;
  }

  set tab(value: BookMetadataTab) {
    this._tab = value;

    if (!this.config) {
      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { tab: value },
        queryParamsHandling: 'merge'
      });
    }
  }

  ngOnInit(): void {
    if (!this.config) {
      this.pageTitle.setPageTitle(this.t.translate('metadata.center.title'));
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

    this.route.queryParamMap
      .pipe(
        map(params => params.get('tab')),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(tabParam => {
        if (this.validTabs.includes(tabParam as BookMetadataTab) && this.canOpenTab(tabParam as BookMetadataTab)) {
          this._tab = tabParam as BookMetadataTab;
        } else {
          const defaultTab = BookMetadataTab.View;
          this._tab = defaultTab;
          if (!this.config) {
            this.router.navigate([], {
              relativeTo: this.route,
              queryParams: {tab: defaultTab},
              queryParamsHandling: 'merge',
              replaceUrl: true
            });
          }
        }
      });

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
