import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { LucideChevronDown } from '@lucide/angular';

import { LayoutService } from '../layout.service';
import { SidebarSection } from '../navigation/nav-item.model';
import { AppSidebarItemRowComponent } from './app.sidebar-item-row.component';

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
    AppSidebarItemRowComponent,
    LucideChevronDown,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppSidebarSectionComponent {
  readonly layoutService = inject(LayoutService);

  readonly item = input.required<SidebarSection>();

  protected readonly hasItems = computed(() => this.item().items.length > 0);

  readonly expanded = computed(() => this.layoutService.isSidebarExpanded(this.item().id, true));

  readonly submenuVisible = computed(
    () => this.layoutService.desktopSidebarCollapsed() || this.expanded(),
  );

  toggleExpand(): void {
    this.layoutService.setSidebarExpanded(this.item().id, !this.expanded());
  }
}
