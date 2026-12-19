import { CdkDrag, type CdkDragDrop, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  LucideChevronDown,
  LucideDynamicIcon,
  LucideEllipsis,
  LucideListOrdered,
  LucidePlus,
  type LucideIconData,
} from '@lucide/angular';

import { browseSortDirectionIcon } from '../../browse/sort';
import { AppButtonComponent } from '../../ui/button/app-button.component';
import { AppMenuComponent } from '../../ui/menu/app-menu.component';
import { AppMenuContentDirective } from '../../ui/menu/app-menu-content.directive';
import { AppMenuRadioComponent } from '../../ui/menu/app-menu-radio.component';
import { AppMenuRadioGroupComponent } from '../../ui/menu/app-menu-radio-group.component';
import { AppMenuSectionComponent } from '../../ui/menu/app-menu-section.component';
import { AppMenuTriggerDirective } from '../../ui/menu/app-menu-trigger.directive';
import { LayoutService } from '../layout.service';
import { AppSidebarItemRowComponent } from './app.sidebar-item-row.component';
import { SIDEBAR_GROUP_SORTS, SidebarGroupSort, type SidebarNavSection } from './sidebar-layout';
import { SIDEBAR_SMALL_ICON_BUTTON_CLASS } from './sidebar-styles';

const SORT_OPTIONS: Record<SidebarGroupSort, { labelKey: string; icon: LucideIconData }> = {
  nameAsc: { labelKey: 'layout.menu.sortNameAsc', icon: browseSortDirectionIcon('alphabetical', 'asc') },
  nameDesc: { labelKey: 'layout.menu.sortNameDesc', icon: browseSortDirectionIcon('alphabetical', 'desc') },
  creationAsc: { labelKey: 'layout.menu.sortCreationAsc', icon: browseSortDirectionIcon('calendar', 'asc') },
  creationDesc: { labelKey: 'layout.menu.sortCreationDesc', icon: browseSortDirectionIcon('calendar', 'desc') },
  manual: { labelKey: 'layout.menu.sortManual', icon: LucideListOrdered.icon },
};

@Component({
  // eslint-disable-next-line @angular-eslint/component-selector -- SAFETY: attribute selector so the section renders into its host <li> inside a <ul>.
  selector: '[appSidebarSection]',
  host: {
    class:
      'group/section mb-5 block transition-[margin] duration-200 ease-out last:mb-0 ' +
      'data-[minimised]:not-last:mb-2 group-data-[collapsed]/sidebar:mb-0 ' +
      'motion-reduce:transition-none group-data-[collapsed]/sidebar:not-data-[has-items]:hidden mobile-shell:mb-3.5',
    '[attr.data-minimised]': 'submenuVisible() ? null : ""',
    '[attr.data-has-items]': 'hasItems() ? "" : null',
  },
  templateUrl: './app.sidebar-section.component.html',
  imports: [
    AppButtonComponent,
    AppMenuComponent,
    AppMenuContentDirective,
    AppMenuRadioComponent,
    AppMenuRadioGroupComponent,
    AppMenuSectionComponent,
    AppMenuTriggerDirective,
    AppSidebarItemRowComponent,
    CdkDrag,
    CdkDropList,
    LucideChevronDown,
    LucideDynamicIcon,
    LucideEllipsis,
    LucidePlus,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppSidebarSectionComponent {
  readonly layoutService = inject(LayoutService);

  readonly item = input.required<SidebarNavSection>();
  readonly toggleItemHidden = output<string>();
  readonly sortChange = output<{ sort: SidebarGroupSort; order: string[] }>();

  protected readonly sortChoices = SIDEBAR_GROUP_SORTS;
  protected readonly sortOptions = SORT_OPTIONS;
  protected readonly iconButtonClass = SIDEBAR_SMALL_ICON_BUTTON_CLASS;

  protected readonly hasItems = computed(() => this.item().items.length > 0);
  protected readonly collapsible = computed(() => this.hasItems() || this.item().more.length > 0);

  readonly expanded = computed(() => this.layoutService.isSidebarExpanded(this.item().id, true));

  readonly submenuVisible = computed(
    () => this.layoutService.sidebarEditing() || this.layoutService.desktopSidebarCollapsed() || this.expanded(),
  );

  protected readonly moreExpanded = computed(() =>
    this.layoutService.isSidebarExpanded(`${this.item().id}:more`, false),
  );

  toggleExpand(): void {
    this.layoutService.setSidebarExpanded(this.item().id, !this.expanded());
  }

  protected toggleMore(): void {
    this.layoutService.setSidebarExpanded(`${this.item().id}:more`, !this.moreExpanded());
  }

  protected changeSort(sort: SidebarGroupSort): void {
    this.sortChange.emit({ sort, order: this.item().items.map((child) => child.id) });
  }

  protected onDrop(event: CdkDragDrop<unknown>): void {
    if (event.isPointerOverContainer) {
      this.moveItem(event.previousIndex, event.currentIndex);
    }
  }

  protected moveItem(from: number, to: number): void {
    if (from === to) {
      return;
    }
    const order = this.item().items.map((child) => child.id);
    moveItemInArray(order, from, to);
    this.sortChange.emit({ sort: 'manual', order });
  }
}
