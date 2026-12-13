import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { LucideEllipsisVertical } from '@lucide/angular';

import { IconSelection, toIconSelection } from '../../icons/icon-selection';
import { IconDisplayComponent } from '../../components/icon-display/icon-display.component';
import { LayoutService } from '../layout.service';
import { SidebarLeaf } from '../navigation/nav-item.model';
import { LibraryShelfMenuComponent } from '../../../features/book/components/library-shelf-menu/library-shelf-menu.component';
import { AppMenuTriggerDirective } from '../../ui/menu/app-menu-trigger.directive';
import { AppTooltipDirective } from '../../ui/tooltip/app-tooltip.directive';

function formatCompactCount(count: number | undefined): string {
  if (!count) return '';
  if (count >= 1000) return `${Math.floor(count / 100) / 10}K`;
  return count.toString();
}

@Component({
  // eslint-disable-next-line @angular-eslint/component-selector -- SAFETY: attribute selector so the row renders into its host <li> inside a <ul>.
  selector: '[appSidebarItemRow]',
  host: {
    class: 'block w-full list-none',
  },
  templateUrl: './app.sidebar-item-row.component.html',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    LibraryShelfMenuComponent,
    AppMenuTriggerDirective,
    AppTooltipDirective,
    IconDisplayComponent,
    TranslocoPipe,
    LucideEllipsisVertical,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppSidebarItemRowComponent {
  readonly layoutService = inject(LayoutService);
  readonly item = input.required<SidebarLeaf>();

  protected readonly rowLinkClass =
    'flex min-h-8 w-full min-w-0 cursor-pointer items-center text-inherit outline-none ' +
    'group-data-[active]/row:text-primary-text pointer-coarse:min-h-11';

  readonly menuOpen = signal(false);

  private readonly labelText = viewChild<ElementRef<HTMLElement>>('labelText');
  protected readonly linkTitle = signal<string | null>(null);

  readonly isRouteActive = computed(() => {
    const route = this.item().routerLink?.[0];
    if (!route) return false;
    return this.layoutService.currentPath() === route;
  });

  readonly iconSelection = computed<IconSelection | null>(() => {
    const item = this.item();
    if (!item.icon) return null;
    return toIconSelection(item.icon, item.iconType);
  });

  readonly formattedCount = computed(() => formatCompactCount(this.item().bookCount));

  protected updateLinkTitle(): void {
    const label = this.labelText()?.nativeElement;
    const truncated = !!label && label.scrollWidth > label.clientWidth;
    this.linkTitle.set(truncated && !this.layoutService.desktopSidebarCollapsed() ? this.item().label : null);
  }

  markContextMenuOpen(): void {
    this.menuOpen.set(true);
  }

  closeContextMenu(): void {
    this.menuOpen.set(false);
  }
}
