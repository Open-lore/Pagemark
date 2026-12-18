import {describe, expect, it, vi} from 'vitest';

import {CbxReaderComponent} from './cbx-reader.component';

describe('CBX tracking', () => {
  function makeComponent(trackingEnabled: boolean) {
    const bookService = {saveCbxProgress: vi.fn(() => ({subscribe: vi.fn()}))};
    const readingSessionService = {
      updateProgress: vi.fn(),
      isSessionActive: vi.fn(() => true),
      endSession: vi.fn(),
    };
    const component = Object.create(CbxReaderComponent.prototype) as {
      trackingEnabled: boolean;
      bookService: typeof bookService;
      readingSessionService: typeof readingSessionService;
      router: {navigate: ReturnType<typeof vi.fn>};
      pages: () => number[];
      currentPage: () => number;
      bookId: () => number;
      bookFileId: () => number;
      previousBookInSeries: () => {id: number} | null;
      nextBookInSeries: () => {id: number} | null;
      updateProgress(): void;
      updateSessionProgress(): void;
      endReadingSession(): void;
      navigateToPreviousBook(): void;
      navigateToNextBook(): void;
    };
    component.trackingEnabled = trackingEnabled;
    component.bookService = bookService;
    component.readingSessionService = readingSessionService;
    component.router = {navigate: vi.fn()};
    component.pages = () => [0, 1, 2, 3];
    component.currentPage = () => 1;
    component.bookId = () => 17;
    component.bookFileId = () => 23;
    component.previousBookInSeries = () => ({id: 16});
    component.nextBookInSeries = () => ({id: 18});
    return {component, bookService, readingSessionService};
  }

  it('skips progress and session persistence in peek mode', () => {
    const {component, bookService, readingSessionService} = makeComponent(false);

    component.updateProgress();
    component.updateSessionProgress();
    component.endReadingSession();

    expect(bookService.saveCbxProgress).not.toHaveBeenCalled();
    expect(readingSessionService.updateProgress).not.toHaveBeenCalled();
    expect(readingSessionService.isSessionActive).not.toHaveBeenCalled();
    expect(readingSessionService.endSession).not.toHaveBeenCalled();
  });

  it('persists progress and session updates when tracking is enabled', () => {
    const {component, bookService, readingSessionService} = makeComponent(true);

    component.updateProgress();
    component.updateSessionProgress();
    component.endReadingSession();

    expect(bookService.saveCbxProgress).toHaveBeenCalledWith(17, 2, 50, 23);
    expect(readingSessionService.updateProgress).toHaveBeenCalledWith('2', 50);
    expect(readingSessionService.endSession).toHaveBeenCalledWith('2', 50);
  });

  it('keeps incognito mode when navigating between books in a series', () => {
    const {component} = makeComponent(false);

    component.navigateToPreviousBook();
    component.navigateToNextBook();

    expect(component.router.navigate).toHaveBeenNthCalledWith(1, ['/cbx-reader/incognito/book', 16], {replaceUrl: true});
    expect(component.router.navigate).toHaveBeenNthCalledWith(2, ['/cbx-reader/incognito/book', 18], {replaceUrl: true});
  });
});

// NOTE(frontend-seam): Real coverage here needs seams around image preloading, fullscreen,
// touch/mouse/keyboard browser events, and the CBX header/sidebar/footer service graph so the
// reader can be tested without reproducing the full interactive runtime.
describe.skip('CbxReaderComponent', () => {
  it('needs an interaction-runtime seam to verify pagination, reader controls, and bookmark/note state', () => {
    // TODO(seam): Cover page transitions and control wiring once browser-event and image-loading dependencies are abstracted.
  });

  it('needs a session-and-route seam to verify startup, teardown, and series-navigation behavior deterministically', () => {
    // TODO(seam): Cover progress persistence and route-driven loading after introducing testable adapters around the reader runtime.
  });
});
