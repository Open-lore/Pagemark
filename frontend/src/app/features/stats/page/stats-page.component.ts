import {LiveAnnouncer} from '@angular/cdk/a11y';
import {CdkDrag, type CdkDragDrop, CdkDragHandle, CdkDropList, CdkDropListGroup} from '@angular/cdk/drag-drop';
import {NgTemplateOutlet} from '@angular/common';
import {
  afterNextRender,
  ApplicationRef,
  Component,
  computed,
  effect,
  ElementRef,
  forwardRef,
  inject,
  Injector,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {ActivatedRoute, Router} from '@angular/router';
import {TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {LucideEllipsis} from '@lucide/angular';

import {AppPageHeaderComponent} from '../../../shared/layout/page-header/app.page-header.component';
import {HeaderToolbarComponent} from '../../../shared/layout/page-header/header-toolbar.component';
import {type PageHeader} from '../../../shared/layout/page-header/page-header.service';
import {PageTitleService} from '../../../shared/service/page-title.service';
import {AppButtonComponent} from '../../../shared/ui/button/app-button.component';
import {AppMenuComponent} from '../../../shared/ui/menu/app-menu.component';
import {AppMenuContentDirective} from '../../../shared/ui/menu/app-menu-content.directive';
import {AppMenuItemComponent} from '../../../shared/ui/menu/app-menu-item.component';
import {AppMenuSeparatorComponent} from '../../../shared/ui/menu/app-menu-separator.component';
import {AppMenuTriggerDirective} from '../../../shared/ui/menu/app-menu-trigger.directive';
import {AppSelectComponent} from '../../../shared/ui/select/app-select.component';
import {type SelectOption} from '../../../shared/ui/select/app-select.options';
import {AppTabContentDirective, AppTabPanelDirective, AppTabsDirective} from '../../../shared/ui/tabs/app-tabs.directives';
import {EMPTY_FACET_SELECTION} from '../../book/data/book-query-params';
import {LibraryService} from '../../book/service/library.service';
import {UserService} from '../../settings/user-management/user.service';
import {StatsCardComponent, type StatsCardEditing} from '../card/stats-card.component';
import {type StatsChartDefinition} from '../card/stats-chart-definition';
import {STATS_CONTEXT, type StatsContext, type StatsPageId} from '../card/stats-context';
import {type StatsScopeParams} from '../data/stats-query-keys';
import {LIBRARY_STATS_CHARTS} from '../registry/library-stats.registry';
import {READING_STATS_CHARTS} from '../registry/reading-stats.registry';
import {createStatsChartGrid} from './stats-grid';

interface StatsPageConfig {
  readonly titleKey: string;
  readonly documentTitleKey: string;
  readonly tabLabelKey: string;
  readonly preferencesKey: string;
  readonly charts: readonly StatsChartDefinition[];
}

const STATS_PAGES = {
  library: {
    titleKey: 'statsLibrary.main.title',
    documentTitleKey: 'statsLibrary.main.title',
    tabLabelKey: 'stats.tabs.library',
    preferencesKey: 'libraryStatsPreferences',
    charts: LIBRARY_STATS_CHARTS,
  },
  reading: {
    titleKey: 'statsUser.main.title',
    documentTitleKey: 'statsUser.main.titleBarTitle',
    tabLabelKey: 'stats.tabs.reading',
    preferencesKey: 'readingStatsPreferences',
    charts: READING_STATS_CHARTS,
  },
} as const satisfies Record<StatsPageId, StatsPageConfig>;

type LibraryChoice = number | 'all';

@Component({
  selector: 'app-stats-page',
  imports: [
    AppButtonComponent,
    AppMenuComponent,
    AppMenuContentDirective,
    AppMenuItemComponent,
    AppMenuSeparatorComponent,
    AppMenuTriggerDirective,
    AppPageHeaderComponent,
    AppSelectComponent,
    AppTabContentDirective,
    AppTabPanelDirective,
    AppTabsDirective,
    HeaderToolbarComponent,
    CdkDrag,
    CdkDragHandle,
    CdkDropList,
    CdkDropListGroup,
    LucideEllipsis,
    NgTemplateOutlet,
    StatsCardComponent,
    TranslocoPipe,
  ],
  providers: [{provide: STATS_CONTEXT, useExisting: forwardRef(() => StatsPageComponent)}],
  templateUrl: './stats-page.component.html',
  host: {class: 'contents'},
})
export class StatsPageComponent implements StatsContext {
  private readonly applicationRef = inject(ApplicationRef);
  private readonly injector = inject(Injector);
  private readonly liveAnnouncer = inject(LiveAnnouncer);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly currentUser = inject(UserService).currentUser;
  private readonly libraries = inject(LibraryService).libraries;
  private readonly cards = viewChildren(StatsCardComponent);
  private readonly configTrigger = viewChild.required<unknown, ElementRef<HTMLElement>>('configTrigger', {read: ElementRef});
  private readonly activeLang = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });
  private readonly queryParamMap = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly permittedTabs = computed<readonly StatsPageId[]>(() => {
    const permissions = this.currentUser()?.permissions;
    const tabs: StatsPageId[] = [];
    if (permissions?.admin || permissions?.canAccessUserStats) tabs.push('reading');
    if (permissions?.admin || permissions?.canAccessLibraryStats) tabs.push('library');
    return tabs;
  });

  protected readonly hasTabs = computed(() => this.permittedTabs().length > 1);

  protected readonly pageId = computed<StatsPageId>(() => {
    const permitted = this.permittedTabs();
    const requested = this.queryParamMap().get('tab');
    return permitted.find((tab) => tab === requested) ?? permitted.at(0) ?? 'library';
  });

  protected readonly config = computed(() => STATS_PAGES[this.pageId()]);

  private readonly timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  protected readonly selectedLibrary = signal<LibraryChoice>('all');
  readonly scope = computed<StatsScopeParams>(() => {
    const library = this.selectedLibrary();
    return {
      facets: library === 'all' ? EMPTY_FACET_SELECTION : {library: {include: [library.toString()], exclude: []}},
      tz: this.timeZone,
    };
  });

  protected readonly libraryOptions = computed<readonly SelectOption<LibraryChoice>[]>(() => {
    this.activeLang();
    return [
      {value: 'all', label: this.transloco.translate('statsLibrary.libraryFilter.allLibraries')},
      ...this.libraries().flatMap(({id, name}) => (id === undefined ? [] : [{value: id, label: name}])),
    ];
  });

  protected readonly grids = {
    library: createStatsChartGrid({
      preferencesKey: STATS_PAGES.library.preferencesKey,
      defaults: STATS_PAGES.library.charts,
    }),
    reading: createStatsChartGrid({
      preferencesKey: STATS_PAGES.reading.preferencesKey,
      defaults: STATS_PAGES.reading.charts,
    }),
  };

  protected readonly grid = computed(() => this.grids[this.pageId()]);

  protected readonly isEditing = signal(false);

  protected readonly editingById = computed(() => {
    const charts = this.grid().enabledCharts();
    return new Map<string, StatsCardEditing>(charts.map(({id}, index) => [id, {
      canMoveEarlier: index > 0,
      canMoveLater: index < charts.length - 1,
    }]));
  });

  protected readonly pageHeader = computed<PageHeader>(() => {
    this.activeLang();
    if (this.hasTabs()) {
      return {
        title: this.transloco.translate('stats.title'),
        tabs: this.permittedTabs().map((id) => ({
          id,
          label: this.transloco.translate(STATS_PAGES[id].tabLabelKey),
        })),
        selectedTabId: this.pageId(),
      };
    }
    const user = this.currentUser();
    return {title: this.transloco.translate(this.config().titleKey, {name: user ? user.name || user.username : ''})};
  });

  protected readonly chartDragStartDelay = {touch: 180, mouse: 0};

  constructor() {
    const pageTitle = inject(PageTitleService);
    effect(() => {
      this.activeLang();
      pageTitle.setPageTitle(this.transloco.translate(this.config().documentTitleKey));
    });
  }

  protected selectTab(tabId: string): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {tab: tabId},
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected dropChart(event: CdkDragDrop<unknown, unknown, StatsChartDefinition>): void {
    this.grid().reorder(event.item.data, event.container.id, event.currentIndex);
    // Fixes CDK putting the cards in their old positions before the drag+drop new position is reported and causing flicker
    this.applicationRef.tick();
  }

  protected moveChart(chartId: string, delta: -1 | 1): void {
    const grid = this.grid();
    grid.move(chartId, delta);
    const charts = grid.enabledCharts();
    const index = charts.findIndex(({id}) => id === chartId);
    void this.liveAnnouncer.announce(this.transloco.translate('stats.config.chartMoved', {
      name: this.transloco.translate<string>(charts[index].nameKey),
      position: index + 1,
      total: charts.length,
    }));
    this.restoreChartFocus(chartId, delta);
  }

  protected removeChart(chartId: string): void {
    const grid = this.grid();
    const chartIds = grid.enabledCharts().map(({id}) => id);
    const index = chartIds.indexOf(chartId);
    const nextChartId = chartIds[index + 1] ?? chartIds[index - 1];
    grid.remove(chartId);

    if (nextChartId) {
      this.restoreChartFocus(nextChartId);
    } else {
      this.restoreConfigFocus();
    }
  }

  protected finishEditing(): void {
    this.isEditing.set(false);
    this.restoreConfigFocus();
  }

  private restoreChartFocus(chartId: string, delta: -1 | 1 = -1): void {
    afterNextRender(
      () => this.cards().find((card) => card.definition().id === chartId)?.focusMove(delta),
      {injector: this.injector},
    );
  }

  private restoreConfigFocus(): void {
    afterNextRender(() => this.configTrigger().nativeElement.querySelector('button')?.focus(), {injector: this.injector});
  }
}
