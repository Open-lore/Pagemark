import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, inject, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { LocalStorageService } from '../service/local-storage.service';

export const SIDEBAR_MIN_WIDTH = 175;
export const SIDEBAR_MAX_WIDTH = 400;
const SIDEBAR_DEFAULT_WIDTH = 240;
const SIDEBAR_EXPANDED_STATE_KEY = 'sidebarExpandedState';
export const MOBILE_SHELL_ACTIVE_PROPERTY = '--mobile-shell-active';

function readBooleanRecord(storage: LocalStorageService, key: string): Record<string, boolean> {
  const stored = storage.get<unknown>(key);
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(stored).flatMap(([k, v]) =>
      typeof v === 'boolean' ? [[k, v] as const] : []
    )
  );
}

@Service()
export class LayoutService {
  private readonly document = inject(DOCUMENT);
  private readonly localStorage = inject(LocalStorageService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly currentPath = signal(this.router.url.split('?')[0]);
  readonly mobileDrawerOpen = signal(false);
  readonly sidebarCollapsed = signal(this.localStorage.get<boolean>('sidebarCollapsed') ?? false);
  readonly sidebarWidth = signal(this.clampSidebarWidth(this.localStorage.get<number>('sidebarWidth') ?? SIDEBAR_DEFAULT_WIDTH));
  readonly isDesktop = signal(this.computeIsDesktop());
  readonly sidebarEditing = signal(false);
  readonly desktopSidebarCollapsed = computed(
    () => this.isDesktop() && this.sidebarCollapsed() && !this.sidebarEditing(),
  );
  readonly sidebarExpandedState = signal<Readonly<Record<string, boolean>>>(
    readBooleanRecord(this.localStorage, SIDEBAR_EXPANDED_STATE_KEY)
  );

  constructor() {
    this.document.defaultView?.addEventListener('resize', this.onResize);
    this.destroyRef.onDestroy(() => {
      this.document.defaultView?.removeEventListener('resize', this.onResize);
    });

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((event) => {
        this.currentPath.set(event.urlAfterRedirects.split('?')[0]);
      });
  }

  openMobileSidebar(): void {
    this.mobileDrawerOpen.set(true);
  }

  toggleSidebarCollapsed(): void {
    const collapsed = !this.sidebarCollapsed();
    this.sidebarCollapsed.set(collapsed);
    this.localStorage.set('sidebarCollapsed', collapsed);
  }

  setSidebarWidth(width: number, persist = true): void {
    const clamped = this.clampSidebarWidth(width);
    this.sidebarWidth.set(clamped);
    if (persist) {
      this.localStorage.set('sidebarWidth', clamped);
    }
  }

  private clampSidebarWidth(width: number): number {
    const rounded = Number.isFinite(width) ? Math.round(width) : SIDEBAR_DEFAULT_WIDTH;
    return Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, rounded));
  }

  closeMobileSidebar(): void {
    if (this.mobileDrawerOpen()) {
      this.mobileDrawerOpen.set(false);
      this.sidebarEditing.set(false);
    }
  }

  isSidebarExpanded(key: string, defaultExpanded: boolean): boolean {
    const value = this.sidebarExpandedState()[key];
    return value === undefined ? defaultExpanded : value;
  }

  areSidebarCountsVisible(sectionKey: string): boolean {
    return (this.isDesktop()
      ? !this.sidebarCollapsed()
      : this.mobileDrawerOpen()) && this.isSidebarExpanded(sectionKey, true);
  }

  setSidebarExpanded(key: string, expanded: boolean): void {
    const next = { ...this.sidebarExpandedState(), [key]: expanded };
    this.sidebarExpandedState.set(next);
    this.localStorage.set(SIDEBAR_EXPANDED_STATE_KEY, next);
  }

  private computeIsDesktop(): boolean {
    const view = this.document.defaultView;
    if (!view) return true;

    return view
      .getComputedStyle(this.document.documentElement)
      .getPropertyValue(MOBILE_SHELL_ACTIVE_PROPERTY)
      .trim() !== '1';
  }

  private readonly onResize = (): void => {
    const isDesktop = this.computeIsDesktop();
    if (isDesktop === this.isDesktop()) {
      return;
    }
    this.isDesktop.set(isDesktop);
    this.mobileDrawerOpen.set(false);
    this.sidebarEditing.set(false);
  };
}
