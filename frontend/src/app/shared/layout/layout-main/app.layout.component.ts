import { DOCUMENT } from '@angular/common';
import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { LayoutService, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH } from '../layout.service';
import { AppSidebarComponent } from '../layout-sidebar/app.sidebar.component';
import { AppMobileTopbarComponent } from '../layout-mobile-topbar/app.mobile-topbar.component';
import { cn } from '../../ui/cn';
import { TranslocoDirective } from '@jsverse/transloco';

const SIDEBAR_KEYBOARD_STEP = 16;
const SIDEBAR_KEYBOARD_PAGE_STEP = 48;
const BODY_SCROLL_LOCK_CLASS = 'mobile-shell:overflow-hidden';
const BODY_RESIZING_CLASSES = ['cursor-col-resize!', 'select-none'] as const;

@Component({
  selector: 'app-layout',
  imports: [
    RouterOutlet,
    AppSidebarComponent,
    AppMobileTopbarComponent,
    CdkTrapFocus,
    CdkScrollable,
    TranslocoDirective
  ],
  templateUrl: './app.layout.component.html',
  host: {
    '(keydown.escape)': 'closeMobileSidebar()',
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppLayoutComponent {
  readonly layoutService = inject(LayoutService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  readonly sidebarMinWidth = SIDEBAR_MIN_WIDTH;
  readonly sidebarMaxWidth = SIDEBAR_MAX_WIDTH;

  private readonly drawerFocusTrap = viewChild.required(CdkTrapFocus);
  private drawerOpener: HTMLElement | null = null;
  private resizeStartX = 0;
  private resizeStartWidth = 0;
  readonly isResizing = signal(false);
  private keyboardResizing = false;

  protected readonly wrapperClass = computed(() => cn(
    'layout-wrapper grid h-dvh min-h-dvh grid-cols-[var(--sidebar-width,240px)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-hidden scroll-smooth bg-page',
    'transition-[grid-template-columns] duration-200 motion-reduce:transition-none mobile-shell:block',
    this.layoutService.desktopSidebarCollapsed() && '[--sidebar-width:3rem] pointer-coarse:[--sidebar-width:3.5rem]',
    this.isResizing() && 'transition-none',
  ));

  protected readonly sidebarClass = computed(() => cn(
    'group/sidebar relative z-999 h-dvh w-(--sidebar-width,240px) overflow-hidden border-r border-border bg-app p-2 text-text select-none',
    'transition-[width] duration-200 motion-reduce:transition-none',
    this.isResizing() && 'transition-none',
    'mobile-shell:pointer-events-none mobile-shell:invisible mobile-shell:fixed mobile-shell:top-0 mobile-shell:left-0 mobile-shell:h-dvh mobile-shell:w-dvw',
    'mobile-shell:border-r-0 mobile-shell:p-0 mobile-shell:opacity-0 mobile-shell:shadow-float mobile-shell:transition-[opacity,visibility]',
    this.layoutService.mobileDrawerOpen() &&
      'mobile-shell:pointer-events-auto mobile-shell:visible mobile-shell:opacity-100 mobile-shell:transition-opacity',
    'mobile-shell:landscape:w-fit mobile-shell:landscape:max-w-[calc(100dvw-0.875rem)]',
    'mobile-shell:landscape:border-r mobile-shell:landscape:border-border mobile-shell:landscape:pb-2.5',
  ));

  protected readonly resizeHandleClass = computed(() => cn(
    'absolute top-0 right-0 z-10 h-full w-1 cursor-col-resize mobile-shell:hidden',
    this.layoutService.desktopSidebarCollapsed() && 'cursor-default',
  ));

  protected readonly maskClass = computed(() => cn(
    'hidden motion-reduce:transition-none',
    'mobile-shell:invisible mobile-shell:fixed mobile-shell:inset-0 mobile-shell:z-998 mobile-shell:block mobile-shell:size-full',
    'mobile-shell:appearance-none mobile-shell:border-0 mobile-shell:bg-black/60 mobile-shell:p-0',
    'mobile-shell:opacity-0 mobile-shell:transition-[opacity,visibility] mobile-shell:duration-200',
    this.layoutService.mobileDrawerOpen() && 'mobile-shell:visible mobile-shell:opacity-100',
  ));
  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.keyboardResizing) {
        this.layoutService.setSidebarWidth(this.layoutService.sidebarWidth(), true);
      }
      this.cleanupResize(false);
    });

    effect((onCleanup) => {
      const body = this.document.body;
      body.classList.toggle(BODY_SCROLL_LOCK_CLASS, this.layoutService.mobileDrawerOpen());
      onCleanup(() => {
        body.classList.remove(BODY_SCROLL_LOCK_CLASS);
      });
    });

    effect(() => {
      this.document.documentElement.style.setProperty('--sidebar-width', `${this.layoutService.sidebarWidth()}px`);
    });

    afterRenderEffect(() => {
      const open = this.layoutService.mobileDrawerOpen();
      untracked(() => (open ? this.focusOpenedDrawer() : this.restoreFocusAfterDrawer()));
    });

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => {
        this.layoutService.closeMobileSidebar();
      });
  }

  closeMobileSidebar(): void {
    this.layoutService.closeMobileSidebar();
  }

  private focusOpenedDrawer(): void {
    const active = this.document.activeElement;
    this.drawerOpener = active instanceof HTMLElement ? active : null;
    this.drawerFocusTrap().focusTrap.focusInitialElement();
  }

  private restoreFocusAfterDrawer(): void {
    this.drawerOpener?.focus();
    this.drawerOpener = null;
  }

  startResize(event: MouseEvent): void {
    if (this.layoutService.desktopSidebarCollapsed()) {
      return;
    }
    event.preventDefault();
    this.isResizing.set(true);
    this.resizeStartX = event.clientX;
    this.resizeStartWidth = this.layoutService.sidebarWidth();
    this.document.body.classList.add(...BODY_RESIZING_CLASSES);
    this.document.addEventListener('mousemove', this.onResizeMove);
    this.document.addEventListener('mouseup', this.onResizeEnd);
  }

  onResizeKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.layoutService.toggleSidebarCollapsed();
      return;
    }
    if (this.layoutService.desktopSidebarCollapsed()) {
      return;
    }

    const nextWidth = this.getKeyboardResizeWidth(event.key, this.layoutService.sidebarWidth());
    if (nextWidth === null) return;

    event.preventDefault();
    this.keyboardResizing = true;
    this.layoutService.setSidebarWidth(nextWidth, false);
  }

  onResizeKeyup(event: KeyboardEvent): void {
    if (!this.isResizeKey(event.key)) return;
    this.layoutService.setSidebarWidth(this.layoutService.sidebarWidth(), true);
    this.keyboardResizing = false;
  }

  private readonly onResizeMove = (event: MouseEvent) => {
    if (!this.isResizing()) return;
    const dx = event.clientX - this.resizeStartX;
    this.layoutService.setSidebarWidth(this.resizeStartWidth + dx, false);
  };

  private readonly onResizeEnd = () => {
    this.cleanupResize(true);
  };

  private isResizeKey(key: string): boolean {
    return this.getKeyboardResizeWidth(key, 0) !== null;
  }

  private getKeyboardResizeWidth(key: string, currentWidth: number): number | null {
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        return currentWidth - SIDEBAR_KEYBOARD_STEP;
      case 'ArrowRight':
      case 'ArrowUp':
        return currentWidth + SIDEBAR_KEYBOARD_STEP;
      case 'PageDown':
        return currentWidth - SIDEBAR_KEYBOARD_PAGE_STEP;
      case 'PageUp':
        return currentWidth + SIDEBAR_KEYBOARD_PAGE_STEP;
      case 'Home':
        return SIDEBAR_MIN_WIDTH;
      case 'End':
        return SIDEBAR_MAX_WIDTH;
      default:
        return null;
    }
  }

  private cleanupResize(persistWidth: boolean): void {
    if (!this.isResizing()) return;
    this.isResizing.set(false);
    if (persistWidth) {
      this.layoutService.setSidebarWidth(this.layoutService.sidebarWidth(), true);
    }
    this.document.body.classList.remove(...BODY_RESIZING_CLASSES);
    this.document.removeEventListener('mousemove', this.onResizeMove);
    this.document.removeEventListener('mouseup', this.onResizeEnd);
  }
}
