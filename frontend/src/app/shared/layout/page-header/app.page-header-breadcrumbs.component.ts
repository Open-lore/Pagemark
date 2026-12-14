import {ChangeDetectionStrategy, Component, computed, inject, input} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {Router, RouterLink} from '@angular/router';
import {TranslocoPipe} from '@jsverse/transloco';
import {LucideEllipsis} from '@lucide/angular';
import {AppMenuComponent} from '../../ui/menu/app-menu.component';
import {AppMenuItemComponent} from '../../ui/menu/app-menu-item.component';
import {AppMenuTriggerDirective} from '../../ui/menu/app-menu-trigger.directive';
import {AppButtonComponent} from '../../ui/button/app-button.component';
import {PageHeaderBreadcrumb} from './page-header.service';

const COLLAPSE_AFTER_ITEMS = 3;

@Component({
  selector: 'app-page-header-breadcrumbs',
  standalone: true,
  imports: [
    AppButtonComponent,
    AppMenuComponent,
    AppMenuItemComponent,
    AppMenuTriggerDirective,
    LucideEllipsis,
    NgTemplateOutlet,
    RouterLink,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {class: 'contents'},
  template: `
    @if (trail().length) {
    <nav
      class="flex min-w-0 items-center gap-1.5"
      [attr.aria-label]="'layout.pageHeader.breadcrumbAriaLabel' | transloco"
    >
      <ol class="m-0 -ml-1 grid min-w-0 list-none auto-cols-[minmax(0,max-content)] grid-flow-col items-center gap-1.5 overflow-x-clip p-0 text-sm font-medium text-text-secondary">
        @if (leadingBreadcrumb(); as breadcrumb) {
          <li class="inline-flex min-w-0 items-center">
            <ng-container [ngTemplateOutlet]="breadcrumbTpl" [ngTemplateOutletContext]="{breadcrumb, last: false}" />
          </li>
          <ng-container [ngTemplateOutlet]="separatorTpl" />
          <li class="inline-flex items-center">
            <app-button
              class="-my-0.5"
              iconOnly
              variant="ghost"
              size="sm"
              styleClass="h-7 w-7 pointer-coarse:h-7 pointer-coarse:w-7 before:absolute before:-inset-x-1.5 before:-inset-y-2 before:content-['']"
              [ariaLabel]="'layout.pageHeader.moreBreadcrumbs' | transloco"
              ariaHasPopup="menu"
              [ariaExpanded]="hiddenBreadcrumbMenu.isOpen() ? 'true' : 'false'"
              [appMenuTriggerFor]="hiddenBreadcrumbMenu">
              <svg lucideEllipsis></svg>
            </app-button>
            <app-menu #hiddenBreadcrumbMenu [ariaLabel]="'layout.pageHeader.moreBreadcrumbs' | transloco">
              @for (hidden of hiddenBreadcrumbs(); track breadcrumbKey(hidden)) {
                <app-menu-item [value]="breadcrumbKey(hidden)" [disabled]="!hidden.commands?.length" (selected)="navigate(hidden)">
                  {{ hidden.label }}
                </app-menu-item>
              }
            </app-menu>
          </li>
          <ng-container [ngTemplateOutlet]="separatorTpl" />
        }
        @for (breadcrumb of trailingBreadcrumbs(); track breadcrumbKey(breadcrumb)) {
          <li class="inline-flex min-w-0 items-center">
            <ng-container [ngTemplateOutlet]="breadcrumbTpl" [ngTemplateOutletContext]="{breadcrumb, last: $last && !!current()}" />
          </li>
          @if (!$last) {
            <ng-container [ngTemplateOutlet]="separatorTpl" />
          }
        }
      </ol>
      @if (current() && count(); as shownCount) {
        <span class="shrink-0 text-sm font-medium tabular-nums text-text-secondary">{{ shownCount }}</span>
      }
    </nav>
    }

    <ng-template #breadcrumbTpl let-breadcrumb="breadcrumb" let-last="last">
      @if (breadcrumb.commands?.length && !last) {
        <a
          class="inline-flex min-h-6 min-w-0 items-center rounded px-1 text-inherit transition-colors duration-150 hover:bg-text/8 hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          [class]="mobile() ? touchTargetClass : ''"
          [routerLink]="routeCommands(breadcrumb)"
          [queryParamsHandling]="breadcrumb.queryParamsHandling"
        >
          <span class="truncate">{{ breadcrumb.label }}</span>
        </a>
      } @else if (last) {
        <h1 class="m-0 inline-flex min-h-6 min-w-0 items-center overflow-hidden rounded px-1 text-sm text-text" aria-current="page">
          <span class="truncate">{{ breadcrumb.label }}</span>
        </h1>
      } @else {
        <span class="inline-flex min-h-6 min-w-0 items-center overflow-hidden rounded px-1">
          <span class="truncate">{{ breadcrumb.label }}</span>
        </span>
      }
    </ng-template>

    <ng-template #separatorTpl>
      <li class="select-none text-text-secondary/70" role="presentation" aria-hidden="true">/</li>
    </ng-template>
  `,
})
export class AppPageHeaderBreadcrumbsComponent {
  private readonly router = inject(Router);
  readonly breadcrumbs = input.required<readonly PageHeaderBreadcrumb[]>();
  readonly mobile = input(false);
  readonly current = input<string>();
  readonly count = input<string>();
  readonly touchTargetClass = "relative after:absolute after:inset-x-0 after:-inset-y-3 after:content-['']";

  readonly trail = computed<readonly PageHeaderBreadcrumb[]>(() => {
    const current = this.current();
    return current ? [...this.breadcrumbs(), {label: current}] : this.breadcrumbs();
  });
  readonly shouldCollapse = computed(() => this.trail().length > COLLAPSE_AFTER_ITEMS);
  readonly leadingBreadcrumb = computed(() => (this.shouldCollapse() ? this.trail()[0] : null));
  readonly hiddenBreadcrumbs = computed(() => (this.shouldCollapse() ? this.trail().slice(1, -2) : []));
  readonly trailingBreadcrumbs = computed(() => (this.shouldCollapse() ? this.trail().slice(-2) : this.trail()));

  navigate(breadcrumb: PageHeaderBreadcrumb): void {
    if (breadcrumb.commands?.length) {
      this.router.navigate([...breadcrumb.commands], {
        queryParamsHandling: breadcrumb.queryParamsHandling,
      });
    }
  }

  routeCommands(breadcrumb: PageHeaderBreadcrumb): unknown[] {
    return [...(breadcrumb.commands ?? [])];
  }

  breadcrumbKey(breadcrumb: PageHeaderBreadcrumb): string {
    const commands = breadcrumb.commands?.map(command => String(command)).join('/') ?? '';
    return `${commands}|${breadcrumb.label}`;
  }
}
