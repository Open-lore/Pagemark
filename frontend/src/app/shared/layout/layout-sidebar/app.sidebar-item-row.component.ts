import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { CdkDragHandle } from '@angular/cdk/drag-drop';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { LucideChevronDown, LucideChevronUp, LucideEllipsisVertical, LucideGripVertical } from '@lucide/angular';

import { IconSelection, toIconSelection } from '../../icons/icon-selection';
import { IconDisplayComponent } from '../../components/icon-display/icon-display.component';
import { LayoutService } from '../layout.service';
import { SidebarNavLeaf } from './sidebar-layout';
import { LibraryShelfMenuComponent } from '../../../features/book/components/library-shelf-menu/library-shelf-menu.component';
import { AppButtonComponent } from '../../ui/button/app-button.component';
import { AppCheckboxComponent } from '../../ui/checkbox/app-checkbox.component';
import { AppMenuTriggerDirective } from '../../ui/menu/app-menu-trigger.directive';
import { AppTooltipDirective } from '../../ui/tooltip/app-tooltip.directive';
import { SIDEBAR_SMALL_ICON_BUTTON_CLASS } from './sidebar-styles';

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
    CdkDragHandle,
    RouterLink,
    LibraryShelfMenuComponent,
    AppButtonComponent,
    AppCheckboxComponent,
    AppMenuTriggerDirective,
    AppTooltipDirective,
    IconDisplayComponent,
    TranslocoPipe,
    LucideChevronDown,
    LucideChevronUp,
    LucideEllipsisVertical,
    LucideGripVertical,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppSidebarItemRowComponent {
  readonly layoutService = inject(LayoutService);
  private readonly injector = inject(Injector);
  readonly item = input.required<SidebarNavLeaf>();
  readonly canMoveUp = input(false);
  readonly canMoveDown = input(false);
  readonly toggleHidden = output<void>();
  readonly move = output<-1 | 1>();

  protected readonly rowLinkClass =
    'flex min-h-8 w-full min-w-0 cursor-pointer items-center text-inherit outline-none ' +
    'group-data-[active]/row:text-primary-text pointer-coarse:min-h-11';
  protected readonly moveButtonClass = SIDEBAR_SMALL_ICON_BUTTON_CLASS;

  readonly menuOpen = signal(false);

  private readonly labelText = viewChild<ElementRef<HTMLElement>>('labelText');
  private readonly checkbox = viewChild(AppCheckboxComponent);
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

  protected moveBy(step: -1 | 1, event: MouseEvent): void {
    const moveButton = event.currentTarget;
    this.move.emit(step);
    afterNextRender(() => {
      this.checkbox()?.focus();
      if (moveButton instanceof HTMLButtonElement) moveButton.focus();
    }, { injector: this.injector });
  }

  markContextMenuOpen(): void {
    this.menuOpen.set(true);
  }

  closeContextMenu(): void {
    this.menuOpen.set(false);
  }
}
