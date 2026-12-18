import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, HostListener, inject, Injector, OnDestroy, OnInit, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { QueryClient } from '@tanstack/angular-query';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { forkJoin, from, Subject } from 'rxjs';
import { debounceTime, map, switchMap, tap } from 'rxjs/operators';
import { PageTitleService } from "../../../shared/service/page-title.service";
import { CbxReaderService } from '../../book/service/cbx-reader.service';
import { BookService } from '../../book/service/book.service';
import { BookQueryService } from '../../book/data/book-query.service';
import { type BookSortTerm } from '../../book/data/book-query-params';
import { CbxBackgroundColor, CbxFitMode, CbxMagnifierLensSize, CbxMagnifierZoom, CbxPageSpread, CbxPageSplitOption, CbxPageViewMode, CbxScrollMode, CbxReadingDirection, CbxSlideshowInterval, UserService } from '../../settings/user-management/user.service';
import { CbxPageDimensionService } from './core/cbx-page-dimension.service';
import { CbxPageDimension } from './models/cbx-page-dimension.model';
import { MessageService } from '@openng/optimus-ui/api';
import { TranslocoService, TranslocoPipe } from '@jsverse/transloco';
import { Book, BookSetting, BookType } from '../../book/model/book.model';
import { ProgressSpinner } from '@openng/optimus-ui/progressspinner';
import { FormsModule } from "@angular/forms";
import { ReadingSessionService } from '../../../shared/service/reading-session.service';
import { WakeLockService } from '../../../shared/service/wake-lock.service';
import { ReaderHeaderFooterVisibilityManager } from '../ebook-reader';

import { CbxHeaderComponent } from './layout/header/cbx-header.component';
import { CbxHeaderService } from './layout/header/cbx-header.service';
import { CbxSidebarComponent } from './layout/sidebar/cbx-sidebar.component';
import { CbxSidebarService } from './layout/sidebar/cbx-sidebar.service';
import { CbxFooterComponent } from './layout/footer/cbx-footer.component';
import { CbxFooterService } from './layout/footer/cbx-footer.service';
import { CbxQuickSettingsComponent } from './layout/quick-settings/cbx-quick-settings.component';
import { CbxQuickSettingsService } from './layout/quick-settings/cbx-quick-settings.service';
import { CbxNoteDialogComponent, CbxNoteDialogData, CbxNoteDialogResult } from './dialogs/cbx-note-dialog.component';
import { CbxShortcutsHelpComponent } from './dialogs/cbx-shortcuts-help.component';
import { CanvasRendererComponent } from './renderers/canvas-renderer.component';
import { BookNoteV2 } from '../../../shared/service/book-note-v2.service';
import { ReaderPreferencesService } from '../../settings/reader-preferences/reader-preferences.service';
import {
  clampStripMaxWidthPercent,
  dismissWebtoonHintForSession,
  dismissWebtoonHintForever,
  readStripWidthPercent,
  shouldOfferWebtoonHint,
  writeStripWidthPercentPerBook
} from './core/cbx-reader-storage';
import {computeCbxSpreads, findCbxSpreadForPage} from './core/cbx-spread.util';
import {isPageTurnSwipe} from './core/cbx-swipe.util';
import {CBX_DOUBLE_TAP_ZOOM, CBX_MIN_ZOOM, CbxPageZoom, toPoint} from './core/cbx-page-zoom';
import {isPrimaryButtonHeld} from '../../../shared/util/pointer-gestures';
import {isTouchScreen, setupReaderEdges} from '../shared/reader-edges.util';

const SERIES_SORT: readonly BookSortTerm[] = [{key: 'seriesNumber', direction: 'asc'}];

@Component({
  selector: 'app-cbx-reader',
  standalone: true,
  imports: [
    ProgressSpinner,
    FormsModule,
    TranslocoPipe,
    CbxHeaderComponent,
    CbxSidebarComponent,
    CbxFooterComponent,
    CbxQuickSettingsComponent,
    CbxNoteDialogComponent,
    CbxShortcutsHelpComponent,
    CanvasRendererComponent
  ],
  providers: [
    CbxHeaderService,
    CbxSidebarService,
    CbxFooterService,
    CbxQuickSettingsService
  ],
  templateUrl: './cbx-reader.component.html',
  styleUrl: './cbx-reader.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CbxReaderComponent implements OnInit, OnDestroy {
  private static readonly PRELOAD_PAGE_WINDOW = 5;
  private static readonly INFINITE_SCROLL_PAGE_DEBOUNCE_MS = 80;
  private static readonly STRIP_WIDTH_PERSIST_DEBOUNCE_MS = 400;
  private static readonly READER_LAYOUT_GRACE_MS = 1000;
  private static readonly CONTINUATION_HINT_SHOW_PX = 220;
  private static readonly CONTINUATION_HINT_HIDE_PX = 380;
  private static readonly LONG_STRIP_BUFFER = 7;
  /** Max pages kept in DOM for long strip; pages outside ±EVICTION_WINDOW are removed. */
  private static readonly LONG_STRIP_EVICTION_WINDOW = 15;
  private static readonly AUTO_CLOSE_MENU_TIMEOUT = 3000;
  /** Max pages kept in DOM for infinite scroll; pages outside this window are removed. */
  private static readonly INFINITE_SCROLL_MAX_DOM_PAGES = 18;
  private static readonly DRAG_THRESHOLD_PX = 5;
  private static readonly DRAG_CLICK_SUPPRESS_MS = 300;
  /** Mouse events this soon after a touch are the browser's emulated ones and are ignored. */
  private static readonly TOUCH_MOUSE_EMULATION_MS = 800;

  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly cbxReaderService = inject(CbxReaderService);
  private readonly bookService = inject(BookService);
  private readonly bookQuery = inject(BookQueryService);
  private readonly queryClient = inject(QueryClient);
  private readonly userService = inject(UserService);
  private readonly messageService = inject(MessageService);
  private readonly t = inject(TranslocoService);
  private readonly pageTitle = inject(PageTitleService);
  private readonly readingSessionService = inject(ReadingSessionService);
  private readonly headerService = inject(CbxHeaderService);
  private readonly sidebarService = inject(CbxSidebarService);
  private readonly footerService = inject(CbxFooterService);
  private readonly quickSettingsService = inject(CbxQuickSettingsService);
  private readonly pageDimensionService = inject(CbxPageDimensionService);
  private readonly wakeLockService = inject(WakeLockService);
  private readonly readerPreferencesService = inject(ReaderPreferencesService);
  private readonly progressSaveSubject$ = new Subject<void>();
  private trackingEnabled = true;

  readonly bookType = signal<BookType | null>(null);
  readonly bookId = signal<number | null>(null);
  readonly bookFileId = signal<number | null>(null);
  readonly altBookType = signal<string | undefined>(undefined);
  readonly pages = signal<number[]>([]);
  readonly currentPage = signal(0);
  readonly isLoading = signal(true);

  readonly pageSpread = signal<CbxPageSpread>(CbxPageSpread.EVEN);
  readonly pageViewMode = signal<CbxPageViewMode>(CbxPageViewMode.SINGLE_PAGE);
  readonly backgroundColor = signal<CbxBackgroundColor>(CbxBackgroundColor.GRAY);
  readonly fitMode = signal<CbxFitMode>(CbxFitMode.FIT_PAGE);
  readonly scrollMode = signal<CbxScrollMode>(CbxScrollMode.PAGINATED);

  private touchStartX = 0;
  private touchStartY = 0;
  private touchStartScrollLeft = 0;
  private lastTouchTime = 0;

  // Mouse drag-to-pan
  private mouseDrag: {startX: number; startY: number; lastX: number; lastY: number; moved: boolean} | null = null;
  /** performance.now() deadline; clicks before it end a drag. */
  private suppressClicksUntil = 0;

  readonly currentBook = signal<Book | null>(null);
  readonly nextBookInSeries = signal<Book | null>(null);
  readonly previousBookInSeries = signal<Book | null>(null);

  readonly infiniteScrollPages = signal<number[]>([]);
  preloadCount: number = CbxReaderComponent.PRELOAD_PAGE_WINDOW;
  /** True while a chunk of pages is being prepended/appended (does not block scroll UX). */
  readonly isLoadingMore = signal(false);
  private infiniteScrollPageDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  // Long-strip state (Kavita-inspired webtoon reader)
  readonly longStripImages = signal<{ src: string; page: number }[]>([]);
  private readonly longStripLoadedPages = new Set<number>();
  private longStripIntersectionObserver: IntersectionObserver | null = null;
  private longStripScrollHandler: (() => void) | null = null;
  private longStripScrollEndHandler: (() => void) | null = null;
  private longStripScrollDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private longStripScrollEndDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly longStripIsScrolling = signal(false);
  private readonly longStripAllImagesLoaded = signal(false);
  private readonly longStripInitFinished = signal(false);
  private longStripPrevScrollTop = 0;

  private readonly preloadedImages = new Map<string, HTMLImageElement>();
  readonly previousImageUrls = signal<string[]>([]);
  readonly currentImageUrls = signal<string[]>([]);
  readonly isPageTransitioning = signal(false);
  readonly imagesLoaded = signal(false);

  private visibilityManager!: ReaderHeaderFooterVisibilityManager;

  readonly isCurrentPageBookmarked = signal(false);
  readonly currentPageHasNotes = signal(false);
  readonly showNoteDialog = signal(false);
  readonly noteDialogData = signal<CbxNoteDialogData | null>(null);
  private readonly editingNote = signal<BookNoteV2 | null>(null);

  // Fullscreen state
  readonly isFullscreen = signal(false);

  // Reading direction
  readonly readingDirection = signal<CbxReadingDirection>(CbxReadingDirection.LTR);

  // Slideshow state
  readonly isSlideshowActive = signal(false);
  readonly slideshowInterval = signal<CbxSlideshowInterval>(CbxSlideshowInterval.FIVE_SECONDS);
  private slideshowTimer: ReturnType<typeof setInterval> | null = null;

  // Double-tap zoom
  private readonly lastTapTime = 0;
  /** Infinite scroll: fit mode to restore on the next double-tap. */
  private originalFitMode: CbxFitMode | null = null;
  /** Paginated: transient zoom at the tap point. */
  private readonly pageZoom = new CbxPageZoom(() => this.getImageScrollContainer());
  private lastWindowWidth = window.innerWidth;

  // Shortcuts help dialog
  readonly showShortcutsHelp = signal(false);

  // Magnifier
  readonly isMagnifierActive = signal(false);
  private readonly magnifierLensRef = viewChild<ElementRef<HTMLDivElement>>('magnifierLens');
  private readonly imageScrollHostRef = viewChild<ElementRef<HTMLElement>>('imageScrollHost');
  readonly magnifierZoom = signal<CbxMagnifierZoom>(CbxMagnifierZoom.ZOOM_3X);
  readonly magnifierLensSize = signal<CbxMagnifierLensSize>(CbxMagnifierLensSize.MEDIUM);
  private lastMouseEvent: MouseEvent | null = null;

  // Page split option for wide pages
  readonly pageSplitOption = signal<CbxPageSplitOption>(CbxPageSplitOption.NO_SPLIT);

  // Brightness filter (0-100, default 100)
  readonly brightness = signal(100);

  /** 50–100: max width of strip column (infinite / long strip). */
  readonly stripMaxWidthPercent = signal(100);

  /** Kavita-style hint when archive looks like vertical webtoon strips. */
  readonly showWebtoonSuggestion = signal(false);

  /** Near bottom of strip + next in series: show subtle continuation hint. */
  readonly continuationHintVisible = signal(false);

  private readonly cbxSettingsUsesGlobal = signal(true);
  private readonly readerLayoutGraceUntilMs = signal(0);
  /** Invalidates delayed scroll/layout work after book or scroll-mode changes. */
  private readonly readerLayoutGeneration = signal(0);
  /** Invalidates a pending loadMorePages() append whenever infiniteScrollPages is wholesale replaced
   *  (ensurePageLoaded, scroll-mode teardown/init) rather than appended-to in place. */
  private infiniteScrollWindowVersion = 0;
  /** Avoid continuation hint flicker when scroll height changes (hysteresis). */
  private readonly continuationHintLatched = signal(false);

  // Emulate book mode (spine shadow in two-page view)
  readonly emulateBook = signal(false);

  // Click-to-paginate overlay
  readonly clickToPaginate = signal(false);

  // Auto-close menu after interaction
  readonly autoCloseMenu = signal(false);
  private autoCloseMenuTimer: ReturnType<typeof setTimeout> | null = null;

  // Page dimensions from backend
  readonly pageDimensions = signal<CbxPageDimension[]>([]);
  // Double page detection (fallback cache for pages without backend dims)
  private readonly pageDimensionsCache = new Map<number, { width: number, height: number }>();

  // Swipe double-action prevention
  private readonly hasHitRightScroll = signal(false);
  private readonly hasHitZeroScroll = signal(false);
  private touchMoveCount = 0;

  // Canvas split state
  readonly canvasSplitState = signal<'NO_SPLIT' | 'LEFT_PART' | 'RIGHT_PART'>('NO_SPLIT');

  protected readonly CbxReadingDirection = CbxReadingDirection;
  protected readonly CbxSlideshowInterval = CbxSlideshowInterval;
  protected readonly CbxPageSplitOption = CbxPageSplitOption;
  /** Template reads this signal so strip width tracks the slider (same source as quick settings panel). */
  protected readonly cbxQuickSettingsState = this.quickSettingsService.state;

  protected readonly CbxScrollMode = CbxScrollMode;
  protected readonly CbxFitMode = CbxFitMode;
  protected readonly CbxBackgroundColor = CbxBackgroundColor;
  protected readonly CbxPageViewMode = CbxPageViewMode;
  protected readonly CbxPageSpread = CbxPageSpread;

  private static readonly TYPE_CBX = 'CBX';
  private static readonly SETTING_GLOBAL = 'Global';

  readonly isTwoPageView = computed(() => this.pageViewMode() === this.CbxPageViewMode.TWO_PAGE);

  readonly hasSeries = computed(() => !!this.currentBook()?.metadata?.seriesName);

  readonly isFooterVisible = computed(() => this.footerService.forceVisible());

  private static readonly PAGE_COLORS: Record<CbxBackgroundColor, string> = {
    [CbxBackgroundColor.BLACK]: '#000',
    [CbxBackgroundColor.GRAY]: '#0f0f0f',
    [CbxBackgroundColor.WHITE]: '#fff',
  };

  readonly pageColor = computed(() => CbxReaderComponent.PAGE_COLORS[this.backgroundColor()]);

  readonly stripColor = computed(() => this.brightness() < 100
    ? `color-mix(in srgb, ${this.pageColor()} ${this.brightness()}%, black)`
    : this.pageColor());

  readonly topBarColor = computed(() => this.headerService.forceVisible() ? 'var(--reader-chrome-bg)' : this.stripColor());

  readonly bottomBarColor = computed(() => this.isFooterVisible() ? 'var(--reader-chrome-bg)' : this.stripColor());

  readonly showQuickSettings = computed(() => this.quickSettingsService.visible());

  readonly isAtLastPage = computed(() => this.currentPage() >= this.pages().length - 1);

  /** Last loaded long-strip page is the archive's final page (show next-book CTA when in series). */
  readonly isAtEndOfLongStrip = computed(() => {
    const images = this.longStripImages();
    if (images.length === 0) return false;
    const last = images[images.length - 1];
    return last.page >= this.pages().length - 1;
  });

  /** Last loaded infinite-scroll index is the archive's final page (show next-book CTA when in series). */
  readonly isAtEndOfInfiniteScroll = computed(() => {
    const pages = this.infiniteScrollPages();
    if (pages.length === 0) return false;
    const lastIdx = pages[pages.length - 1];
    return lastIdx >= this.pages().length - 1;
  });

  private bumpReaderLayoutGeneration(): void {
    this.readerLayoutGeneration.update(v => v + 1);
    this.continuationHintLatched.set(false);
  }

  private getImageScrollContainer(): HTMLElement | null {
    return this.imageScrollHostRef()?.nativeElement ?? null;
  }

  /** Run after the browser has applied layout (two frames — common Angular/DOM pattern). */
  private afterNextPaint(fn: () => void): void {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      fn();
    }));
  }

  constructor() {
    setupReaderEdges(this.stripColor);

    effect(() => {
      this.sidebarService.bookmarks();
      this.updateBookmarkState();
    });

    effect(() => {
      this.sidebarService.notes();
      this.updateNotesState();
    });

    // Capture phase: swallow the click that ends a mouse drag on the page (not toolbar clicks).
    const suppressDragClick = (event: MouseEvent) => {
      if (performance.now() < this.suppressClicksUntil && this.isOnPage(event.target)) {
        event.stopPropagation();
        event.preventDefault();
      }
    };
    const host = this.hostRef.nativeElement;
    host.addEventListener('click', suppressDragClick, true);
    this.destroyRef.onDestroy(() => host.removeEventListener('click', suppressDragClick, true));

    // Page, layout and magnifier changes can make the page draggable (or not) without a mouse move.
    effect(() => {
      this.currentPage();
      this.fitMode();
      this.scrollMode();
      this.pageViewMode();
      this.imagesLoaded();
      this.isMagnifierActive();
      this.afterNextPaint(() => this.refreshPanCursor());
    });

    // Zoom is per page: drop it on page turn, when the shown images change (a slow page turn
    // swaps them after currentPage) and whenever the page layout changes.
    effect(() => {
      this.bookId();
      this.currentPage();
      this.currentImageUrls();
      this.fitMode();
      this.scrollMode();
      this.pageViewMode();
      this.pageSpread();
      untracked(() => {
        this.pageZoom.reset();
        this.afterNextPaint(() => this.refreshPanCursor());
      });
    });
  }

  ngOnInit() {
    this.visibilityManager = new ReaderHeaderFooterVisibilityManager(window.innerHeight, !isTouchScreen());
    this.visibilityManager.onStateChange((state) => {
      this.headerService.setForceVisible(state.headerVisible);
      this.footerService.setForceVisible(state.footerVisible);
    });

    this.progressSaveSubject$.pipe(
      debounceTime(2000),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.updateProgress());

    this.subscribeToHeaderEvents();
    this.subscribeToSidebarEvents();
    this.subscribeToFooterEvents();
    this.subscribeToQuickSettingsEvents();

    // Enable wake lock after a short delay to not block initial render
    setTimeout(() => this.wakeLockService.enable(), 1000);

    this.route.paramMap.pipe(
      takeUntilDestroyed(this.destroyRef),
      switchMap((params: ParamMap) => {
        this.isLoading.set(true);
        this.trackingEnabled = this.route.snapshot.data['trackingEnabled'] !== false;
        this.bookId.set(+params.get('bookId')!);
        this.altBookType.set(this.route.snapshot.queryParamMap.get('bookType') ?? undefined);

        this.showWebtoonSuggestion.set(false);
        this.continuationHintVisible.set(false);
        if (this.infiniteScrollPageDebounceTimer) {
          clearTimeout(this.infiniteScrollPageDebounceTimer);
          this.infiniteScrollPageDebounceTimer = null;
        }
        this.bumpReaderLayoutGeneration();

        this.previousBookInSeries.set(null);
        this.nextBookInSeries.set(null);
        this.currentBook.set(null);

        return from(this.bookService.fetchFreshBookDetail(this.bookId()!, false)).pipe(
          switchMap((book) => {
            // Use alternative bookType from query param if provided, otherwise use primary
            const resolvedBookType = (this.altBookType() as BookType | undefined) ?? book.primaryFile?.bookType;
            if (!resolvedBookType) {
              throw new Error(this.t.translate('shared.reader.failedToLoadBook'));
            }
            this.bookType.set(resolvedBookType);
            this.currentBook.set(book);

            // Determine which file ID to use for progress tracking
            if (this.altBookType()) {
              const altFile = book.alternativeFormats?.find(f => f.bookType === this.altBookType());
              this.bookFileId.set(altFile?.id ?? null);
            } else {
              this.bookFileId.set(book.primaryFile?.id ?? null);
            }

            // Parallelize all remaining bootstrap data
            return forkJoin([
              this.bookService.getBookSetting(this.bookId()!, this.bookFileId()!),
              this.userService.getMyself(),
              this.cbxReaderService.getAvailablePages(this.bookId()!, this.altBookType()),
              this.pageDimensionService.getPageDimensions(this.bookId()!, this.altBookType())
            ]).pipe(
              map(([bookSettings, myself, pages, dimensions]) => ({
                book,
                bookSettings,
                myself,
                pages,
                dimensions
              }))
            );
          })
        );
      })
    ).subscribe({
      next: ({ book, bookSettings, myself, pages, dimensions }) => {
        const userSettings = myself.userSettings;

        this.pageTitle.setBookPageTitle(book);

        const title = book.metadata?.title || book.fileName;
        this.headerService.initialize(title);
        // Using this.destroyRef.onDestroy logic (handled inside sidebarService.initialize usually, but if it takes a subject, I should check)
        // For now, keeping this.destroy$ as a Subject if it's still needed for sub-initializations, but I'll check sidebarService.
        this.sidebarService.initialize(this.bookId()!, book, this.altBookType());

        const seriesName = book.metadata?.seriesName;
        if (seriesName) {
          this.loadSeriesNavigation(book, seriesName);
        }

        this.pages.set(pages);
        this.pageDimensions.set(dimensions);
        if (this.bookType() === CbxReaderComponent.TYPE_CBX) {
          const global = userSettings.perBookSetting.cbx === CbxReaderComponent.SETTING_GLOBAL;
          this.cbxSettingsUsesGlobal.set(global);
          this.stripMaxWidthPercent.set(readStripWidthPercent(
            this.bookId()!,
            global,
            userSettings.cbxReaderSetting.stripMaxWidthPercent,
            myself.id
          ));
          this.pageViewMode.set(global
            ? this.CbxPageViewMode[userSettings.cbxReaderSetting.pageViewMode as keyof typeof CbxPageViewMode] || this.CbxPageViewMode.SINGLE_PAGE
            : this.CbxPageViewMode[bookSettings.cbxSettings?.pageViewMode as keyof typeof CbxPageViewMode] || this.CbxPageViewMode[userSettings.cbxReaderSetting.pageViewMode as keyof typeof CbxPageViewMode] || this.CbxPageViewMode.SINGLE_PAGE);

          this.pageSpread.set(global
            ? this.CbxPageSpread[userSettings.cbxReaderSetting.pageSpread as keyof typeof CbxPageSpread] || this.CbxPageSpread.EVEN
            : this.CbxPageSpread[bookSettings.cbxSettings?.pageSpread as keyof typeof CbxPageSpread] || this.CbxPageSpread[userSettings.cbxReaderSetting.pageSpread as keyof typeof CbxPageSpread] || this.CbxPageSpread.EVEN);

          this.fitMode.set(global
            ? this.CbxFitMode[userSettings.cbxReaderSetting.fitMode as keyof typeof CbxFitMode] || this.CbxFitMode.FIT_PAGE
            : this.CbxFitMode[bookSettings.cbxSettings?.fitMode as keyof typeof CbxFitMode] || this.CbxFitMode[userSettings.cbxReaderSetting.fitMode as keyof typeof CbxFitMode] || this.CbxFitMode.FIT_PAGE);

          this.scrollMode.set(global
            ? this.CbxScrollMode[userSettings.cbxReaderSetting.scrollMode as keyof typeof CbxScrollMode] || CbxScrollMode.PAGINATED
            : this.CbxScrollMode[bookSettings.cbxSettings?.scrollMode as keyof typeof CbxScrollMode] || this.CbxScrollMode[userSettings.cbxReaderSetting.scrollMode as keyof typeof CbxScrollMode] || CbxScrollMode.PAGINATED);

          this.backgroundColor.set(global
            ? this.CbxBackgroundColor[userSettings.cbxReaderSetting.backgroundColor as keyof typeof CbxBackgroundColor] || CbxBackgroundColor.GRAY
            : this.CbxBackgroundColor[bookSettings.cbxSettings?.backgroundColor as keyof typeof CbxBackgroundColor] || this.CbxBackgroundColor[userSettings.cbxReaderSetting.backgroundColor as keyof typeof CbxBackgroundColor] || CbxBackgroundColor.GRAY);

          // Restore new settings from per-book or global
          const cbxSrc = global ? userSettings.cbxReaderSetting : bookSettings.cbxSettings;
          if (cbxSrc) {
            this.pageSplitOption.set(cbxSrc.pageSplitOption ?? this.pageSplitOption());
            this.brightness.set(cbxSrc.brightness ?? 100);
            this.emulateBook.set(cbxSrc.emulateBook ?? false);
            this.clickToPaginate.set(cbxSrc.clickToPaginate ?? false);
            this.autoCloseMenu.set(cbxSrc.autoCloseMenu ?? false);
          }

          this.currentPage.set((book.cbxProgress?.page || 1) - 1);

          if (this.scrollMode() === CbxScrollMode.INFINITE) {
            this.initializeInfiniteScroll();
          } else if (this.scrollMode() === CbxScrollMode.LONG_STRIP) {
            this.initializeLongStrip();
          }
        }

        this.alignCurrentPageToParity();

        this.readerLayoutGraceUntilMs.set(Date.now() + CbxReaderComponent.READER_LAYOUT_GRACE_MS);
        if (this.bookType() === CbxReaderComponent.TYPE_CBX) {
          const webtoon = this.pageDimensionService.detectWebtoon(dimensions);
          this.showWebtoonSuggestion.set(
            webtoon.isWebtoon &&
            this.scrollMode() !== CbxScrollMode.LONG_STRIP &&
            shouldOfferWebtoonHint(this.bookId()!)
          );
        } else {
          this.showWebtoonSuggestion.set(false);
        }

        this.updateServiceStates();
        this.updateBookmarkState();
        this.updateNotesState();
        this.isLoading.set(false);

        this.updateCurrentImageUrls();
        this.preloadAdjacentPages();

        if (this.trackingEnabled) {
          const percentage = this.pages().length > 0
            ? Math.round(((this.currentPage() + 1) / this.pages().length) * 1000) / 10
            : 0;
          this.readingSessionService.startSession(this.bookId()!, "CBX", (this.currentPage() + 1).toString(), percentage);
        }
      },
      error: (err) => {
        const errorMessage = err?.error?.message || this.t.translate('shared.reader.failedToLoadBook');
        this.messageService.add({ severity: 'error', summary: this.t.translate('common.error'), detail: errorMessage });
        this.isLoading.set(false);
      }
    });
  }

  private subscribeToHeaderEvents(): void {
    this.headerService.showQuickSettings$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.quickSettingsService.show();
      });

    this.headerService.toggleBookmark$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toggleBookmark();
      });

    this.headerService.openNoteDialog$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.openNoteDialog();
      });

    this.headerService.toggleFullscreen$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toggleFullscreen();
      });

    this.headerService.toggleSlideshow$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toggleSlideshow();
      });

    this.headerService.toggleMagnifier$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.isMagnifierActive.set(!this.isMagnifierActive());
        if (!this.isMagnifierActive()) {
          this.hideMagnifier();
        }
        this.headerService.updateState({ isMagnifierActive: this.isMagnifierActive() });
      });

    this.headerService.showShortcutsHelp$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.showShortcutsHelp.set(true);
      });
  }

  private subscribeToSidebarEvents(): void {
    this.sidebarService.navigateToPage$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(page => {
        this.goToPage(page);
      });

    this.sidebarService.editNote$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(note => {
        this.openNoteDialogForEdit(note);
      });
  }

  private subscribeToFooterEvents(): void {
    this.footerService.previousPage$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.previousPage());

    this.footerService.nextPage$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.nextPage());

    this.footerService.goToPage$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(page => this.goToPage(page));

    this.footerService.firstPage$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.firstPage());

    this.footerService.lastPage$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.lastPage());

    this.footerService.previousBook$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.navigateToPreviousBook());

    this.footerService.nextBook$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.navigateToNextBook());

    this.footerService.sliderChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(page => this.goToPage(page));
  }

  private subscribeToQuickSettingsEvents(): void {
    this.quickSettingsService.fitModeChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(mode => this.onFitModeChange(mode));

    this.quickSettingsService.scrollModeChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(mode => this.onScrollModeChange(mode));

    this.quickSettingsService.pageViewModeChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(mode => this.onPageViewModeChange(mode));

    this.quickSettingsService.pageSpreadChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(spread => this.onPageSpreadChange(spread));

    this.quickSettingsService.backgroundColorChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(color => this.onBackgroundColorChange(color));

    this.quickSettingsService.readingDirectionChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(direction => this.onReadingDirectionChange(direction));

    this.quickSettingsService.slideshowIntervalChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(interval => this.onSlideshowIntervalChange(interval));

    this.quickSettingsService.magnifierZoomChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(zoom => this.onMagnifierZoomChange(zoom));

    this.quickSettingsService.magnifierLensSizeChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(size => this.onMagnifierLensSizeChange(size));

    this.quickSettingsService.brightnessChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => {
        this.brightness.set(value);
        this.quickSettingsService.setBrightness(value);
        this.updateViewerSetting();
      });

    this.quickSettingsService.emulateBookChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => {
        this.emulateBook.set(value);
        this.quickSettingsService.setEmulateBook(value);
        this.updateViewerSetting();
      });

    this.quickSettingsService.clickToPaginateChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => {
        this.clickToPaginate.set(value);
        this.quickSettingsService.setClickToPaginate(value);
        this.updateViewerSetting();
      });

    this.quickSettingsService.autoCloseMenuChange$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => {
        this.autoCloseMenu.set(value);
        this.quickSettingsService.setAutoCloseMenu(value);
        this.updateViewerSetting();
      });

    this.quickSettingsService.stripMaxWidthChange$
      .pipe(
        tap((value) => {
          this.stripMaxWidthPercent.set(value);
        }),
        debounceTime(CbxReaderComponent.STRIP_WIDTH_PERSIST_DEBOUNCE_MS),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((value) => this.persistStripMaxWidth(value));
  }

  private updateServiceStates(): void {
    this.footerService.updateState({
      currentPage: this.currentPage(),
      totalPages: this.pages().length,
      isTwoPageView: this.hasVisibleTwoPageSpread(),
      previousBookInSeries: this.previousBookInSeries(),
      nextBookInSeries: this.nextBookInSeries(),
      hasSeries: this.hasSeries()
    });

    this.quickSettingsService.updateState({
      fitMode: this.fitMode(),
      scrollMode: this.scrollMode(),
      pageViewMode: this.pageViewMode(),
      pageSpread: this.pageSpread(),
      backgroundColor: this.backgroundColor(),
      readingDirection: this.readingDirection(),
      slideshowInterval: this.slideshowInterval(),
      magnifierZoom: this.magnifierZoom(),
      magnifierLensSize: this.magnifierLensSize(),
      brightness: this.brightness(),
      emulateBook: this.emulateBook(),
      clickToPaginate: this.clickToPaginate(),
      autoCloseMenu: this.autoCloseMenu(),
      stripMaxWidthPercent: this.stripMaxWidthPercent()
    });

    this.headerService.updateState({
      isFullscreen: this.isFullscreen(),
      isSlideshowActive: this.isSlideshowActive()
    });

    this.sidebarService.setCurrentPage(this.currentPage() + 1);
  }

  private persistStripMaxWidth(value: number): void {
    const v = clampStripMaxWidthPercent(value);
    const u = this.userService.currentUser();
    if (this.cbxSettingsUsesGlobal()) {
      if (u) {
        this.readerPreferencesService.updatePreference(
          ['cbxReaderSetting', 'stripMaxWidthPercent'],
          v,
          { silent: true }
        );
      }
    } else {
      writeStripWidthPercentPerBook(this.bookId()!, v, u?.id);
    }
  }

  private updateContinuationHint(container: HTMLElement): void {
    if (!this.nextBookInSeries()) {
      this.continuationHintLatched.set(false);
      this.continuationHintVisible.set(false);
      return;
    }
    if (this.scrollMode() !== CbxScrollMode.INFINITE && this.scrollMode() !== CbxScrollMode.LONG_STRIP) {
      this.continuationHintLatched.set(false);
      this.continuationHintVisible.set(false);
      return;
    }
    if (Date.now() < this.readerLayoutGraceUntilMs()) {
      this.continuationHintVisible.set(false);
      return;
    }
    const edge = container.scrollTop + container.clientHeight;
    const bottom = container.scrollHeight;
    const showPx = CbxReaderComponent.CONTINUATION_HINT_SHOW_PX;
    const hidePx = CbxReaderComponent.CONTINUATION_HINT_HIDE_PX;

    if (this.continuationHintLatched()) {
      if (edge < bottom - hidePx) {
        this.continuationHintLatched.set(false);
        this.continuationHintVisible.set(false);
      } else {
        this.continuationHintVisible.set(true);
      }
    } else if (edge >= bottom - showPx) {
      this.continuationHintLatched.set(true);
      this.continuationHintVisible.set(true);
    } else {
      this.continuationHintVisible.set(false);
    }
  }

  onWebtoonSuggestSwitchToLongStrip(): void {
    this.showWebtoonSuggestion.set(false);
    this.onScrollModeChange(CbxScrollMode.LONG_STRIP);
  }

  onWebtoonSuggestDismiss(): void {
    this.showWebtoonSuggestion.set(false);
    dismissWebtoonHintForSession(this.bookId()!);
  }

  onWebtoonSuggestNever(): void {
    this.showWebtoonSuggestion.set(false);
    dismissWebtoonHintForever();
  }

  private resetSwipeBoundaryHits(): void {
    this.hasHitRightScroll.set(false);
    this.hasHitZeroScroll.set(false);
  }

  private updateFooterPage(): void {
    this.resetSwipeBoundaryHits();
    this.footerService.setCurrentPage(this.currentPage());
    this.footerService.setTwoPageView(this.hasVisibleTwoPageSpread());
    this.sidebarService.setCurrentPage(this.currentPage() + 1);
    this.updateBookmarkState();
    this.updateNotesState();
  }

  private getCbxSpreads(): number[][] {
    return computeCbxSpreads(this.pages(), this.pageDimensions(), this.pageSpread())
      .map(spread => spread.pages);
  }

  private getCurrentSpreadPages(): number[] {
    if (!this.isTwoPageView()) {
      return [this.currentPage()];
    }
    return findCbxSpreadForPage(
      computeCbxSpreads(this.pages(), this.pageDimensions(), this.pageSpread()),
      this.currentPage()
    )?.pages ?? [this.currentPage()];
  }

  private isPaginatedTwoPageView(): boolean {
    return this.scrollMode() === CbxScrollMode.PAGINATED && this.isTwoPageView();
  }

  private hasVisibleTwoPageSpread(): boolean {
    return this.isPaginatedTwoPageView() && this.getCurrentSpreadPages().length > 1;
  }

  isPreviousSinglePageLayer(): boolean {
    return this.isPaginatedTwoPageView() && this.previousImageUrls().length === 1;
  }

  isSinglePageLayer(): boolean {
    return this.isPaginatedTwoPageView() && !this.hasVisibleTwoPageSpread();
  }

  private getImageUrlsForCurrentPage(): string[] {
    if (!this.pages().length) return [];
    return this.getCurrentSpreadPages().map(pageIndex => this.getPageImageUrl(pageIndex));
  }

  private updateCurrentImageUrls(): void {
    this.currentImageUrls.set(this.getImageUrlsForCurrentPage());
  }

  private preloadAdjacentPages(): void {
    if (!this.pages().length || this.scrollMode() === CbxScrollMode.INFINITE || this.scrollMode() === CbxScrollMode.LONG_STRIP) return;

    const pagesToPreload: number[] = [];

    const step = this.isTwoPageView() ? 2 : 1;
    for (let i = 1; i <= 2; i++) {
      const nextPage = this.currentPage() + (step * i);
      if (nextPage < this.pages().length) {
        pagesToPreload.push(nextPage);
        if (this.isTwoPageView() && nextPage + 1 < this.pages().length) {
          pagesToPreload.push(nextPage + 1);
        }
      }
    }

    for (let i = 1; i <= 2; i++) {
      const prevPage = this.currentPage() - (step * i);
      if (prevPage >= 0) {
        pagesToPreload.push(prevPage);
        if (this.isTwoPageView() && prevPage + 1 < this.pages().length) {
          pagesToPreload.push(prevPage + 1);
        }
      }
    }

    pagesToPreload.forEach(pageIndex => {
      const url = this.getPageImageUrl(pageIndex);
      if (!this.preloadedImages.has(url)) {
        const img = new Image();
        img.src = url;
        this.preloadedImages.set(url, img);
      }
    });

    this.cleanupPreloadedImages(pagesToPreload);
  }

  private cleanupPreloadedImages(keepPages: number[]): void {
    const keepUrls = new Set(keepPages.map(p => this.getPageImageUrl(p)));
    this.currentImageUrls().forEach(url => keepUrls.add(url));

    for (const [url, img] of this.preloadedImages.entries()) {
      if (!keepUrls.has(url)) {
        img.onload = null;
        img.onerror = null;
        this.preloadedImages.delete(url);
      }
    }
  }

  private transitionToNewPage(): void {
    if (this.scrollMode() === CbxScrollMode.INFINITE || this.scrollMode() === CbxScrollMode.LONG_STRIP) {
      this.updateCurrentImageUrls();
      return;
    }

    this.resetPaginatedScroll();

    const newUrls = this.getImageUrlsForCurrentPage();

    const allPreloaded = newUrls.every(url => {
      const img = this.preloadedImages.get(url);
      return img && img.complete && img.naturalWidth > 0;
    });

    if (allPreloaded) {
      this.previousImageUrls.set([...this.currentImageUrls()]);
      this.currentImageUrls.set(newUrls);
      this.isPageTransitioning.set(true);
      this.imagesLoaded.set(true);

      setTimeout(() => {
        this.isPageTransitioning.set(false);
        this.previousImageUrls.set([]);
      }, 150);
    } else {
      this.isPageTransitioning.set(true);
      this.imagesLoaded.set(false);
      this.previousImageUrls.set([...this.currentImageUrls()]);

      this.preloadImagesAndTransition(newUrls);
    }

    this.preloadAdjacentPages();
  }

  private preloadImagesAndTransition(urls: string[]): void {
    let loadedCount = 0;
    const totalImages = urls.length;

    urls.forEach(url => {
      const img = new Image();
      img.onload = () => {
        loadedCount++;
        this.preloadedImages.set(url, img);

        if (loadedCount === totalImages) {
          this.currentImageUrls.set(urls);
          this.imagesLoaded.set(true);

            setTimeout(() => {
            this.isPageTransitioning.set(false);
            this.previousImageUrls.set([]);
          }, 150);
        }
      };
      img.onerror = () => {
        loadedCount++;
        if (loadedCount === totalImages) {
          this.currentImageUrls.set(urls);
          this.imagesLoaded.set(true);
          this.isPageTransitioning.set(false);
          this.previousImageUrls.set([]);
        }
      };
      img.src = url;
    });
  }

  onImageLoad(): void {
    this.imagesLoaded.set(true);
  }

  nextPage() {
    this.pauseSlideshowOnInteraction();
    this.advancePage(1);
  }

  previousPage() {
    this.pauseSlideshowOnInteraction();
    this.advancePage(-1);
  }

  private advancePage(direction: 1 | -1): void {
    const previousPage = this.currentPage();
    if (this.scrollMode() === CbxScrollMode.LONG_STRIP) {
      const newPage = this.currentPage() + direction;
      if (newPage >= 0 && newPage < this.pages().length) {
        this.currentPage.set(newPage);
        this.longStripScrollToPage(newPage);
        this.updateProgress();
        this.updateSessionProgress();
        this.updateFooterPage();
      }
      return;
    }

    if (this.scrollMode() === CbxScrollMode.INFINITE) {
      const newPage = this.currentPage() + direction;
      if (newPage >= 0 && newPage < this.pages().length) {
        this.currentPage.set(newPage);
        this.scrollToPage(this.currentPage());
        this.updateProgress();
        this.updateSessionProgress();
        this.updateFooterPage();
      }
      return;
    }

    if (direction > 0) {
      // Forward navigation
      if (this.isTwoPageView()) {
        const spreads = this.getCbxSpreads();
        const spreadIndex = spreads.findIndex(spread => spread.includes(this.currentPage()));
        const nextSpread = spreadIndex >= 0 ? spreads[spreadIndex + 1] : undefined;
        if (nextSpread) {
          this.currentPage.set(nextSpread[0]);
        }
      } else if (this.currentPage() < this.pages().length - 1) {
        // Single-page mode: handle canvas split state for wide pages
        if (this.pageSplitOption() !== CbxPageSplitOption.NO_SPLIT && this.isSpreadPage(this.currentPage())) {
          if (this.canvasSplitState() === 'NO_SPLIT' || this.canvasSplitState() === 'LEFT_PART') {
            // Show first half, then second half before advancing
            this.canvasSplitState.set(this.canvasSplitState() === 'NO_SPLIT' ? 'LEFT_PART' : 'RIGHT_PART');
            this.resetPaginatedScroll();
            this.updateCurrentImageUrls();
            return;
          }
          // Already showed RIGHT_PART — advance to next page
          this.canvasSplitState.set('NO_SPLIT');
        }
        this.currentPage.set(this.currentPage() + 1);
      }
    } else {
      // Backward navigation
      if (this.isTwoPageView()) {
        const spreads = this.getCbxSpreads();
        const spreadIndex = spreads.findIndex(spread => spread.includes(this.currentPage()));
        const previousSpread = spreadIndex > 0 ? spreads[spreadIndex - 1] : undefined;
        if (previousSpread) {
          this.currentPage.set(previousSpread[0]);
        }
      } else {
        // Single-page backward: handle canvas split for wide pages
        if (this.pageSplitOption() !== CbxPageSplitOption.NO_SPLIT && this.isSpreadPage(this.currentPage())) {
          if (this.canvasSplitState() === 'RIGHT_PART') {
            this.canvasSplitState.set('LEFT_PART');
            this.resetPaginatedScroll();
            this.updateCurrentImageUrls();
            return;
          }
          this.canvasSplitState.set('NO_SPLIT');
        }
        if (this.currentPage() > 0) {
          this.currentPage.set(this.currentPage() - 1);
          // If landing on a wide page, start at right half
          if (this.pageSplitOption() !== CbxPageSplitOption.NO_SPLIT && this.isSpreadPage(this.currentPage())) {
            this.canvasSplitState.set('RIGHT_PART');
          }
        }
      }
    }

    if (this.currentPage() !== previousPage) {
      this.transitionToNewPage();
      this.updateProgress();
      this.updateSessionProgress();
      this.updateFooterPage();
    }

    // Stop slideshow at last page
    if (this.isSlideshowActive() && this.currentPage() >= this.pages().length - 1) {
      this.stopSlideshow();
    }
  }

  private alignCurrentPageToParity() {
    if (!this.pages().length || !this.isTwoPageView()) return;

    const spread = this.getCurrentSpreadPages();
    if (spread.length && this.currentPage() !== spread[0]) {
      this.currentPage.set(spread[0]);
      this.updateProgress();
    }
  }

  onFitModeChange(mode: CbxFitMode): void {
    this.fitMode.set(mode);
    this.quickSettingsService.setFitMode(mode);
    this.updateViewerSetting();
  }

  onScrollModeChange(mode: CbxScrollMode): void {
    this.bumpReaderLayoutGeneration();
    const previousMode = this.scrollMode();
    this.scrollMode.set(mode);
    this.quickSettingsService.setScrollMode(mode);
    if (mode === CbxScrollMode.LONG_STRIP) {
      this.showWebtoonSuggestion.set(false);
    }
    this.updateViewerSetting();

    // Teardown previous mode
    if (previousMode === CbxScrollMode.LONG_STRIP) {
      this.teardownLongStrip();
    }
    if (previousMode === CbxScrollMode.INFINITE) {
      if (this.infiniteScrollPageDebounceTimer) {
        clearTimeout(this.infiniteScrollPageDebounceTimer);
        this.infiniteScrollPageDebounceTimer = null;
      }
      this.infiniteScrollWindowVersion++;
      this.infiniteScrollPages.set([]);
      this.isLoadingMore.set(false);
    }

    if (this.scrollMode() === CbxScrollMode.INFINITE) {
      this.initializeInfiniteScroll();
      this.scrollToPage(this.currentPage(), 'auto');
    } else if (this.scrollMode() === CbxScrollMode.LONG_STRIP) {
      this.initializeLongStrip();
    } else {
      this.preloadAdjacentPages();
    }
  }

  onPageViewModeChange(mode: CbxPageViewMode): void {
    if (mode === CbxPageViewMode.TWO_PAGE && this.isPhonePortrait()) return;
    this.pageViewMode.set(mode);
    this.quickSettingsService.setPageViewMode(mode);
    this.alignCurrentPageToParity();
    this.updateCurrentImageUrls();
    this.preloadAdjacentPages();
    this.footerService.setTwoPageView(this.hasVisibleTwoPageSpread());
    this.updateViewerSetting();
  }

  onPageSpreadChange(spread: CbxPageSpread): void {
    this.pageSpread.set(spread);
    this.quickSettingsService.setPageSpread(spread);
    this.alignCurrentPageToParity();
    this.updateCurrentImageUrls();
    this.preloadAdjacentPages();
    this.footerService.setTwoPageView(this.hasVisibleTwoPageSpread());
    this.updateViewerSetting();
  }

  onBackgroundColorChange(color: CbxBackgroundColor): void {
    this.backgroundColor.set(color);
    this.quickSettingsService.setBackgroundColor(color);
    this.updateViewerSetting();
  }

  private initializeInfiniteScroll(): void {
    const pages: number[] = [];
    const startIndex = Math.max(0, this.currentPage() - 2);
    const endIndex = Math.min(this.currentPage() + this.preloadCount + 1, this.pages().length);
    for (let i = startIndex; i < endIndex; i++) {
      pages.push(i);
    }
    this.infiniteScrollWindowVersion++;
    this.infiniteScrollPages.set(pages);
    this.isLoadingMore.set(false);
  }

  onScroll(event: Event): void {
    if (this.scrollMode() !== CbxScrollMode.INFINITE) return;

    const container = event.target as HTMLElement;
    const scrollPosition = container.scrollTop + container.clientHeight;
    const scrollHeight = container.scrollHeight;

    if (!this.isLoadingMore()) {
      if (scrollPosition >= scrollHeight * 0.82) {
        this.loadMorePages();
      }
      if (container.scrollTop <= container.clientHeight * 0.18 && this.infiniteScrollPages().length > 0) {
        this.loadPreviousPages(container);
      }
    }

    if (this.infiniteScrollPageDebounceTimer) {
      clearTimeout(this.infiniteScrollPageDebounceTimer);
    }
    const layoutGen = this.readerLayoutGeneration();
    this.infiniteScrollPageDebounceTimer = setTimeout(() => {
      this.infiniteScrollPageDebounceTimer = null;
      if (layoutGen !== this.readerLayoutGeneration() || this.scrollMode() !== CbxScrollMode.INFINITE) {
        return;
      }
      this.updateCurrentPageFromScroll(container);
    }, CbxReaderComponent.INFINITE_SCROLL_PAGE_DEBOUNCE_MS);

    this.updateContinuationHint(container);
  }

  private loadMorePages(): void {
    if (this.isLoadingMore()) return;

    const currentPages = this.infiniteScrollPages();
    const lastLoadedIndex = currentPages[currentPages.length - 1];
    if (lastLoadedIndex === undefined || lastLoadedIndex >= this.pages().length - 1) return;

    this.isLoadingMore.set(true);
    const endIndex = Math.min(lastLoadedIndex + this.preloadCount + 1, this.pages().length);
    const layoutGen = this.readerLayoutGeneration();
    const scrollModeAtStart = this.scrollMode();
    const windowVersion = this.infiniteScrollWindowVersion;

    requestAnimationFrame(() => {
      if (windowVersion !== this.infiniteScrollWindowVersion) {
        // infiniteScrollPages was wholesale replaced (e.g. goToPage) while this frame was
        // pending — that reset already owns isLoadingMore, don't touch it here.
        return;
      }
      if (layoutGen !== this.readerLayoutGeneration() || this.scrollMode() !== scrollModeAtStart) {
        this.isLoadingMore.set(false);
        return;
      }

      const added: number[] = [];
      for (let i = lastLoadedIndex + 1; i < endIndex; i++) {
        added.push(i);
      }
      const nextPages = [...this.infiniteScrollPages(), ...added];
      const max = CbxReaderComponent.INFINITE_SCROLL_MAX_DOM_PAGES;

      if (nextPages.length <= max) {
        // Pure append below the viewport: nothing above the reader moves.
        this.infiniteScrollPages.set(nextPages);
        this.isLoadingMore.set(false);
        return;
      }

      // The tail trim drops pages from the head, above the viewport. With
      // overflow-anchor disabled on this container the browser won't compensate,
      // so we do it: anchor on the page at the top of the viewport (among those
      // that survive the trim) and shift scrollTop by however far it moved in
      // content coordinates. Anchoring on a page further down (e.g. the last loaded
      // one) is wrong: any height change between the viewport and that page — a
      // lazy image finishing loading — would be "compensated" and make the reader
      // jump.
      const container = this.getImageScrollContainer();
      const anchor = container ? this.findInfiniteScrollAnchor(container, nextPages[nextPages.length - max]) : null;
      const beforeTop = container && anchor ? this.contentTopOf(container, anchor) : null;
      const scrollTopBefore = container?.scrollTop ?? 0;

      this.infiniteScrollPages.set(nextPages);
      this.trimInfiniteScrollPages('tail');

      if (!container || !anchor || beforeTop === null) {
        this.isLoadingMore.set(false);
        return;
      }

      // Runs once Angular has removed the trimmed pages from the DOM, before the
      // browser paints them shifted, so the correction is never visible.
      afterNextRender({
        mixedReadWrite: () => {
          if (windowVersion !== this.infiniteScrollWindowVersion) {
            return;
          }
          if (layoutGen === this.readerLayoutGeneration()
            && this.scrollMode() === scrollModeAtStart
            && anchor.isConnected) {
            // Absolute, not +=: the new tail images have no height until they load,
            // so the trim can make the content shorter than scrollTop and the browser
            // clamps it before we get here.
            container.scrollTop = scrollTopBefore + this.contentTopOf(container, anchor) - beforeTop;
          }
          this.isLoadingMore.set(false);
        }
      }, { injector: this.injector });
    });
  }

  /**
   * First page image at or below the top edge of the viewport, restricted to
   * pages >= firstSurvivingPage so it is still in the DOM after a head trim.
   */
  private findInfiniteScrollAnchor(container: HTMLElement, firstSurvivingPage: number): HTMLImageElement | null {
    const viewportTop = container.getBoundingClientRect().top;
    const images = container.querySelectorAll<HTMLImageElement>('.infinite-scroll-wrapper img.page-image[data-page]');
    for (const img of images) {
      if (Number(img.dataset['page']) < firstSurvivingPage) continue;
      if (img.getBoundingClientRect().bottom > viewportTop) return img;
    }
    return null;
  }

  /**
   * Position of an element relative to the start of the scrolled content, i.e.
   * independent of the current scrollTop (including a browser clamp of it).
   */
  private contentTopOf(container: HTMLElement, el: HTMLElement): number {
    return el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
  }

  /**
   * Prefetch upward when the user scrolls near the top.
   * Preserves scroll position relative to the first previously visible page.
   */
  private loadPreviousPages(container: HTMLElement): void {
    if (this.isLoadingMore()) return;

    const first = this.infiniteScrollPages()[0];
    if (first === undefined || first <= 0) return;

    const anchorEl = container.querySelector<HTMLElement>(
      `.infinite-scroll-wrapper img.page-image[data-page="${first}"]`
    );
    if (!anchorEl) return;

    const beforeTop = anchorEl.getBoundingClientRect().top;

    this.isLoadingMore.set(true);
    const newFirst = Math.max(0, first - this.preloadCount);
    const added: number[] = [];
    for (let p = newFirst; p < first; p++) {
      added.push(p);
    }
    this.infiniteScrollPages.update(p => [...added, ...p]);
    this.trimInfiniteScrollPages('head');

    this.afterNextPaint(() => {
      const afterTop = anchorEl.getBoundingClientRect().top;
      container.scrollTop += afterTop - beforeTop;
      this.isLoadingMore.set(false);
    });
  }

  /**
   * Caps the infinite scroll DOM to INFINITE_SCROLL_MAX_DOM_PAGES pages.
   * When appending ('tail'), oldest pages at the head are dropped.
   * When prepending ('head'), newest pages at the tail are dropped.
   */
  private trimInfiniteScrollPages(growingSide: 'head' | 'tail'): void {
    const max = CbxReaderComponent.INFINITE_SCROLL_MAX_DOM_PAGES;
    if (this.infiniteScrollPages().length <= max) return;

    if (growingSide === 'tail') {
      this.infiniteScrollPages.update(p => p.slice(-max));
    } else {
      this.infiniteScrollPages.update(p => p.slice(0, max));
    }
  }

  private updateCurrentPageFromScroll(container: HTMLElement): void {
    const images = Array.from(
      container.querySelectorAll<HTMLElement>('.infinite-scroll-wrapper img.page-image[data-page]')
    );
    if (!images.length) return;

    const containerRect = container.getBoundingClientRect();
    const midY = containerRect.top + containerRect.height / 2;

    let best: HTMLElement | null = null;
    let bestDist = Number.MAX_VALUE;
    for (const img of images) {
      const rect = img.getBoundingClientRect();
      if (rect.bottom < containerRect.top || rect.top > containerRect.bottom) {
        continue;
      }
      const imgCenterY = rect.top + rect.height / 2;
      const dist = Math.abs(imgCenterY - midY);
      if (dist < bestDist) {
        bestDist = dist;
        best = img;
      }
    }

    if (!best) return;

    const attr = best.getAttribute('data-page');
    const newPage = attr != null ? parseInt(attr, 10) : NaN;
    if (Number.isNaN(newPage) || newPage === this.currentPage()) return;

    this.currentPage.set(newPage);
    this.progressSaveSubject$.next();
    this.updateSessionProgress();
    this.updateFooterPage();
  }

  getPageImageUrl(pageIndex: number): string {
    return this.cbxReaderService.getPageImageUrl(this.bookId()!, this.pages()[pageIndex], this.altBookType());
  }

  // ── Long-strip mode (Kavita-inspired) ──

  private initializeLongStrip(): void {
    this.longStripImages.set([]);
    this.longStripLoadedPages.clear();
    this.longStripAllImagesLoaded.set(false);
    this.longStripInitFinished.set(false);
    this.longStripIsScrolling.set(false);
    this.longStripPrevScrollTop = 0;

    // Prefetch pages around current position
    this.longStripPrefetchAround(this.currentPage());

    // Set up IntersectionObserver for page visibility tracking
    this.longStripIntersectionObserver = new IntersectionObserver(
      (entries) => this.longStripHandleIntersection(entries),
      { threshold: 0.01 }
    );

    const layoutGen = this.readerLayoutGeneration();
    setTimeout(() => {
      if (layoutGen !== this.readerLayoutGeneration()) return;
      this.longStripAttachScrollListeners();
      this.afterNextPaint(() => {
        if (layoutGen !== this.readerLayoutGeneration()) return;
        this.longStripWaitForImagesAndScroll(0, layoutGen);
      });
    }, 0);
  }

  private teardownLongStrip(): void {
    if (this.longStripIntersectionObserver) {
      this.longStripIntersectionObserver.disconnect();
      this.longStripIntersectionObserver = null;
    }
    this.longStripDetachScrollListeners();
    this.longStripImages.set([]);
    this.longStripLoadedPages.clear();
    this.longStripAllImagesLoaded.set(false);
    this.longStripInitFinished.set(false);
  }

  private longStripPrefetchAround(pageNum: number): void {
    const buffer = CbxReaderComponent.LONG_STRIP_BUFFER;
    const start = Math.max(0, pageNum - buffer);
    const end = Math.min(this.pages().length - 1, pageNum + buffer);

    for (let i = start; i <= end; i++) {
      if (!this.longStripLoadedPages.has(i)) {
        this.longStripLoadedPages.add(i);
        this.longStripImages.update(images => [...images, { src: this.getPageImageUrl(i), page: i }]);
      }
    }

    // Evict pages far from the current viewport to cap DOM size
    const evictionWindow = CbxReaderComponent.LONG_STRIP_EVICTION_WINDOW;
    const keepStart = Math.max(0, pageNum - evictionWindow);
    const keepEnd = Math.min(this.pages().length - 1, pageNum + evictionWindow);
    this.longStripImages.update(images => {
      const filtered = images.filter(item => {
        if (item.page >= keepStart && item.page <= keepEnd) return true;
        this.longStripLoadedPages.delete(item.page);
        return false;
      });
      // Keep sorted by page number
      return filtered.sort((a, b) => a.page - b.page);
    });
  }

  onLongStripImageLoad(event: Event, pageIndex: number): void {
    const img = event.target as HTMLImageElement;
    if (!img.naturalWidth || !img.naturalHeight) return;

    // Cache dimensions
    this.pageDimensionsCache.set(pageIndex, {
      width: img.naturalWidth,
      height: img.naturalHeight
    });

    // Attach intersection observer to track visibility
    if (this.longStripIntersectionObserver) {
      this.longStripIntersectionObserver.observe(img);
    }
  }

  /**
   * Positions the strip once the current page's image exists (matches infinite scroll: no smooth jump on mode switch).
   * Only waits for the active page, not the whole prefetch window.
   * Retries until the img node exists single finish() guarantees one scroll.
   */
  private longStripWaitForImagesAndScroll(attempt: number, layoutGen: number): void {
    if (layoutGen !== this.readerLayoutGeneration()) return;
    if (this.scrollMode() !== CbxScrollMode.LONG_STRIP) return;
    if (this.longStripInitFinished()) return;

    const container = this.getImageScrollContainer();
    if (!container) {
      if (attempt < 30) {
        requestAnimationFrame(() => this.longStripWaitForImagesAndScroll(attempt + 1, layoutGen));
      }
      return;
    }

    const img = container.querySelector<HTMLImageElement>(`img[data-page="${this.currentPage()}"]`);
    if (!img) {
      if (attempt < 30) {
        requestAnimationFrame(() => this.longStripWaitForImagesAndScroll(attempt + 1, layoutGen));
      }
      return;
    }

    const finish = (): void => {
      if (layoutGen !== this.readerLayoutGeneration()) return;
      if (this.longStripInitFinished()) return;
      this.longStripAllImagesLoaded.set(true);
      this.longStripDoScroll(this.currentPage(), 'instant', layoutGen);
      this.longStripInitFinished.set(true);
    };

    if (img.complete) {
      this.afterNextPaint(finish);
      return;
    }

    const scheduleFinish = (): void => this.afterNextPaint(finish);
    img.addEventListener('load', scheduleFinish, { once: true });
    img.addEventListener('error', scheduleFinish, { once: true });
  }

  /**
   * One-step scroll within a container avoids scrollIntoView + reflow (double teleport) on mode switches.
   */
  private snapScrollContainerToElement(
    container: HTMLElement,
    el: Element,
    block: 'start' | 'center'
  ): void {
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const delta =
      block === 'center'
        ? (eRect.top + eRect.height / 2) - (cRect.top + cRect.height / 2)
        : eRect.top - cRect.top;
    container.scrollTop += delta;
  }

  private longStripDoScroll(pageNum: number, behavior: ScrollBehavior = 'smooth', layoutGen?: number): void {
    const gen = layoutGen ?? this.readerLayoutGeneration();
    const container = this.getImageScrollContainer();
    const el = container?.querySelector(`img[data-page="${pageNum}"]`) ?? null;
    if (!container || !el) return;

    this.longStripIsScrolling.set(true);
    if (behavior === 'instant' || behavior === 'auto') {
      this.snapScrollContainerToElement(container, el, 'center');
    } else {
      el.scrollIntoView({ behavior, block: 'start', inline: 'nearest' });
    }

    const settleMs = behavior === 'instant' || behavior === 'auto' ? 80 : 600;
    setTimeout(() => {
      if (gen !== this.readerLayoutGeneration()) return;
      this.longStripIsScrolling.set(false);
    }, settleMs);
  }

  private longStripScrollToPage(pageNum: number, behavior: ScrollBehavior = 'smooth'): void {
    this.longStripPrefetchAround(pageNum);

    const layoutGen = this.readerLayoutGeneration();
    setTimeout(() => {
      if (layoutGen !== this.readerLayoutGeneration()) return;
      this.longStripDoScroll(pageNum, behavior, layoutGen);
    }, 50);
  }

  private longStripHandleIntersection(entries: IntersectionObserverEntry[]): void {
    if (!this.longStripAllImagesLoaded() || this.longStripIsScrolling()) return;

    for (const entry of entries) {
      if (entry.isIntersecting) {
        const pageAttr = entry.target.getAttribute('data-page');
        if (pageAttr != null) {
          const page = parseInt(pageAttr, 10);
          // Prefetch more images when a page enters the viewport
          this.longStripPrefetchAround(page);
        }
      }
    }
  }

  private longStripAttachScrollListeners(): void {
    const container = this.getImageScrollContainer();
    if (!container) return;

    this.longStripScrollHandler = () => {
      if (this.longStripScrollDebounceTimer) clearTimeout(this.longStripScrollDebounceTimer);
      this.longStripScrollDebounceTimer = setTimeout(() => {
        this.longStripOnScroll(container);
      }, 20);
    };

    const supportsScrollEnd = 'onscrollend' in document;
    this.longStripScrollEndHandler = () => {
      if (this.longStripScrollEndDebounceTimer) clearTimeout(this.longStripScrollEndDebounceTimer);
      this.longStripScrollEndDebounceTimer = setTimeout(() => {
        this.longStripOnScrollEnd(container);
      }, supportsScrollEnd ? 20 : 100);
    };

    container.addEventListener('scroll', this.longStripScrollHandler, { passive: true });
    container.addEventListener(
      supportsScrollEnd ? 'scrollend' : 'scroll',
      this.longStripScrollEndHandler,
      { passive: true }
    );
  }

  private longStripDetachScrollListeners(): void {
    const container = this.getImageScrollContainer();
    if (!container) return;

    if (this.longStripScrollHandler) {
      container.removeEventListener('scroll', this.longStripScrollHandler);
      this.longStripScrollHandler = null;
    }
    if (this.longStripScrollEndHandler) {
      container.removeEventListener('scrollend', this.longStripScrollEndHandler);
      container.removeEventListener('scroll', this.longStripScrollEndHandler);
      this.longStripScrollEndHandler = null;
    }
    if (this.longStripScrollDebounceTimer) {
      clearTimeout(this.longStripScrollDebounceTimer);
      this.longStripScrollDebounceTimer = null;
    }
    if (this.longStripScrollEndDebounceTimer) {
      clearTimeout(this.longStripScrollEndDebounceTimer);
      this.longStripScrollEndDebounceTimer = null;
    }
  }

  private longStripOnScroll(container: HTMLElement): void {
    const scrollTop = container.scrollTop;

    // Track direction
    if (scrollTop > this.longStripPrevScrollTop) {
      // scrolling down
    }
    this.longStripPrevScrollTop = scrollTop;

    // If performing a programmatic scroll, check if target is visible
    if (this.longStripIsScrolling()) {
      const target = container.querySelector(`img[data-page="${this.currentPage()}"]`);
      if (target && this.longStripIsElementVisible(target, container)) {
        this.longStripIsScrolling.set(false);
      }
    }

    this.updateContinuationHint(container);
  }

  private longStripOnScrollEnd(container: HTMLElement): void {
    if (this.longStripIsScrolling()) return;

    const images = Array.from(container.querySelectorAll<HTMLImageElement>('.long-strip-wrapper img[data-page]'));
    const closest = this.longStripFindClosestImage(images, container);

    if (closest) {
      const page = parseInt(closest.getAttribute('data-page') ?? '0', 10);
      if (page !== this.currentPage()) {
        this.currentPage.set(page);
        this.progressSaveSubject$.next();
        this.updateSessionProgress();
        this.updateFooterPage();
      }
    }

    this.updateContinuationHint(container);
  }

  private longStripFindClosestImage(images: HTMLImageElement[], container: HTMLElement): HTMLImageElement | null {
    let closest: HTMLImageElement | null = null;
    let closestDist = Number.MAX_VALUE;
    const containerRect = container.getBoundingClientRect();
    const midY = containerRect.top + containerRect.height / 2;

    for (const img of images) {
      const rect = img.getBoundingClientRect();
      if (rect.bottom < containerRect.top || rect.top > containerRect.bottom) {
        continue;
      }
      const imgCenterY = rect.top + rect.height / 2;
      const dist = Math.abs(imgCenterY - midY);
      if (dist < closestDist) {
        closestDist = dist;
        closest = img;
      }
    }

    return closest;
  }

  private longStripIsElementVisible(elem: Element, container: HTMLElement): boolean {
    const rect = elem.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    return rect.bottom >= containerRect.top && rect.top <= containerRect.bottom;
  }

  private updateViewerSetting(): void {
    const bookSetting: BookSetting = {
      cbxSettings: {
        pageSpread: this.pageSpread(),
        pageViewMode: this.pageViewMode(),
        fitMode: this.fitMode(),
        scrollMode: this.scrollMode(),
        backgroundColor: this.backgroundColor(),
        pageSplitOption: this.pageSplitOption(),
        brightness: this.brightness(),
        emulateBook: this.emulateBook(),
        clickToPaginate: this.clickToPaginate(),
        autoCloseMenu: this.autoCloseMenu(),
      }
    };
    this.bookService.updateViewerSetting(bookSetting, this.bookId()!).subscribe();
  }

  updateProgress(): void {
    if (!this.trackingEnabled) return;
    const percentage = this.pages().length > 0
      ? Math.round(((this.currentPage() + 1) / this.pages().length) * 1000) / 10
      : 0;

    this.bookService.saveCbxProgress(this.bookId()!, this.currentPage() + 1, percentage, this.bookFileId()!).subscribe();
  }

  private updateSessionProgress(): void {
    if (!this.trackingEnabled) return;
    const percentage = this.pages().length > 0
      ? Math.round(((this.currentPage() + 1) / this.pages().length) * 1000) / 10
      : 0;
    this.readingSessionService.updateProgress(
      (this.currentPage() + 1).toString(),
      percentage
    );
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.pages().length) return;

    const targetIndex = page - 1;
    if (targetIndex === this.currentPage()) return;

    this.currentPage.set(targetIndex);

    if (this.scrollMode() === CbxScrollMode.LONG_STRIP) {
      this.longStripPrefetchAround(targetIndex);
      this.longStripScrollToPage(targetIndex);
      this.updateProgress();
      this.updateSessionProgress();
      this.updateFooterPage();
    } else if (this.scrollMode() === CbxScrollMode.INFINITE) {
      this.ensurePageLoaded(targetIndex);
      this.scrollToPage(targetIndex);
      this.updateProgress();
      this.updateSessionProgress();
      this.updateFooterPage();
    } else {
      this.alignCurrentPageToParity();
      this.transitionToNewPage();
      this.updateProgress();
      this.updateSessionProgress();
      this.updateFooterPage();
    }
  }

  firstPage(): void {
    this.goToPage(1);
  }

  lastPage(): void {
    this.goToPage(this.pages().length);
  }

  private scrollToPage(pageIndex: number, behavior: ScrollBehavior = 'smooth'): void {
    this.ensurePageLoaded(pageIndex);

    const layoutGen = this.readerLayoutGeneration();
    setTimeout(() => {
      if (layoutGen !== this.readerLayoutGeneration()) return;
      const container = this.getImageScrollContainer();
      if (!container) return;

      const targetImage = container.querySelector<HTMLElement>(
        `.infinite-scroll-wrapper img.page-image[data-page="${pageIndex}"]`
      );

      if (targetImage) {
        targetImage.scrollIntoView({ behavior, block: 'start' });
      } else if (behavior === 'auto') {
        container.scrollTop = 0;
      }
    }, 50);
  }

  private ensurePageLoaded(pageIndex: number): void {
    if (this.infiniteScrollPages().includes(pageIndex)) return;

    const pages: number[] = [];
    // Load a window around the target page
    const startIndex = Math.max(0, pageIndex - 1);
    const endIndex = Math.min(pageIndex + this.preloadCount + 1, this.pages().length);

    for (let i = startIndex; i < endIndex; i++) {
      pages.push(i);
    }
    // Replacing the window wholesale invalidates any in-flight loadMorePages() append
    // (e.g. jumping to a page via goToPage while auto-loading near the scroll edge).
    this.infiniteScrollWindowVersion++;
    this.infiniteScrollPages.set(pages);
    this.isLoadingMore.set(false);
  }

  onImageClick(): void {
    this.visibilityManager.togglePinned();
    this.scheduleAutoCloseMenu();
  }

  private scheduleAutoCloseMenu(): void {
    if (!this.autoCloseMenu()) return;
    if (this.autoCloseMenuTimer) {
      clearTimeout(this.autoCloseMenuTimer);
    }
    this.autoCloseMenuTimer = setTimeout(() => {
      this.visibilityManager.unpinIfPinned();
      this.autoCloseMenuTimer = null;
    }, CbxReaderComponent.AUTO_CLOSE_MENU_TIMEOUT);
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyDown(event: KeyboardEvent) {
    // Ignore if typing in input/textarea
    const target = event.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
      return;
    }

    const isRtl = this.readingDirection() === CbxReadingDirection.RTL;

    switch (event.key) {
      case 'ArrowRight':
        if (isRtl) {
          this.previousPage();
        } else {
          this.nextPage();
        }
        event.preventDefault();
        break;
      case 'ArrowLeft':
        if (isRtl) {
          this.nextPage();
        } else {
          this.previousPage();
        }
        event.preventDefault();
        break;
      case ' ':
        event.preventDefault();
        if (event.shiftKey) {
          this.previousPage();
        } else {
          this.nextPage();
        }
        break;
      case 'Home':
        event.preventDefault();
        this.firstPage();
        break;
      case 'End':
        event.preventDefault();
        this.lastPage();
        break;
      case 'PageUp':
        event.preventDefault();
        this.previousPage();
        break;
      case 'PageDown':
        event.preventDefault();
        this.nextPage();
        break;
      case 'f':
      case 'F':
        event.preventDefault();
        this.toggleFullscreen();
        break;
      case 'd':
      case 'D':
        event.preventDefault();
        this.toggleReadingDirection();
        break;
      case 'p':
      case 'P':
        event.preventDefault();
        this.toggleSlideshow();
        break;
      case 'm':
      case 'M':
        event.preventDefault();
        this.isMagnifierActive.set(!this.isMagnifierActive());
        if (!this.isMagnifierActive()) {
          this.hideMagnifier();
        }
        this.headerService.updateState({ isMagnifierActive: this.isMagnifierActive() });
        break;
      case '+':
      case '=':
        if (this.isMagnifierActive()) {
          event.preventDefault();
          this.cycleMagnifierZoom(1);
        }
        break;
      case '-':
        if (this.isMagnifierActive()) {
          event.preventDefault();
          this.cycleMagnifierZoom(-1);
        }
        break;
      case ']':
        if (this.isMagnifierActive()) {
          event.preventDefault();
          this.cycleMagnifierLensSize(1);
        }
        break;
      case '[':
        if (this.isMagnifierActive()) {
          event.preventDefault();
          this.cycleMagnifierLensSize(-1);
        }
        break;
      case '?':
        event.preventDefault();
        this.showShortcutsHelp.set(true);
        break;
      case 'Escape':
        if (this.isMagnifierActive()) {
          this.isMagnifierActive.set(false);
          this.hideMagnifier();
          this.headerService.updateState({ isMagnifierActive: false });
        } else if (this.showShortcutsHelp()) {
          this.showShortcutsHelp.set(false);
        } else if (this.showNoteDialog()) {
          this.showNoteDialog.set(false);
        } else if (this.showQuickSettings()) {
          this.quickSettingsService.close();
        } else if (this.isFullscreen()) {
          this.exitFullscreen();
        }
        break;
    }
  }

  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    this.isFullscreen.set(!!document.fullscreenElement);
    this.headerService.updateState({ isFullscreen: this.isFullscreen(), isSlideshowActive: this.isSlideshowActive() });
  }

  @HostListener('touchstart', ['$event'])
  onTouchStart(event: TouchEvent) {
    this.lastTouchTime = performance.now();
    this.touchStartX = event.changedTouches[0].screenX;
    this.touchStartY = event.changedTouches[0].screenY;
    this.touchStartScrollLeft = this.getImageScrollContainer()?.scrollLeft ?? 0;
    this.touchMoveCount = 0;
  }

  @HostListener('touchmove')
  onTouchMove() {
    this.touchMoveCount++;
  }

  @HostListener('touchend', ['$event'])
  onTouchEnd(event: TouchEvent) {
    this.lastTouchTime = performance.now();
    // Filter tremor/jitter: ignore if fewer than 3 move events
    if (this.touchMoveCount >= 3) {
      this.handleSwipeGesture(event.changedTouches[0]);
    }
  }

  @HostListener('mousedown', ['$event'])
  onMouseDown(event: MouseEvent): void {
    if (performance.now() - this.lastTouchTime < CbxReaderComponent.TOUCH_MOUSE_EMULATION_MS) return;
    if (event.button !== 0 || this.isMagnifierActive() || !this.isOnPage(event.target)) return;
    if (event.target instanceof Element && event.target.closest('button, a, input, select, textarea')) return;
    if (!this.canPanPage()) return;

    // Stops the browser's native image drag and text selection.
    event.preventDefault();
    this.mouseDrag = {startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false};
    this.getImageScrollContainer()?.classList.add('is-dragging');
  }

  @HostListener('document:mouseup')
  onMouseUp(): void {
    if (!this.mouseDrag) return;
    if (this.mouseDrag.moved) {
      this.suppressClicksUntil = performance.now() + CbxReaderComponent.DRAG_CLICK_SUPPRESS_MS;
    }
    this.endMouseDrag();
  }

  private updateMouseDrag(event: MouseEvent): void {
    const drag = this.mouseDrag;
    if (!drag) return;
    // The button was released where we never saw mouseup (e.g. focus left the window): drop the drag.
    if (!isPrimaryButtonHeld(event)) {
      this.endMouseDrag();
      return;
    }
    const container = this.getImageScrollContainer();
    if (container) {
      container.scrollLeft -= event.clientX - drag.lastX;
      container.scrollTop -= event.clientY - drag.lastY;
    }
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.moved ||= Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > CbxReaderComponent.DRAG_THRESHOLD_PX;
  }

  private endMouseDrag(): void {
    this.mouseDrag = null;
    this.getImageScrollContainer()?.classList.remove('is-dragging');
  }

  /** Pan only starts on the page area, not header/footer/sidebar. */
  private isOnPage(target: EventTarget | null): boolean {
    return target instanceof Node && !!this.getImageScrollContainer()?.contains(target);
  }

  private canPanPage(): boolean {
    const container = this.getImageScrollContainer();
    return !!container && (
      container.scrollWidth > container.clientWidth + 1 || container.scrollHeight > container.clientHeight + 1
    );
  }

  private refreshPanCursor(): void {
    this.getImageScrollContainer()?.classList.toggle('can-pan', !this.isMagnifierActive() && this.canPanPage());
  }

  @HostListener('window:resize')
  onResize() {
    // Only width changes invalidate zoom (the mobile URL bar only resizes height).
    if (window.innerWidth !== this.lastWindowWidth) {
      this.lastWindowWidth = window.innerWidth;
      this.pageZoom.reset();
    }
    this.refreshPanCursor();
    this.visibilityManager.updateWindowHeight(window.innerHeight);
    this.enforcePortraitSinglePageView();
  }

  @HostListener('document:mousemove', ['$event'])
  onMouseMove(event: MouseEvent): void {
    this.lastMouseEvent = event;
    if (this.mouseDrag) {
      this.updateMouseDrag(event);
    } else {
      this.refreshPanCursor();
    }
    this.visibilityManager.handleMouseMove(event.clientY);
    if (this.isMagnifierActive()) {
      this.updateMagnifier(event);
    }
  }

  @HostListener('document:mouseleave')
  onMouseLeave(): void {
    this.visibilityManager.handleMouseLeave();
    if (this.isMagnifierActive()) {
      this.hideMagnifier();
    }
  }

  onHeaderHovered(hovered: boolean): void {
    this.visibilityManager.setHeaderHovered(hovered);
  }

  onFooterHovered(hovered: boolean): void {
    this.visibilityManager.setFooterHovered(hovered);
  }

  private handleSwipeGesture(touch: Touch) {
    if (this.scrollMode() === CbxScrollMode.INFINITE || this.scrollMode() === CbxScrollMode.LONG_STRIP) return;

    const delta = touch.screenX - this.touchStartX;
    const isSwipe = isPageTurnSwipe({
      deltaX: delta,
      deltaY: touch.screenY - this.touchStartY,
      scrollDeltaX: (this.getImageScrollContainer()?.scrollLeft ?? 0) - this.touchStartScrollLeft,
      threshold: Math.min(75, window.innerWidth * 0.1),
    });
    if (!isSwipe) return;

    const isRtl = this.readingDirection() === CbxReadingDirection.RTL;
    const shouldGoNext = isRtl ? delta > 0 : delta < 0;
    const shouldGoPrev = !shouldGoNext;

    // Double-action prevention: at boundaries, require two consecutive swipes
    if (shouldGoNext && this.currentPage() >= this.pages().length - 1) {
      if (!this.hasHitRightScroll()) {
        this.hasHitRightScroll.set(true);
        return;
      }
    }
    if (shouldGoPrev && this.currentPage() <= 0) {
      if (!this.hasHitZeroScroll()) {
        this.hasHitZeroScroll.set(true);
        return;
      }
    }

    // Reset boundary flags on successful navigation
    this.resetSwipeBoundaryHits();

    if (shouldGoNext) {
      this.nextPage();
    } else {
      this.previousPage();
    }
  }

  private enforcePortraitSinglePageView() {
    if (this.isPhonePortrait() && this.isTwoPageView()) {
      this.pageViewMode.set(CbxPageViewMode.SINGLE_PAGE);
      this.quickSettingsService.setPageViewMode(this.pageViewMode());
      this.footerService.setTwoPageView(false);
      this.updateViewerSetting();
    }
  }

  private isPhonePortrait(): boolean {
    return window.innerWidth < 768 && window.innerHeight > window.innerWidth;
  }

  navigateToPreviousBook(): void {
    if (this.previousBookInSeries()) {
      this.endReadingSession();
      const readerPath = this.trackingEnabled ? '/cbx-reader/book' : '/cbx-reader/incognito/book';
      this.router.navigate([readerPath, this.previousBookInSeries()?.id], {replaceUrl: true});
    }
  }

  navigateToNextBook(): void {
    if (this.nextBookInSeries()) {
      this.endReadingSession();
      const readerPath = this.trackingEnabled ? '/cbx-reader/book' : '/cbx-reader/incognito/book';
      this.router.navigate([readerPath, this.nextBookInSeries()?.id], {replaceUrl: true});
    }
  }

  private loadSeriesNavigation(book: Book, seriesName: string): void {
    from(this.findSeriesNeighbours(book.id, seriesName))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
      next: (neighbours) => {
        if (this.currentBook()?.id !== book.id) {
          return;
        }

        if (!neighbours) {
          console.warn('[SeriesNav] Current book not found in series');
          return;
        }

        this.previousBookInSeries.set(neighbours.previous);
        this.nextBookInSeries.set(neighbours.next);

        this.footerService.setSeriesBooks(this.previousBookInSeries(), this.nextBookInSeries());
        this.footerService.setHasSeries(true);
      },
      error: (err) => {
        console.error('[SeriesNav] Failed to load series information:', err);
      }
    });
  }

  private async findSeriesNeighbours(bookId: number, seriesName: string): Promise<{previous: Book | null; next: Book | null} | null> {
    const seriesIds = await this.queryClient.query(this.bookQuery.ids({facets: {series: {include: [seriesName], exclude: []}}, sort: SERIES_SORT}));
    const index = seriesIds.indexOf(bookId);
    if (index === -1) {
      return null;
    }

    const loadBook = (id: number | undefined) => id === undefined ? Promise.resolve(null) : this.bookService.ensureBookDetail(id, false);
    const [previous, next] = await Promise.all([loadBook(seriesIds[index - 1]), loadBook(seriesIds[index + 1])]);
    return {previous, next};
  }

  getBookDisplayTitle(book: Book | null): string {
    if (!book) return '';
    const parts: string[] = [];
    if (book.metadata?.seriesNumber) {
      parts.push(`#${book.metadata.seriesNumber}`);
    }
    const title = book.metadata?.title || book.fileName;
    if (title) {
      parts.push(title);
    }
    if (book.metadata?.subtitle) {
      parts.push(book.metadata.subtitle);
    }
    return parts.join(' - ');
  }

  // Fullscreen methods
  toggleFullscreen(): void {
    if (this.isFullscreen()) {
      this.exitFullscreen();
    } else {
      this.enterFullscreen();
    }
  }

  private enterFullscreen(): void {
    const elem = document.documentElement;
    if (elem.requestFullscreen) {
      void elem.requestFullscreen().catch(() => undefined);
    }
  }

  private exitFullscreen(): void {
    if (document.exitFullscreen) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }

  // Reading direction methods
  toggleReadingDirection(): void {
    const newDirection = this.readingDirection() === CbxReadingDirection.LTR
      ? CbxReadingDirection.RTL
      : CbxReadingDirection.LTR;
    this.onReadingDirectionChange(newDirection);
  }

  onReadingDirectionChange(direction: CbxReadingDirection): void {
    this.readingDirection.set(direction);
    this.quickSettingsService.setReadingDirection(direction);
  }

  // Slideshow methods
  toggleSlideshow(): void {
    if (this.isSlideshowActive()) {
      this.stopSlideshow();
    } else {
      this.startSlideshow();
    }
  }

  startSlideshow(): void {
    if (this.currentPage() >= this.pages().length - 1) return;

    this.isSlideshowActive.set(true);
    this.headerService.updateState({ isFullscreen: this.isFullscreen(), isSlideshowActive: true });

    this.slideshowTimer = setInterval(() => {
      if (this.currentPage() < this.pages().length - 1) {
        this.advancePage(1);
      } else {
        this.stopSlideshow();
      }
    }, this.slideshowInterval());
  }

  stopSlideshow(): void {
    if (this.slideshowTimer) {
      clearInterval(this.slideshowTimer);
      this.slideshowTimer = null;
    }
    this.isSlideshowActive.set(false);
    this.headerService.updateState({ isFullscreen: this.isFullscreen(), isSlideshowActive: false });
  }

  private pauseSlideshowOnInteraction(): void {
    if (this.isSlideshowActive()) {
      this.stopSlideshow();
    }
  }

  onSlideshowIntervalChange(interval: CbxSlideshowInterval): void {
    this.slideshowInterval.set(interval);
    this.quickSettingsService.setSlideshowInterval(interval);

    // Restart slideshow with new interval if active
    if (this.isSlideshowActive()) {
      this.stopSlideshow();
      this.startSlideshow();
    }
  }

  onMagnifierZoomChange(zoom: CbxMagnifierZoom): void {
    this.magnifierZoom.set(zoom);
    this.quickSettingsService.setMagnifierZoom(zoom);
    this.refreshMagnifier();
  }

  onMagnifierLensSizeChange(size: CbxMagnifierLensSize): void {
    this.magnifierLensSize.set(size);
    this.quickSettingsService.setMagnifierLensSize(size);
    this.refreshMagnifier();
  }

  private refreshMagnifier(): void {
    if (this.isMagnifierActive() && this.lastMouseEvent) {
      this.updateMagnifier(this.lastMouseEvent);
    }
  }

  private cycleMagnifierZoom(direction: 1 | -1): void {
    const values = Object.values(CbxMagnifierZoom).filter(v => typeof v === 'number') as number[];
    values.sort((a, b) => a - b);
    const currentIndex = values.indexOf(this.magnifierZoom());
    const newIndex = currentIndex + direction;
    if (newIndex >= 0 && newIndex < values.length) {
      this.onMagnifierZoomChange(values[newIndex]);
    }
  }

  private cycleMagnifierLensSize(direction: 1 | -1): void {
    const values = Object.values(CbxMagnifierLensSize).filter(v => typeof v === 'number') as number[];
    values.sort((a, b) => a - b);
    const currentIndex = values.indexOf(this.magnifierLensSize());
    const newIndex = currentIndex + direction;
    if (newIndex >= 0 && newIndex < values.length) {
      this.onMagnifierLensSizeChange(values[newIndex]);
    }
  }

  // Double-tap zoom
  onImageDoubleClick(event: MouseEvent): void {
    if (this.scrollMode() === CbxScrollMode.PAGINATED) {
      // Zooms where you tapped without touching the saved fit mode; again returns to fit.
      this.pageZoom.zoomTo(this.pageZoom.isZoomed ? CBX_MIN_ZOOM : CBX_DOUBLE_TAP_ZOOM, toPoint(event));
      this.refreshPanCursor();
      return;
    }
    if (this.originalFitMode === null) {
      // Store current fit mode and switch to actual size
      this.originalFitMode = this.fitMode();
      this.onFitModeChange(CbxFitMode.ACTUAL_SIZE);
    } else {
      // Restore original fit mode
      this.onFitModeChange(this.originalFitMode);
      this.originalFitMode = null;
    }
  }

  // Double page detection
  onPageImageLoad(event: Event, pageIndex: number): void {
    const img = event.target as HTMLImageElement;
    if (img.naturalWidth && img.naturalHeight) {
      this.pageDimensionsCache.set(pageIndex, {
        width: img.naturalWidth,
        height: img.naturalHeight
      });
    }
    this.imagesLoaded.set(true);
  }

  isSpreadPage(pageIndex: number): boolean {
    // Prefer backend-provided dimensions
    if (this.pageDimensions().length > pageIndex) {
      return this.pageDimensions()[pageIndex].wide;
    }
    // Fallback to client-side cache
    const dims = this.pageDimensionsCache.get(pageIndex);
    if (!dims) return false;
    return dims.width > dims.height * 1.5;
  }

  shouldShowSinglePage(pageIndex: number): boolean {
    return this.isTwoPageView() && this.isSpreadPage(pageIndex);
  }

  shouldUseCanvasRenderer(): boolean {
    if (this.pageSplitOption() === CbxPageSplitOption.NO_SPLIT) return false;
    if (!this.pageViewMode() || this.isTwoPageView()) return false;
    return this.isSpreadPage(this.currentPage()) && this.canvasSplitState() !== 'NO_SPLIT';
  }

  onClickZonePrev(event: Event): void {
    event.stopPropagation();
    if (this.scrollMode() === CbxScrollMode.INFINITE) {
      const container = this.getImageScrollContainer();
      if (container) {
        container.scrollBy({ top: -container.clientHeight * 0.9, behavior: 'smooth' });
      }
    } else {
      this.previousPage();
    }
  }

  onClickZoneNext(event: Event): void {
    event.stopPropagation();
    if (this.scrollMode() === CbxScrollMode.INFINITE) {
      const container = this.getImageScrollContainer();
      if (container) {
        container.scrollBy({ top: container.clientHeight * 0.9, behavior: 'smooth' });
      }
    } else {
      this.nextPage();
    }
  }

  onClickZoneMenu(event: Event): void {
    event.stopPropagation();
    this.onImageClick();
  }

  private updateMagnifier(event: MouseEvent): void {
    const el = this.magnifierLensRef()?.nativeElement;
    if (!el) return;

    const lensSize = this.magnifierLensSize() as number;
    const zoom = this.magnifierZoom() as number;

    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!(target instanceof HTMLImageElement) || !target.classList.contains('page-image')) {
      el.style.display = 'none';
      return;
    }

    if (!target.naturalWidth || !target.naturalHeight) {
      el.style.display = 'none';
      return;
    }

    const imgRect = target.getBoundingClientRect();
    const scale = Math.min(imgRect.width / target.naturalWidth, imgRect.height / target.naturalHeight);
    const renderedWidth = target.naturalWidth * scale;
    const renderedHeight = target.naturalHeight * scale;
    const imgOffsetX = (imgRect.width - renderedWidth) / 2;
    const imgOffsetY = (imgRect.height - renderedHeight) / 2;

    const relX = (event.clientX - imgRect.left - imgOffsetX) / renderedWidth;
    const relY = (event.clientY - imgRect.top - imgOffsetY) / renderedHeight;

    if (relX < 0 || relX > 1 || relY < 0 || relY > 1) {
      el.style.display = 'none';
      return;
    }

    const bgWidth = renderedWidth * zoom;
    const bgHeight = renderedHeight * zoom;
    const bgPosX = -(relX * bgWidth - lensSize / 2);
    const bgPosY = -(relY * bgHeight - lensSize / 2);

    el.style.display = 'block';
    el.style.width = `${lensSize}px`;
    el.style.height = `${lensSize}px`;
    el.style.transform = `translate(${event.clientX - lensSize / 2}px, ${event.clientY - lensSize / 2}px)`;
    el.style.backgroundImage = `url('${target.src}')`;
    el.style.backgroundSize = `${bgWidth}px ${bgHeight}px`;
    el.style.backgroundPosition = `${bgPosX}px ${bgPosY}px`;
  }

  private hideMagnifier(): void {
    const el = this.magnifierLensRef()?.nativeElement;
    if (el) {
      el.style.display = 'none';
    }
  }

  // Shortcuts help dialog
  onShortcutsHelpClose(): void {
    this.showShortcutsHelp.set(false);
  }



  ngOnDestroy(): void {
    this.stopSlideshow();
    if (this.infiniteScrollPageDebounceTimer) {
      clearTimeout(this.infiniteScrollPageDebounceTimer);
      this.infiniteScrollPageDebounceTimer = null;
    }
    this.teardownLongStrip();
    this.endReadingSession();
    this.wakeLockService.disable();
    if (this.autoCloseMenuTimer) {
      clearTimeout(this.autoCloseMenuTimer);
    }

    // Release all preloaded image memory
    for (const img of this.preloadedImages.values()) {
      img.onload = null;
      img.onerror = null;
    }
    this.preloadedImages.clear();

    // Clear infinite scroll DOM references
    this.infiniteScrollPages.set([]);
    this.currentImageUrls.set([]);
    this.previousImageUrls.set([]);
  }

  private resetPaginatedScroll(): void {
    const container = this.getImageScrollContainer();
    if (container) {
      container.scrollTop = 0;
      container.scrollLeft = 0;
    }
  }

  private endReadingSession(): void {
    if (this.trackingEnabled && this.readingSessionService.isSessionActive()) {
      const percentage = this.pages().length > 0 ? Math.round(((this.currentPage() + 1) / this.pages().length) * 1000) / 10 : 0;
      this.readingSessionService.endSession((this.currentPage() + 1).toString(), percentage);
    }
  }

  private updateBookmarkState(): void {
    this.isCurrentPageBookmarked.set(this.sidebarService.isPageBookmarked(this.currentPage() + 1));
  }

  toggleBookmark(): void {
    this.sidebarService.toggleBookmark(this.currentPage() + 1);
  }

  private updateNotesState(): void {
    this.currentPageHasNotes.set(this.sidebarService.pageHasNotes(this.currentPage() + 1));
  }

  openNoteDialog(): void {
    this.editingNote.set(null);
    this.noteDialogData.set({
      pageNumber: this.currentPage() + 1
    });
    this.showNoteDialog.set(true);
  }

  private openNoteDialogForEdit(note: BookNoteV2): void {
    this.editingNote.set(note);
    this.noteDialogData.set({
      pageNumber: parseInt(note.cfi, 10) || this.currentPage() + 1,
      noteId: note.id,
      noteContent: note.noteContent,
      color: note.color
    });
    this.showNoteDialog.set(true);
  }

  onNoteSave(result: CbxNoteDialogResult): void {
    if (this.editingNote()) {
      this.sidebarService.updateNote(this.editingNote()!.id, result.noteContent, result.color);
    } else if (this.noteDialogData()) {
      this.sidebarService.createNote(this.noteDialogData()!.pageNumber, result.noteContent, result.color);
    }
    this.showNoteDialog.set(false);
    this.noteDialogData.set(null);
    this.editingNote.set(null);
  }

  onNoteCancel(): void {
    this.showNoteDialog.set(false);
    this.noteDialogData.set(null);
    this.editingNote.set(null);
  }
}
