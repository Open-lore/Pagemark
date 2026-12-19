import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  model,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { Tab as NgTab, TabList } from '@angular/aria/tabs';
import { LucideChevronLeft, LucideChevronRight, LucideDynamicIcon, type LucideIconData } from '@lucide/angular';
import { AppSelectComponent } from '../select/app-select.component';
import { type SelectOption } from '../select/app-select.options';
import { cn } from '../cn';
import { AppControlTransitionDirective } from '../control.styles';
import {
  appTabsListVariants,
  appTabsRootVariants,
  appTabVariants,
  type TabsCollapse,
  type TabsPlacement,
  type TabsSize,
  type TabsVariant,
} from './app-tabs.variants';

export interface TabItem {
  id: string;
  label: string;
  icon?: LucideIconData;
}

const TAB_ICON_SIZE_CLASS: Record<TabsSize, string> = {
  sm: 'size-3.5',
  md: 'size-4',
  lg: 'size-4',
};

const COLLAPSE_HYSTERESIS = 8;

@Component({
  selector: 'app-tab-list',
  imports: [
    TabList,
    NgTab,
    AppSelectComponent,
    LucideDynamicIcon,
    LucideChevronLeft,
    LucideChevronRight,
    AppControlTransitionDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'hostClass()' },
  template: `
    @if (tabs().length) {
      @if (collapsed()) {
        <app-select
          class="block w-full"
          [options]="collapsedOptions()"
          [value]="activeTabId() ?? null"
          (valueChange)="selectTab($event)"
          [ariaLabel]="ariaLabel()" />
      }
      <div
        #row
        data-tabs-row
        [class]="rowClass()"
        (scroll)="updateScrollState()"
        [attr.aria-hidden]="collapsed() ? 'true' : null"
        [attr.inert]="collapsed() ? '' : null">
        <div [class]="rootClass()">
          <div
            #tabList
            ngTabList
            [class]="listClass()"
            [selectedTab]="activeTabId()"
            (selectedTabChange)="selectTab($event)"
            [attr.aria-label]="ariaLabel()">
            <span
              aria-hidden="true"
              [class]="indicatorClass()"
              [style.transform]="'translateX(' + indicatorLeft() + 'px)'"
              [style.width.px]="indicatorWidth()"></span>
            @for (tab of tabs(); track tab.id) {
              <button appControlTransition ngTab type="button" [value]="tab.id" [class]="tabClass()">
                @if (tab.icon; as tabIcon) {
                  <svg [lucideIcon]="tabIcon" [class]="tabIconClass()" aria-hidden="true"></svg>
                }
                <span class="leading-5">{{ tab.label }}</span>
              </button>
            }
          </div>
        </div>
      </div>
      @if (canScrollBack()) {
        <button
          type="button"
          tabindex="-1"
          aria-hidden="true"
          class="left-0"
          [class]="scrollArrowClass"
          (mousedown)="$event.preventDefault()"
          (click)="scrollTabs(-1)">
          <svg lucideChevronLeft aria-hidden="true" strokeWidth="1.75" class="size-5"></svg>
        </button>
      }
      @if (canScrollForward()) {
        <button
          type="button"
          tabindex="-1"
          aria-hidden="true"
          class="right-0"
          [class]="scrollArrowClass"
          (mousedown)="$event.preventDefault()"
          (click)="scrollTabs(1)">
          <svg lucideChevronRight aria-hidden="true" strokeWidth="1.75" class="size-5"></svg>
        </button>
      }
    }
  `,
})
export class AppTabListComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  readonly tabs = input.required<readonly TabItem[]>();
  readonly variant = input<TabsVariant>('underline');
  readonly size = input<TabsSize>('md');
  readonly placement = input<TabsPlacement>('inline');
  readonly collapse = input<TabsCollapse>('auto');
  readonly ariaLabel = input.required<string>();
  readonly selectedTabId = model<string | undefined>(undefined);

  private readonly tabDirectives = viewChildren(NgTab);
  private readonly tabListRef = viewChild<unknown, ElementRef<HTMLElement>>('tabList', { read: ElementRef });
  private readonly rowRef = viewChild<ElementRef<HTMLElement>>('row');

  protected readonly activeTabId = computed(() => this.resolveTabId(this.selectedTabId()));
  protected readonly collapsedOptions = computed<SelectOption<string>[]>(() =>
    this.tabs().map((tab) => ({ label: tab.label, value: tab.id })),
  );
  protected readonly collapsed = signal(false);
  protected readonly canScrollBack = signal(false);
  protected readonly canScrollForward = signal(false);
  protected readonly scrollArrowClass =
    'absolute inset-y-0 z-20 flex w-8 items-center justify-center bg-page text-text-secondary transition-colors ' +
    'hover:text-text-strong pointer-coarse:hidden';
  protected readonly indicatorLeft = signal(0);
  protected readonly indicatorWidth = signal(0);
  private readonly indicatorReady = signal(false);

  protected readonly hostClass = computed(() =>
    cn(
      'relative block min-w-0',
      this.collapse() === 'scroll' && this.variant() === 'underline' && 'border-b border-border/70',
    ),
  );
  protected readonly rowClass = computed(() => {
    if (this.collapsed()) {
      return 'pointer-events-none invisible absolute left-0 top-0 w-max max-w-full overflow-hidden';
    }
    if (this.collapse() === 'scroll') {
      return cn(
        'block scroll-px-24 overflow-x-auto overflow-y-hidden motion-safe:scroll-smooth pointer-coarse:scroll-px-16',
        '[-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        this.canScrollBack() &&
          'mask-l-from-[calc(100%-6rem)] mask-l-to-[calc(100%-2rem)] pointer-coarse:mask-l-from-[calc(100%-4rem)] pointer-coarse:mask-l-to-100%',
        this.canScrollForward() &&
          'mask-r-from-[calc(100%-6rem)] mask-r-to-[calc(100%-2rem)] pointer-coarse:mask-r-from-[calc(100%-4rem)] pointer-coarse:mask-r-to-100%',
      );
    }
    return 'block';
  });
  protected readonly rootClass = computed(() => appTabsRootVariants({ placement: this.placement() }));
  protected readonly listClass = computed(() =>
    cn(
      appTabsListVariants({ variant: this.variant(), placement: this.placement() }),
      this.collapse() === 'scroll' && 'border-b-0',
    ),
  );
  protected readonly tabClass = computed(() => appTabVariants({ variant: this.variant(), size: this.size() }));
  protected readonly tabIconClass = computed(() => cn('shrink-0 leading-none', TAB_ICON_SIZE_CLASS[this.size()]));
  protected readonly indicatorClass = computed(() => {
    const animated = this.indicatorReady() && 'transition-[transform,width] duration-200 ease-out';
    return this.variant() === 'segmented'
      ? cn(
          'pointer-events-none absolute inset-y-1 left-0 z-0 rounded-md border border-primary/15 ' +
            'bg-primary/10 shadow-control dark:border-primary/30',
          animated,
        )
      : cn('pointer-events-none absolute bottom-0 left-0 h-0.5 rounded-t-xs bg-primary', animated);
  });

  constructor() {
    let resizeObserver: ResizeObserver | null = null;

    afterRenderEffect({
      earlyRead: () => {
        this.tabs();
        this.variant();
        this.size();
        this.placement();
        this.collapse();
        this.activeTabId();
        this.measureLayout();

        if (typeof ResizeObserver === 'undefined') return;
        resizeObserver ??= new ResizeObserver(() => this.measureLayout());
        resizeObserver.disconnect();
        resizeObserver.observe(this.host.nativeElement);
        for (const tab of this.tabDirectives()) {
          resizeObserver.observe(tab.element);
        }
      },
    });

    this.destroyRef.onDestroy(() => resizeObserver?.disconnect());

    afterRenderEffect(() => {
      const activeId = this.activeTabId();
      if (this.collapse() !== 'scroll') return;
      const row = this.rowRef()?.nativeElement;
      if (!row || row.scrollWidth <= row.clientWidth) return;
      const active = this.tabDirectives().find((tab) => tab.value() === activeId);
      active?.element.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    });
  }

  protected selectTab(value: string | null | undefined): void {
    this.selectedTabId.set(this.resolveTabId(value ?? undefined));
  }

  protected scrollTabs(direction: -1 | 1): void {
    const row = this.rowRef()?.nativeElement;
    if (!row) return;
    const padding = parseFloat(getComputedStyle(row).scrollPaddingLeft) || 0;
    const view = row.getBoundingClientRect();
    const start = view.left + padding;
    const end = view.right - padding;
    const tabs = this.tabDirectives().map((tab) => ({ element: tab.element, rect: tab.element.getBoundingClientRect() }));
    const target =
      direction > 0
        ? tabs.find(({ rect }) => rect.right > end + 1 && rect.left > start + 1)
        : [...tabs].reverse().find(({ rect }) => rect.left < start - 1 && rect.right < end - 1);
    target?.element.scrollIntoView({ inline: direction > 0 ? 'start' : 'end', block: 'nearest' });
  }

  protected updateScrollState(): void {
    const row = this.rowRef()?.nativeElement;
    if (!row || this.collapse() !== 'scroll') {
      this.canScrollBack.set(false);
      this.canScrollForward.set(false);
      return;
    }
    this.canScrollBack.set(row.scrollLeft > 1);
    this.canScrollForward.set(row.scrollWidth - row.clientWidth - row.scrollLeft > 1);
  }

  private measureLayout(): void {
    this.measure();
    this.measureFit();
    this.updateScrollState();
  }

  private measureFit(): void {
    const mode = this.collapse();
    if (mode !== 'auto') {
      this.collapsed.set(mode === 'always');
      return;
    }
    const list = this.tabListRef()?.nativeElement;
    if (!list) return;
    const available = this.host.nativeElement.clientWidth;
    const content = list.scrollWidth;
    const collapsed = untracked(this.collapsed);
    if (!collapsed) {
      if (content > available + 1) this.collapsed.set(true);
    } else if (content <= available - COLLAPSE_HYSTERESIS) {
      this.collapsed.set(false);
    }
  }

  private measure(): void {
    const active = this.tabDirectives().find((tab) => tab.value() === this.activeTabId());
    if (!active) return;
    this.indicatorLeft.set(active.element.offsetLeft);
    this.indicatorWidth.set(active.element.offsetWidth);
    if (!this.indicatorReady() && typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(() => this.indicatorReady.set(true));
    }
  }

  private resolveTabId(value: string | undefined): string | undefined {
    const tabs = this.tabs();
    return tabs.some((tab) => tab.id === value) ? value : tabs[0]?.id;
  }
}
