import {Component, DestroyRef, ElementRef, computed, effect, inject, OnInit, signal, viewChild} from '@angular/core';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {translateSignal, TranslocoDirective, TranslocoPipe} from '@jsverse/transloco';
import {LucideArrowUpDown, LucideEllipsis, LucideFunnel} from '@lucide/angular';
import {injectQuery} from '@tanstack/angular-query';
import {buildSeriesSummaries, SeriesSummary} from '../../model/series.model';
import {SeriesCardComponent} from '../series-card/series-card.component';
import {BookService} from '../../../book/service/book.service';
import {ReadStatus} from '../../../book/model/book.model';
import {PageTitleService} from '../../../../shared/service/page-title.service';
import {ActivatedRoute, Router} from '@angular/router';
import {createVirtualGrid} from '../../../../shared/util/virtual-grid.util';
import {RouteScrollPositionService} from '../../../../shared/service/route-scroll-position.service';
import {AppPageHeaderComponent} from '../../../../shared/layout/page-header/app.page-header.component';
import {HeaderToolbarComponent} from '../../../../shared/layout/page-header/header-toolbar.component';
import {type PageHeader} from '../../../../shared/layout/page-header/page-header.service';
import {BrowseSearchInputComponent} from '../../../../shared/browse/search-input/search-input.component';
import {BrowseCardSizeMenuItemsComponent} from '../../../../shared/browse/card-size-menu-items.component';
import {AppButtonComponent} from '../../../../shared/ui/button/app-button.component';
import {AppMenuComponent} from '../../../../shared/ui/menu/app-menu.component';
import {AppMenuRadioComponent} from '../../../../shared/ui/menu/app-menu-radio.component';
import {AppMenuRadioGroupComponent} from '../../../../shared/ui/menu/app-menu-radio-group.component';
import {AppMenuSectionComponent} from '../../../../shared/ui/menu/app-menu-section.component';
import {AppMenuTriggerDirective} from '../../../../shared/ui/menu/app-menu-trigger.directive';
import {LocalStorageService} from '../../../../shared/service/local-storage.service';
import {ScalePreference} from '../../../../shared/util/scale-preference.util';
import {LayoutService} from '../../../../shared/layout/layout.service';
import {createGridDensity, type GridDensityDirection} from '../../../../shared/util/grid-density.util';

interface SeriesOption {
  labelKey: string;
  value: string;
}

const FILTER_OPTIONS: readonly SeriesOption[] = [
  {labelKey: 'filters.all', value: 'all'},
  {labelKey: 'filters.notStarted', value: 'not-started'},
  {labelKey: 'filters.inProgress', value: 'in-progress'},
  {labelKey: 'filters.completed', value: 'completed'},
  {labelKey: 'filters.abandoned', value: 'abandoned'},
];

const SORT_OPTIONS: readonly SeriesOption[] = [
  {labelKey: 'sort.nameAsc', value: 'name-asc'},
  {labelKey: 'sort.nameDesc', value: 'name-desc'},
  {labelKey: 'sort.bookCount', value: 'book-count'},
  {labelKey: 'sort.progress', value: 'progress'},
  {labelKey: 'sort.recentlyRead', value: 'recently-read'},
  {labelKey: 'sort.recentlyAdded', value: 'recently-added'},
];

@Component({
  selector: 'app-series-browser',
  standalone: true,
  templateUrl: './series-browser.component.html',
  styleUrls: ['./series-browser.component.scss'],
  imports: [
    ProgressSpinner,
    TranslocoDirective,
    TranslocoPipe,
    SeriesCardComponent,
    AppPageHeaderComponent,
    HeaderToolbarComponent,
    BrowseSearchInputComponent,
    BrowseCardSizeMenuItemsComponent,
    AppButtonComponent,
    AppMenuComponent,
    AppMenuRadioComponent,
    AppMenuRadioGroupComponent,
    AppMenuSectionComponent,
    AppMenuTriggerDirective,
    LucideArrowUpDown,
    LucideEllipsis,
    LucideFunnel,
  ]
})
export class SeriesBrowserComponent implements OnInit {

  private static readonly BASE_WIDTH = 230;
  private static readonly BASE_HEIGHT = 285;
  private static readonly MOBILE_BASE_WIDTH = 180;
  private static readonly MOBILE_BASE_HEIGHT = 250;
  private static readonly GRID_GAP = 20;
  private static readonly DEFAULT_MOBILE_GRID_COLUMNS = 2;
  private static readonly MIN_MOBILE_GRID_COLUMNS = 2;
  private static readonly MAX_MOBILE_GRID_COLUMNS = 3;
  private static readonly SCALE_STORAGE_KEY = 'seriesScalePreference';
  private static readonly MOBILE_COLUMNS_STORAGE_KEY = 'seriesMobileColumnsPreference';
  private static readonly MIN_SCALE = 0.7;
  private static readonly MAX_SCALE = 1.3;

  private readonly bookService = inject(BookService);
  private readonly pageTitle = inject(PageTitleService);
  private readonly router = inject(Router);
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly scrollService = inject(RouteScrollPositionService);
  private readonly localStorageService = inject(LocalStorageService);
  private readonly layoutService = inject(LayoutService);

  private readonly booksQuery = injectQuery(() => this.bookService.booksQueryOptions());
  readonly isBooksLoading = computed(() => this.booksQuery.isPending());
  private readonly allSeries = computed(() => buildSeriesSummaries(this.booksQuery.data() ?? []));
  protected readonly searchTerm = signal('');
  protected readonly statusFilter = signal('all');
  protected readonly sortBy = signal('name-asc');
  readonly filteredSeries = computed(() => {
    let result = this.allSeries();

    const search = this.searchTerm().trim().toLowerCase();
    if (search) {
      result = result.filter(series =>
        series.seriesName.toLowerCase().includes(search) ||
        series.authors.some(author => author.toLowerCase().includes(search))
      );
    }

    result = this.applyStatusFilter(result, this.statusFilter());
    return this.applySort(result, this.sortBy());
  });

  private readonly scrollElement = viewChild<ElementRef<HTMLElement>>('scrollElement');
  private readonly initialScrollOffset = () => this.scrollService.getPosition(this.scrollService.keyFor(this.activatedRoute)) ?? 0;
  private readonly scalePreference = new ScalePreference(this.localStorageService, {
    storageKey: SeriesBrowserComponent.SCALE_STORAGE_KEY,
    minScale: SeriesBrowserComponent.MIN_SCALE,
    maxScale: SeriesBrowserComponent.MAX_SCALE,
  });
  private readonly scaleFactor = this.scalePreference.scaleFactor;
  readonly isMobile = computed(() => !this.layoutService.isDesktop());
  private readonly baseCardWidth = computed(() => this.isMobile()
    ? SeriesBrowserComponent.MOBILE_BASE_WIDTH
    : SeriesBrowserComponent.BASE_WIDTH
  );
  private readonly gridDensity = createGridDensity(this.localStorageService, {
    useFixedColumns: this.isMobile,
    screenWidth: () => window.innerWidth,
    storageKey: SeriesBrowserComponent.MOBILE_COLUMNS_STORAGE_KEY,
    defaultColumns: SeriesBrowserComponent.DEFAULT_MOBILE_GRID_COLUMNS,
    minColumns: SeriesBrowserComponent.MIN_MOBILE_GRID_COLUMNS,
    maxColumns: SeriesBrowserComponent.MAX_MOBILE_GRID_COLUMNS,
    scale: this.scaleFactor,
    minScale: SeriesBrowserComponent.MIN_SCALE,
    maxScale: SeriesBrowserComponent.MAX_SCALE,
    gap: SeriesBrowserComponent.GRID_GAP,
    baseWidth: this.baseCardWidth,
    setScale: scale => this.scalePreference.setScale(scale),
  });
  readonly gridDensitySmallerDisabled = this.gridDensity.smallerDisabled;
  readonly gridDensityLargerDisabled = this.gridDensity.largerDisabled;
  protected readonly filterOptions = FILTER_OPTIONS;
  protected readonly sortOptions = SORT_OPTIONS;

  private readonly title = translateSignal('seriesBrowser.pageTitle');
  protected readonly pageHeader = computed<PageHeader>(() => ({
    title: this.title(),
    count: this.isBooksLoading() ? undefined : this.filteredSeries().length.toLocaleString(),
  }));
  protected readonly statusFilterKey = computed(() =>
    FILTER_OPTIONS.find(option => option.value === this.statusFilter())?.labelKey ?? 'filters.all');
  protected readonly sortByKey = computed(() =>
    SORT_OPTIONS.find(option => option.value === this.sortBy())?.labelKey ?? 'sort.nameAsc');

  private readonly cardAspectRatio = computed(() => {
    const baseHeight = this.isMobile()
      ? SeriesBrowserComponent.MOBILE_BASE_HEIGHT
      : SeriesBrowserComponent.BASE_HEIGHT;
    return baseHeight / this.baseCardWidth();
  });
  private readonly minCardWidth = computed(() => this.isMobile()
    ? 1
    : Math.round(this.baseCardWidth() * this.scaleFactor())
  );
  readonly virtualGrid = createVirtualGrid({
    items: this.filteredSeries,
    scrollElement: this.scrollElement,
    minItemWidth: this.minCardWidth,
    gap: this.gridDensity.gap,
    columns: this.gridDensity.columns,
    initialOffset: this.initialScrollOffset,
    fillItemWidth: true,
    estimateItemHeight: itemWidth => Math.round(itemWidth * this.cardAspectRatio()),
  });
  readonly currentCardScale = computed(() => this.virtualGrid.itemWidth() / this.baseCardWidth());

  constructor() {
    effect(() => this.pageTitle.setPageTitle(this.title()));
  }

  ngOnInit(): void {
    this.scrollService.trackRoute({
      scrollElement: this.scrollElement,
      route: this.activatedRoute,
      destroyRef: this.destroyRef,
    });
  }

  adjustGridDensity(direction: GridDensityDirection): void {
    this.gridDensity.adjust(direction, this.virtualGrid);
  }

  navigateToSeries(series: SeriesSummary): void {
    this.router.navigate(['/series', series.seriesName]);
  }

  private applyStatusFilter(series: SeriesSummary[], filterValue: string): SeriesSummary[] {
    switch (filterValue) {
      case 'not-started':
        return series.filter(s => s.seriesStatus === ReadStatus.UNREAD);
      case 'in-progress':
        return series.filter(s =>
          s.seriesStatus === ReadStatus.READING ||
          s.seriesStatus === ReadStatus.PARTIALLY_READ
        );
      case 'completed':
        return series.filter(s => s.seriesStatus === ReadStatus.READ);
      case 'abandoned':
        return series.filter(s =>
          s.seriesStatus === ReadStatus.ABANDONED ||
          s.seriesStatus === ReadStatus.WONT_READ
        );
      default:
        return series;
    }
  }

  private applySort(series: SeriesSummary[], sortBy: string): SeriesSummary[] {
    const sorted = [...series];
    switch (sortBy) {
      case 'name-asc':
        return sorted.sort((a, b) => a.seriesName.localeCompare(b.seriesName));
      case 'name-desc':
        return sorted.sort((a, b) => b.seriesName.localeCompare(a.seriesName));
      case 'book-count':
        return sorted.sort((a, b) => b.bookCount - a.bookCount);
      case 'progress':
        return sorted.sort((a, b) => b.progress - a.progress);
      case 'recently-read':
        return sorted.sort((a, b) => {
          const aTime = a.lastReadTime ? new Date(a.lastReadTime).getTime() : 0;
          const bTime = b.lastReadTime ? new Date(b.lastReadTime).getTime() : 0;
          return bTime - aTime;
        });
      case 'recently-added':
        return sorted.sort((a, b) => {
          const aTime = a.addedOn ? new Date(a.addedOn).getTime() : 0;
          const bTime = b.addedOn ? new Date(b.addedOn).getTime() : 0;
          return bTime - aTime;
        });
      default:
        return sorted;
    }
  }
}
