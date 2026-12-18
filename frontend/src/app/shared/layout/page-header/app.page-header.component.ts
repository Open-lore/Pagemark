import {
  afterRenderEffect,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChild,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  TemplateRef,
  viewChild,
} from '@angular/core';
import {CdkScrollable} from '@angular/cdk/scrolling';
import {NgTemplateOutlet} from '@angular/common';
import {TranslocoPipe} from '@jsverse/transloco';
import {cn} from '../../ui/cn';
import {AppTabListComponent} from '../../ui/tabs/app-tab-list.component';
import {AppPageHeaderBreadcrumbsComponent} from './app.page-header-breadcrumbs.component';
import {PageHeaderService, type PageHeader} from './page-header.service';
import {LayoutService} from '../layout.service';

@Component({
  selector: 'app-page-header',
  standalone: true,
  imports: [
    AppPageHeaderBreadcrumbsComponent,
    AppTabListComponent,
    NgTemplateOutlet,
    TranslocoPipe,
  ],
  templateUrl: './app.page-header.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {class: 'contents'},
})
export class AppPageHeaderComponent {
  private readonly layoutService = inject(LayoutService);
  private readonly pageHeaderService = inject(PageHeaderService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly scroller = inject(CdkScrollable, {optional: true})?.getElementRef().nativeElement;

  readonly isMobile = computed(() => !this.layoutService.isDesktop());
  private readonly stuck = signal(false);
  readonly isStuck = this.stuck.asReadonly();

  readonly pageHeader = input<PageHeader | null>(null);
  readonly inlineControls = input(false, {transform: booleanAttribute});
  readonly titleInTrail = input(false, {transform: booleanAttribute});
  readonly stuckHairline = input(true, {transform: booleanAttribute});
  readonly tabChange = output<string>();

  readonly leadMedia = contentChild<TemplateRef<unknown>>('pageHeaderLead');
  readonly meta = contentChild<TemplateRef<unknown>>('pageHeaderMeta');
  readonly breadcrumbs = computed(() => this.pageHeader()?.breadcrumbs ?? []);
  readonly trailTitle = computed(() => (this.titleInTrail() ? this.pageHeader()?.title : undefined));
  readonly hasTrail = computed(() => this.breadcrumbs().length > 0 || !!this.trailTitle());
  readonly hasTitleBlock = computed(
    () => !this.titleInTrail() && (!!this.pageHeader()?.title || !!this.leadMedia() || !!this.meta()),
  );
  readonly leadVariant = computed<'none' | 'trail' | 'title' | 'stacked'>(() => {
    const trail = this.hasTrail();
    const title = this.hasTitleBlock();
    if (trail && title) return 'stacked';
    if (trail) return 'trail';
    if (title) return 'title';
    return 'none';
  });
  private readonly splitLead = computed(() => this.isMobile() && !this.inlineControls());
  readonly leadInBar = computed(() => this.leadVariant() !== 'none' && !this.splitLead());
  readonly leadAboveBar = computed(() => this.leadVariant() !== 'none' && this.splitLead());
  readonly trailOwnRow = computed(() => this.leadInBar() && this.leadVariant() === 'stacked');
  readonly hasTabs = computed(() => (this.pageHeader()?.tabs?.length ?? 0) > 0);
  readonly barCollapsible = computed(() => !this.leadInBar() && !this.hasTabs());
  readonly activeTabId = computed(() => this.pageHeader()?.selectedTabId);

  readonly leadAboveClass = computed(() =>
    cn(
      'pt-4',
      this.leadVariant() === 'trail' && 'flex items-center',
      this.leadVariant() === 'stacked' && 'flex flex-col gap-0.5',
    ),
  );
  readonly leadPrincipalClass = computed(() =>
    cn(
      'grow-[999] basis-0',
      this.leadVariant() === 'trail' && 'flex min-h-9 items-center',
      this.inlineControls() ? 'min-w-0' : this.leadVariant() === 'trail' ? 'min-w-[14rem]' : 'min-w-[20rem]',
    ),
  );
  readonly rowClass = computed(() => {
    const collapseWhenEmpty = this.leadInBar() ? null : 'has-[>.app-page-header-controls:empty]:hidden';
    const hairline =
      !this.hasTabs() && this.stuck() && this.stuckHairline() &&
      'shadow-[0_1px_0_0_color-mix(in_srgb,var(--color-border)_70%,transparent)]';
    if (this.splitLead()) return cn('flex min-w-0 items-center py-2.5', collapseWhenEmpty, hairline);
    return cn(
      'flex flex-wrap gap-x-6 gap-y-4',
      this.trailOwnRow() ? 'items-start pt-0.5' : 'items-center pt-5 mobile-shell:pt-4',
      this.hasTabs() ? 'pb-2' : 'pb-5 mobile-shell:pb-4',
      collapseWhenEmpty,
      hairline,
    );
  });
  readonly stickyRegionClass = computed(() =>
    cn(
      'app-page-header-sticky-region top-0 z-30 bg-page -mx-4 px-4 mobile-shell:top-[var(--mobile-topbar-height)] md:-mx-8 md:px-8',
      !this.inlineControls() && 'sticky',
      this.leadAboveBar() && this.leadVariant() === 'trail' && '-mt-2',
      !this.hasTabs() && '-mb-4 md:-mb-6',
      this.barCollapsible() && 'has-[.app-page-header-controls:empty]:hidden',
    ),
  );

  private readonly leadRef = viewChild<ElementRef<HTMLElement>>('lead');
  private readonly stickyRegionRef = viewChild<ElementRef<HTMLElement>>('stickyRegion');
  private readonly stuckSentinelRef = viewChild<ElementRef<HTMLElement>>('stuckSentinel');

  constructor() {
    const handle = this.pageHeaderService.registerRenderedHeader(this.pageHeader);
    this.destroyRef.onDestroy(() => this.pageHeaderService.release(handle));

    let leadObserver: IntersectionObserver | null = null;
    let stuckObserver: IntersectionObserver | null = null;

    afterRenderEffect(() => {
      this.isMobile();
      const lead = this.leadRef()?.nativeElement;
      const sentinel = this.stuckSentinelRef()?.nativeElement;
      leadObserver?.disconnect();
      stuckObserver?.disconnect();

      if (typeof IntersectionObserver === 'undefined') {
        this.pageHeaderService.setLeadVisible(true);
        this.stuck.set(false);
        return;
      }

      const regionTop = this.stickyRegionRef() ? getComputedStyle(this.stickyRegionRef()!.nativeElement).top : '';
      const topbarOffset = /^\d+(\.\d+)?px$/.test(regionTop) ? regionTop : '0px';
      const rootMargin = `-${topbarOffset} 0px 0px 0px`;

      if (lead) {
        leadObserver = new IntersectionObserver(
          ([entry]) => this.pageHeaderService.setLeadVisible(entry.isIntersecting),
          {rootMargin},
        );
        leadObserver.observe(lead);
      } else {
        this.pageHeaderService.setLeadVisible(true);
      }

      if (sentinel) {
        stuckObserver = new IntersectionObserver(
          ([entry]) => this.stuck.set(!entry.isIntersecting),
          {rootMargin},
        );
        stuckObserver.observe(sentinel);
      } else {
        this.stuck.set(false);
      }
    });

    this.destroyRef.onDestroy(() => {
      leadObserver?.disconnect();
      stuckObserver?.disconnect();
    });

    let sizeObserver: ResizeObserver | null = null;
    afterRenderEffect(() => {
      this.isMobile();
      const pinned = !this.inlineControls();
      const region = this.stickyRegionRef()?.nativeElement;
      sizeObserver?.disconnect();
      if (!region || typeof ResizeObserver === 'undefined') return;
      const target = region.closest<HTMLElement>('.app-page') ?? region;
      const publish = () => {
        const top = parseFloat(getComputedStyle(region).top) || 0;
        target.style.setProperty('--page-stuck-offset', `${top + (pinned ? region.offsetHeight : 0)}px`);
      };
      sizeObserver = new ResizeObserver(publish);
      sizeObserver.observe(region, {box: 'border-box'});
      publish();
    });
    this.destroyRef.onDestroy(() => sizeObserver?.disconnect());
  }

  onSelectedTabChange(tabId: string | undefined): void {
    const header = this.pageHeader();
    if (!header || tabId === undefined || tabId === header.selectedTabId) return;
    this.tabChange.emit(tabId);
    if (this.scroller) {
      this.scroller.scrollTop = 0;
    }
    if (typeof window !== 'undefined' && window.scrollY > 0) {
      window.scrollTo(0, 0);
    }
  }
}
