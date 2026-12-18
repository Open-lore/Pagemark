import {Component, computed, effect, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {MessageService} from '@openng/optimus-ui/api';
import {Button} from '@openng/optimus-ui/button';
import {Checkbox} from '@openng/optimus-ui/checkbox';
import {Select} from '@openng/optimus-ui/select';
import {injectQuery} from '@tanstack/angular-query';
import {injectHiddenProviderFieldKeys} from '../../../book/browse/book-browse-fields';
import {bookSortOptions} from '../../../book/browse/book-browse-sort';
import {EMPTY_FACET_SELECTION} from '../../../book/data/book-query-params';
import {BookQueryService} from '../../../book/data/book-query.service';
import {ShelfQueryService} from '../../../shelf/data/shelf-query.service';
import {LibraryService} from '../../../book/service/library.service';
import {
  DashboardConfig,
  dashboardConfigOrDefault,
  DEFAULT_DASHBOARD_CONFIG,
  ScrollerConfig,
  ScrollerType,
} from '../../../dashboard/models/dashboard-config.model';
import {DASHBOARD_ROW_TYPES, dashboardRowType} from '../../../dashboard/dashboard-rows';
import {MagicShelfService} from '../../../magic-shelf/service/magic-shelf.service';
import {UserService} from '../../user-management/user.service';
import {TranslocoDirective, TranslocoService} from '@jsverse/transloco';

@Component({
  selector: 'app-dashboard-preferences',
  standalone: true,
  imports: [
    FormsModule,
    Button,
    Checkbox,
    Select,
    TranslocoDirective
  ],
  templateUrl: './dashboard-preferences.component.html',
  styleUrls: ['./dashboard-preferences.component.scss']
})
export class DashboardPreferencesComponent {
  private readonly userService = inject(UserService);
  private readonly messageService = inject(MessageService);
  private readonly magicShelfService = inject(MagicShelfService);
  private readonly libraryService = inject(LibraryService);
  private readonly shelfQuery = inject(ShelfQueryService);
  private readonly bookQuery = inject(BookQueryService);
  private readonly translocoService = inject(TranslocoService);
  private readonly shelvesQuery = injectQuery(() => this.shelfQuery.shelves());
  private readonly hiddenProviderFields = injectHiddenProviderFieldKeys();
  private readonly sortTokensQuery = injectQuery(() =>
    this.bookQuery.facetIndex({facets: EMPTY_FACET_SELECTION}));
  private readonly sortOptions = computed(() =>
    bookSortOptions(this.sortTokensQuery.data()?.sortTokens ?? [], this.hiddenProviderFields()));
  private readonly activeLanguage = toSignal(this.translocoService.langChanges$, {
    initialValue: this.translocoService.getActiveLang()
  });

  config: DashboardConfig = this.savedConfig();

  readonly availableScrollerTypes = computed(() => {
    this.activeLanguage(); // Trigger on language change
    return DASHBOARD_ROW_TYPES.map(rowType => ({label: this.translocoService.translate(rowType.titleKey), value: rowType.type}));
  });

  readonly sortFieldOptions = computed(() => {
    this.activeLanguage();
    return this.sortOptions().map(option => ({label: this.translocoService.translate(option.labelKey), value: option.id}));
  });

  readonly sortDirectionOptions = computed(() => {
    this.activeLanguage();
    const t = (key: string) => this.translocoService.translate(`settingsView.dashboardScrollers.${key}`);
    return [
      {label: t('sortDirections.asc'), value: 'asc'},
      {label: t('sortDirections.desc'), value: 'desc'}
    ];
  });

  readonly entityFields = computed(() => ({
    libraryId: {
      labelKey: 'scrollerTypes.library',
      placeholderKey: 'selectLibrary',
      options: this.libraryService.libraries().flatMap(library =>
        library.id == null ? [] : [{label: library.name, value: library.id}]),
    },
    shelfId: {
      labelKey: 'scrollerTypes.shelf',
      placeholderKey: 'selectShelf',
      options: (this.shelvesQuery.data() ?? []).map(shelf => ({label: shelf.name, value: shelf.id})),
    },
    magicShelfId: {
      labelKey: 'scrollerTypes.magicShelf',
      placeholderKey: 'selectMagicShelf',
      options: this.magicShelfService.shelves().map(shelf => ({label: shelf.name, value: shelf.id!})),
    },
  }));

  constructor() {
    effect(() => {
      this.config = this.savedConfig();
    });
  }

  entityFieldOf(type: ScrollerType) {
    return dashboardRowType(type)?.entity?.field ?? null;
  }

  addScroller(): void {
    const newId = (Math.max(...this.config.scrollers.map((s: ScrollerConfig) => parseInt(s.id)), 0) + 1).toString();
    this.config.scrollers.push({
      id: newId,
      type: ScrollerType.LATEST_ADDED,
      enabled: true,
      order: this.config.scrollers.length + 1
    });
  }

  removeScroller(index: number): void {
    if (this.config.scrollers.length <= 1) {
      return;
    }
    this.config.scrollers.splice(index, 1);
    this.updateOrder();
  }

  onScrollerTypeChange(scroller: ScrollerConfig): void {
    delete scroller.libraryId;
    delete scroller.shelfId;
    delete scroller.magicShelfId;
    if (!this.entityFieldOf(scroller.type)) {
      delete scroller.sortField;
      delete scroller.sortDirection;
    }
  }

  moveUp(index: number): void {
    if (index > 0) {
      [this.config.scrollers[index], this.config.scrollers[index - 1]] =
        [this.config.scrollers[index - 1], this.config.scrollers[index]];
      this.updateOrder();
    }
  }

  moveDown(index: number): void {
    if (index < this.config.scrollers.length - 1) {
      [this.config.scrollers[index], this.config.scrollers[index + 1]] =
        [this.config.scrollers[index + 1], this.config.scrollers[index]];
      this.updateOrder();
    }
  }

  private updateOrder(): void {
    this.config.scrollers.forEach((scroller, index) => {
      scroller.order = index + 1;
    });
  }

  save(): void {
    this.saveConfig(this.config);
    this.messageService.add({
      severity: 'success',
      summary: this.translocoService.translate('settingsView.dashboardScrollers.saveSuccess'),
      detail: this.translocoService.translate('settingsView.dashboardScrollers.saveSuccessDetail'),
      life: 1500,
    });
  }

  resetToDefault(): void {
    this.saveConfig(DEFAULT_DASHBOARD_CONFIG);
  }

  private savedConfig(): DashboardConfig {
    return structuredClone(dashboardConfigOrDefault(this.userService.currentUser()?.userSettings.dashboardConfig));
  }

  private saveConfig(config: DashboardConfig): void {
    const user = this.userService.currentUser();
    if (user) {
      this.userService.updateUserSetting(user.id, 'dashboardConfig', structuredClone(config));
    }
  }
}
