import {MetadataCatalogService} from '../../../../../shared/metadata/metadata-catalog.service';
import {METADATA_PROVIDER_LIST} from '../../../../../shared/metadata/metadata-providers';
import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {BehaviorSubject, of, throwError} from 'rxjs';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {ConfirmationService, MessageService, MenuItem} from '@openng/optimus-ui/api';
import {TranslocoService} from '@jsverse/transloco';

import {Book, BookFile, BookMetadata, ReadStatus} from '../../../../book/model/book.model';
import {BookService} from '../../../../book/service/book.service';
import {BookFileService} from '../../../../book/service/book-file.service';
import {AppSettings} from '../../../../../shared/model/app-settings.model';
import {AppSettingsService} from '../../../../../shared/service/app-settings.service';
import {UrlHelperService} from '../../../../../shared/service/url-helper.service';
import {UserService} from '../../../../settings/user-management/user.service';
import {EmailService} from '../../../../settings/email-v2/email.service';
import {BookDialogHelperService} from '../../../../book/service/book-dialog-helper.service';
import {LibraryService} from '../../../../book/service/library.service';
import {TaskHelperService} from '../../../../settings/task-management/task-helper.service';
import {QueryClient} from '@tanstack/angular-query';
import {AuthorQueryService} from '../../../../author/data/author-query.service';
import {Router} from '@angular/router';
import {BookNavigationService} from '../../../../book/service/book-navigation.service';
import {BookMetadataHostService} from '../../../../../shared/service/book-metadata-host.service';
import {MetadataViewerComponent} from './metadata-viewer.component';

interface CurrentUser {
  permissions?: {
    canManageLibrary?: boolean;
    canUpload?: boolean;
    canEmailBook?: boolean;
    canDeleteBook?: boolean;
    admin?: boolean;
  };
  userSettings?: {
    metadataCenterViewMode?: 'route' | 'dialog';
  };
}

interface ConfirmationLike {
  message?: string;
  header?: string;
  accept?: () => void;
}

describe('MetadataViewerComponent', () => {
  let langChanges: BehaviorSubject<string>;
  const providers = signal(METADATA_PROVIDER_LIST);
  const currentUser = signal<CurrentUser | null>(null);
  const appSettings = signal<AppSettings | null>(null);
  const navigationState = signal(false);
  const canNavigatePrevious = signal(false);
  const canNavigateNext = signal(false);
  const currentPosition = signal<{ current: number; total: number } | null>(null);

  const readBook = vi.fn();
  const togglePhysicalFlag = vi.fn(() => of(void 0));
  const deleteBooks = vi.fn(() => of(void 0));
  const updateDateFinished = vi.fn(() => of(void 0));
  const updateBookReadStatus = vi.fn(() => of(void 0));
  const resetProgress = vi.fn(() => of(void 0));
  const updatePersonalRating = vi.fn(() => of(void 0));
  const resetPersonalRating = vi.fn(() => of(void 0));

  const downloadFile = vi.fn();
  const downloadAdditionalFile = vi.fn();
  const downloadAllFiles = vi.fn();
  const deleteAdditionalFile = vi.fn(() => of(void 0));
  const deleteBookFile = vi.fn(() => of(void 0));
  const detachBookFile = vi.fn(() => of(void 0));

  const openAdditionalFileUploaderDialog = vi.fn(() => Promise.resolve(null));
  const openCustomSendDialog = vi.fn(() => Promise.resolve(null));
  const openBookFileAttacherDialog = vi.fn(() => Promise.resolve(null));
  const openFileMoverDialog = vi.fn(() => Promise.resolve(null));
  const openShelfAssignerDialog = vi.fn(() => Promise.resolve(null));

  const emailBookQuick = vi.fn(() => of(void 0));
  const emailBookToKindle = vi.fn(() => of(void 0));
  const refreshMetadataTask = vi.fn(() => of(void 0));

  const findLibraryById = vi.fn(() => ({allowedFormats: ['PDF', 'EPUB']}));
  const switchBook = vi.fn();
  const updateCurrentBook = vi.fn();
  const previousBookId = vi.fn();
  const nextBookId = vi.fn();
  const routerNavigate = vi.fn(() => Promise.resolve(true));

  let lastConfirmation: ConfirmationLike | null = null;
  const confirm = vi.fn((confirmation: ConfirmationLike) => {
    lastConfirmation = confirmation;
  });
  const messageAdd = vi.fn();
  const translate = vi.fn((key: string, params?: Record<string, unknown>) => {
    const translatedKey = langChanges.value === 'en' ? key : `${langChanges.value}:${key}`;
    if (!params) {
      return translatedKey;
    }
    return `${translatedKey}:${Object.entries(params).map(([paramKey, value]) => `${paramKey}=${String(value)}`).join(',')}`;
  });
  const getCoverUrl = vi.fn((bookId: number, updatedOn?: string) => `cover:${bookId}:${updatedOn ?? 'none'}`);
  const getAudiobookCoverUrl = vi.fn((bookId: number, updatedOn?: string) => `audio:${bookId}:${updatedOn ?? 'none'}`);
  const getThumbnailUrl = vi.fn((bookId: number, updatedOn?: string) => `thumb:${bookId}:${updatedOn ?? 'none'}`);

  function createFile(
    id: number,
    overrides: Partial<BookFile> = {},
  ): BookFile {
    return {
      id,
      bookId: 21,
      fileName: `file-${id}.epub`,
      filePath: `/books/file-${id}.epub`,
      fileSizeKb: 100,
      ...overrides,
    };
  }

  function createMetadata(overrides: Partial<BookMetadata> = {}): BookMetadata {
    return {
      bookId: 21,
      title: 'Original Title',
      authors: ['Alice'],
      coverUpdatedOn: '2026-03-26',
      audiobookCoverUpdatedOn: '2026-03-26',
      ...overrides,
    };
  }

  function createBook(
    overrides: Partial<Book> = {},
    metadataOverrides: Partial<BookMetadata> = {},
  ): Book {
    return {
      id: 21,
      libraryId: 1,
      libraryName: 'Library',
      metadata: createMetadata(metadataOverrides),
      primaryFile: createFile(1, {bookId: 21, bookType: 'EPUB'}),
      alternativeFormats: [],
      supplementaryFiles: [],
      isPhysical: false,
      ...overrides,
    } as Book;
  }

  function createComponent(): MetadataViewerComponent {
    return TestBed.runInInjectionContext(() => new MetadataViewerComponent());
  }

  function runMenuCommand(command: MenuItem['command'] | undefined): void {
    (command as (() => void) | undefined)?.();
  }

  beforeEach(() => {
    langChanges = new BehaviorSubject('en');
    providers.set(METADATA_PROVIDER_LIST);
    currentUser.set(null);
    appSettings.set(null);
    navigationState.set(false);
    canNavigatePrevious.set(false);
    canNavigateNext.set(false);
    currentPosition.set(null);

    readBook.mockClear();
    togglePhysicalFlag.mockClear();
    deleteBooks.mockClear();
    updateDateFinished.mockClear();
    updateBookReadStatus.mockClear();
    resetProgress.mockClear();
    updatePersonalRating.mockClear();
    resetPersonalRating.mockClear();

    downloadFile.mockClear();
    downloadAdditionalFile.mockClear();
    downloadAllFiles.mockClear();
    deleteAdditionalFile.mockClear();
    deleteBookFile.mockClear();
    detachBookFile.mockClear();

    openAdditionalFileUploaderDialog.mockClear();
    openCustomSendDialog.mockClear();
    openBookFileAttacherDialog.mockClear();
    openFileMoverDialog.mockClear();
    openShelfAssignerDialog.mockClear();

    emailBookQuick.mockClear();
    emailBookToKindle.mockClear();
    refreshMetadataTask.mockClear();

    findLibraryById.mockClear();
    switchBook.mockClear();
    updateCurrentBook.mockClear();
    previousBookId.mockClear();
    nextBookId.mockClear();
    routerNavigate.mockClear();

    confirm.mockClear();
    messageAdd.mockClear();
    translate.mockClear();
    getCoverUrl.mockClear();
    getAudiobookCoverUrl.mockClear();
    getThumbnailUrl.mockClear();
    lastConfirmation = null;

    TestBed.configureTestingModule({
      providers: [
        {provide: MetadataCatalogService, useValue: {providers: providers.asReadonly()}},
        {provide: TranslocoService, useValue: {translate, getActiveLang: () => langChanges.value, langChanges$: langChanges}},
        {provide: LibraryService, useValue: {findLibraryById}},
        {
          provide: BookDialogHelperService,
          useValue: {
            openAdditionalFileUploaderDialog,
            openCustomSendDialog,
            openBookFileAttacherDialog,
            openFileMoverDialog,
            openShelfAssignerDialog,
          },
        },
        {provide: EmailService, useValue: {emailBookQuick, emailBookToKindle}},
        {provide: MessageService, useValue: {add: messageAdd}},
        {
          provide: BookService,
          useValue: {
            togglePhysicalFlag,
            deleteBooks,
            updateDateFinished,
            updateBookReadStatus,
            resetProgress,
            updatePersonalRating,
            resetPersonalRating,
          },
        },
        {provide: BookFileService, useValue: {downloadFile, downloadAdditionalFile, downloadAllFiles, deleteAdditionalFile, deleteBookFile, detachBookFile}},
        {provide: TaskHelperService, useValue: {refreshMetadataTask}},
        {provide: AuthorQueryService, useValue: {byName: vi.fn()}},
        {provide: QueryClient, useValue: {query: vi.fn()}},
        {provide: UrlHelperService, useValue: {getCoverUrl, getAudiobookCoverUrl, getThumbnailUrl}},
        {provide: UserService, useValue: {currentUser}},
        {provide: AppSettingsService, useValue: {appSettings}},
        {provide: ConfirmationService, useValue: {confirm}},
        {provide: Router, useValue: {navigate: routerNavigate}},
        {
          provide: BookNavigationService,
          useValue: {
            navigationState,
            canNavigatePrevious,
            canNavigateNext,
            currentPosition,
            previousBookId,
            nextBookId,
            updateCurrentBook,
            readBook,
          },
        },
        {provide: BookMetadataHostService, useValue: {switchBook}},
      ],
    });
  });

  it('accepts only HTTPS Babelio book URLs', () => {
    const component = createComponent();

    expect(component.getBabelioUrl('https://www.babelio.com/livres/example/123')).toBe('https://www.babelio.com/livres/example/123');
    expect(component.getBabelioUrl('http://www.babelio.com/livres/example/123')).toBeNull();
    expect(component.getBabelioUrl('https://babelio.com.evil.test/livres/example/123')).toBeNull();
    expect(component.getBabelioUrl('https://babelio.com/livres/')).toBeNull();
    expect(component.getBabelioUrl('https://user@babelio.com/livres/example/123')).toBeNull();
  });

  it('uses the dedicated back cover and keeps previously imported images out of the synopsis', () => {
    const component = createComponent();
    const legacyUrl = 'https://cdn1.booknode.com/book_cover/1/back.jpg';
    const description = `<p>Synopsis</p><p><img src="${legacyUrl}" alt="Quatrième de couverture"></p>`;
    component.book = createBook({}, {description});

    expect(component['synopsis']()).toEqual({description: '<p>Synopsis</p>', backCoverUrl: legacyUrl});
    expect(component['showBackCover']).toBe(false);
    component['toggleBackCover']();
    expect(component['showBackCover']).toBe(true);

    const backCoverUrl = 'https://example.test/new-back.jpg';
    component.book = createBook({id: 42}, {description, backCoverUrl});
    expect(component['synopsis']()).toEqual({description: '<p>Synopsis</p>', backCoverUrl});
    expect(component['showBackCover']).toBe(false);
  });

  it('builds the read, download, and other menus from the current book', () => {
    const component = createComponent();
    const richBook = createBook(
      {
        id: 21,
        primaryFile: createFile(1, {bookId: 21, bookType: 'EPUB', fileName: 'main.epub', filePath: '/books/main.epub', fileSizeKb: 2048}),
        alternativeFormats: [
          createFile(2, {bookId: 21, bookType: 'EPUB', fileName: 'alt.epub', filePath: '/books/alt.epub', fileSizeKb: 1024}),
          createFile(3, {bookId: 21, bookType: 'PDF', fileName: 'art.pdf', filePath: '/books/art.pdf', fileSizeKb: 5120}),
        ],
        supplementaryFiles: [
          createFile(4, {bookId: 21, fileName: 'appendix.txt', filePath: '/books/appendix.txt', fileSizeKb: 12}),
        ],
      },
      {
        bookId: 21,
        seriesName: 'Series One',
        seriesNumber: 3,
      }
    );

    currentUser.set({
      permissions: {
        canManageLibrary: true,
        canUpload: true,
        canEmailBook: true,
        canDeleteBook: true,
      },
      userSettings: {
        metadataCenterViewMode: 'route',
      },
    });
    appSettings.set({
      diskType: 'LOCAL',
      metadataProviderSettings: {
        amazon: {domain: 'co.uk'},
      },
    } as AppSettings);

    component.book = richBook;

    const readItems = component.readMenuItems();
    expect(readItems.map(item => item.separator ? 'separator' : item.label)).toEqual([
      'metadata.viewer.menuStreamingReader',
      'separator',
      'EPUB',
      'PDF',
    ]);
    expect(readItems[0].command).toBeDefined();
    runMenuCommand(readItems[0].command);
    expect(readBook).toHaveBeenCalledWith(richBook, {streaming: true});
    runMenuCommand(readItems[2].items?.[0].command);
    expect(readBook).toHaveBeenLastCalledWith(richBook, {bookType: 'EPUB'});

    const downloadItems = component.downloadMenuItems();
    expect(downloadItems.some(item => item.separator)).toBe(true);
    expect(downloadItems[0].label).toContain('EPUB ·');
    expect(downloadItems[3].label).toContain('appendix.txt');
    runMenuCommand(downloadItems[0].command);
    expect(downloadAdditionalFile).toHaveBeenCalledWith(richBook, 2);
    runMenuCommand(downloadItems[3].command);
    expect(downloadAdditionalFile).toHaveBeenCalledWith(richBook, 4);

    const otherItems = component.otherItems();
    expect(otherItems.map(item => item.separator ? 'separator' : item.label)).toEqual([
      'metadata.viewer.menuShelf',
      'metadata.viewer.menuMarkPhysical',
      'metadata.viewer.menuUploadFile',
      'metadata.viewer.menuOrganizeFiles',
      'metadata.viewer.menuSendBook',
      'metadata.viewer.menuDeleteFileFormats',
      'metadata.viewer.menuDeleteSupplementaryFiles',
      'metadata.viewer.menuDeleteBookAllFiles',
    ]);

    runMenuCommand(otherItems[0].command);
    expect(openShelfAssignerDialog).toHaveBeenCalledWith(richBook, null);

    runMenuCommand(otherItems[1].command);
    expect(togglePhysicalFlag).toHaveBeenCalledWith(21, true);

    runMenuCommand(otherItems[2].command);
    expect(openAdditionalFileUploaderDialog).toHaveBeenCalledWith(richBook);

    runMenuCommand(otherItems[3].command);
    expect(openFileMoverDialog).toHaveBeenCalledWith(new Set([21]));

    const sendBookItem = otherItems[4];
    runMenuCommand(sendBookItem.items?.[0].command);
    expect(emailBookQuick).toHaveBeenCalledWith(21);
    runMenuCommand(sendBookItem.items?.[2].command);
    expect(openCustomSendDialog).toHaveBeenCalledWith(richBook);

    const deleteFormatItems = otherItems[5].items ?? [];
    runMenuCommand(deleteFormatItems[0].command);
    expect(confirm).toHaveBeenCalled();

    const deleteSupplementaryItems = otherItems[6].items ?? [];
    runMenuCommand(deleteSupplementaryItems[0].command);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('chooses confirmation copy for file deletion branches and runs the accept callbacks', () => {
    const component = createComponent();
    const book = createBook();

    component.deleteBookFile(book, 1, 'primary.epub', true, true);
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deleteOnlyFormatMessage:fileName=primary.epub',
      header: 'metadata.viewer.confirm.deleteOnlyFormatHeader',
    });

    component.deleteBookFile(book, 2, 'primary.epub', true, false);
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deletePrimaryFormatMessage:fileName=primary.epub',
      header: 'metadata.viewer.confirm.deletePrimaryFormatHeader',
    });

    component.deleteBookFile(book, 3, 'alt.pdf', false, false);
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deleteAltFormatMessage:fileName=alt.pdf',
      header: 'metadata.viewer.confirm.deleteAltFormatHeader',
    });
    lastConfirmation?.accept?.();
    expect(deleteBookFile).toHaveBeenCalledWith(21, 3, false);
    expect(messageAdd).toHaveBeenLastCalledWith(expect.objectContaining({
      severity: 'success',
      summary: 'metadata.viewer.toast.deleteFormatSuccessSummary',
    }));

    deleteAdditionalFile.mockReturnValueOnce(throwError(() => new Error('boom')));
    component.deleteAdditionalFile(21, 9, 'appendix.txt');
    expect(lastConfirmation).toMatchObject({
      message: 'metadata.viewer.confirm.deleteSupplementaryMessage:fileName=appendix.txt',
      header: 'metadata.viewer.confirm.deleteSupplementaryHeader',
    });
    lastConfirmation?.accept?.();
    expect(deleteAdditionalFile).toHaveBeenCalledWith(21, 9);
    expect(messageAdd).toHaveBeenLastCalledWith(expect.objectContaining({
      severity: 'error',
      summary: 'metadata.viewer.toast.deleteSupplementaryErrorSummary',
    }));
  });

  it('navigates and formats helper branches for read states, file metadata, and location helpers', () => {
    const component = createComponent();
    const viewer = component as unknown as {
      metadataCenterViewMode: 'route' | 'dialog';
    };

    previousBookId.mockReturnValue(12);
    nextBookId.mockReturnValue(27);

    viewer.metadataCenterViewMode = 'route';
    component.navigatePrevious();
    expect(updateCurrentBook).toHaveBeenCalledWith(12);
    expect(routerNavigate).toHaveBeenCalledWith(['/book', 12], {queryParams: {tab: 'view'}});

    viewer.metadataCenterViewMode = 'dialog';
    component.navigateNext();
    expect(updateCurrentBook).toHaveBeenLastCalledWith(27);
    expect(switchBook).toHaveBeenCalledWith(27);

    const audiobookBook = createBook({primaryFile: createFile(1, {bookType: 'AUDIOBOOK'})});
    component.selectedReadStatus = ReadStatus.READING;
    expect(component.isInProgressStatus()).toBe(true);
    expect(component.getReadButtonLabel(audiobookBook)).toBe('metadata.viewer.continueBtn');
    expect(component.getReadButtonIcon(audiobookBook)).toBe('pi pi-play');

    component.selectedReadStatus = ReadStatus.UNREAD;
    expect(component.isInProgressStatus()).toBe(false);
    expect(component.getReadButtonLabel(audiobookBook)).toBe('metadata.viewer.playBtn');
    expect(component.getReadButtonLabel(createBook())).toBe('metadata.viewer.readBtn');
    expect(component.getReadButtonIcon(createBook())).toBe('pi pi-book');

    expect(component.formatFileSize(null)).toBe('-');
    expect(component.formatFileSize({fileSizeKb: 1536})).toBe('1.50 MB');
    expect(component.truncateFileName('plain-name-without-extension', 12)).toBe('plain-nam...');
    expect(component.truncateFileName('very-long-name.epub', 12)).toBe('very....epub');
    expect(component.getDisplayFormat(createFile(9, {extension: 'pdf'}))).toBe('PDF');
    expect(component.getDisplayFormat(createFile(10, {filePath: '/books/chapter.cbx'}))).toBe('CBX');
    expect(component.getUniqueAlternativeFormats(createBook({
      primaryFile: createFile(1, {bookType: 'EPUB', extension: 'epub'}),
      alternativeFormats: [
        createFile(2, {bookType: 'EPUB', extension: 'epub'}),
        createFile(3, {bookType: 'PDF', extension: 'pdf'}),
        createFile(4, {bookType: 'PDF', extension: 'pdf'}),
      ],
    }))).toEqual(['PDF']);
    expect(component.getFileIcon(null)).toBe('pi pi-file');
    expect(component.getFileIcon('pdf')).toBe('pi pi-file-pdf');
    expect(component.getFileIcon('audiobook')).toBe('pi pi-headphones');
    expect(component.getFileTypeBgColor('PDF')).toBe('var(--book-type-pdf-color, var(--p-gray-500))');
    expect(component.getRatingPercent(4.5)).toBe(90);
    expect(component.getStatusLabel(ReadStatus.READING)).toBe('book.filter.readStatus.reading');
    expect(component.getStatusLabel(ReadStatus.UNSET)).toBe('book.filter.readStatus.unset');
    expect(component.getBookCoverUrl(createBook())).toBe('cover:21:2026-03-26');
    expect(component.getBookCoverUrl(createBook({primaryFile: createFile(1, {bookType: 'AUDIOBOOK'})}))).toBe('audio:21:2026-03-26');
    expect(component.hasAnyFiles(createBook())).toBe(true);
    expect(component.isPhysicalBook(createBook({primaryFile: undefined, alternativeFormats: []}))).toBe(true);
    expect(component.isMetadataFullyLocked(createMetadata({titleLocked: true, subtitleLocked: false}))).toBe(false);
    expect(component.isMetadataFullyLocked(createMetadata({titleLocked: true, subtitleLocked: true, allMetadataLocked: true}))).toBe(true);
    expect(component.hasComicMetadata(createBook({metadata: createMetadata({comicMetadata: {issueNumber: '7'}})}))).toBe(true);
    expect(component.hasAnyCreators({pencillers: ['A']})).toBe(true);
    expect(component.formatWebLink('https://example.com/books/very/long/path/segment/that/exceeds/limit')).toContain('example.com');
    expect(component.getChannelLabel(1)).toBe('metadata.viewer.channelMono');
    expect(component.getChannelLabel(2)).toBe('metadata.viewer.channelStereo');
    expect(component.getChannelLabel(6)).toBe('metadata.viewer.channelMultiple:count=6');
  });

});
