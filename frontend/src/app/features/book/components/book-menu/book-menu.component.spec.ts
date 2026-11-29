import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {signal, type WritableSignal} from '@angular/core';

import {createQueryClientHarness} from '../../../../core/testing/query-testing';
import {getTranslocoModule} from '../../../../core/testing/transloco-testing';
import {UserService} from '../../../settings/user-management/user.service';
import {MetadataSourceCommandService} from '../../../metadata/sources/metadata-source-command.service';
import {BookCommandService} from '../../data/book-command.service';
import {ShelfCommandService} from '../../../shelf/data/shelf-command.service';
import {ShelfQueryService} from '../../../shelf/data/shelf-query.service';
import type {SidebarLayout} from '../../../../shared/layout/layout-sidebar/sidebar-layout';
import {BookSummary} from '../../data/book-response.models';
import {BookDialogHelperService} from '../../service/book-dialog-helper.service';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {FileDownloadService} from '../../../../shared/service/file-download.service';
import {BookNavigationService} from '../../service/book-navigation.service';
import {BookMenuComponent} from './book-menu.component';

type Permissions = Record<string, boolean>;

const NO_PERMISSIONS: Permissions = {};
const ALL_PERMISSIONS: Permissions = {
  canDownload: true,
  canEmailBook: true,
  canEditMetadata: true,
  canBulkLockUnlockMetadata: true,
  canDeleteBook: true,
  canMoveOrganizeFiles: true,
};

function makeBook(overrides: Partial<BookSummary> = {}): BookSummary {
  return {
    id: 1,
    libraryId: 1,
    libraryName: 'Library',
    metadata: {bookId: 1, title: 'The Warden', allMetadataLocked: false},
    primaryFile: {id: 10, bookId: 1, book: true, folderBased: false, bookType: 'EPUB'},
    ...overrides,
  };
}

describe('BookMenuComponent row gating', () => {
  let fixture: ComponentFixture<BookMenuComponent>;
  let element: HTMLElement;
  let permissions: WritableSignal<Permissions>;
  let sidebarLayout: WritableSignal<SidebarLayout | undefined>;
  let queryClient: ReturnType<typeof createQueryClientHarness>['queryClient'];
  let diskType: WritableSignal<string>;
  let regenerateCover: ReturnType<typeof vi.fn>;
  let generateCover: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    permissions = signal(NO_PERMISSIONS);
    sidebarLayout = signal<SidebarLayout | undefined>(undefined);
    diskType = signal('LOCAL');
    regenerateCover = vi.fn(() => Promise.resolve());
    generateCover = vi.fn(() => Promise.resolve());
    const harness = createQueryClientHarness();
    queryClient = harness.queryClient;

    TestBed.configureTestingModule({
      imports: [BookMenuComponent, getTranslocoModule()],
      providers: [
        ...harness.providers,
        provideRouter([{path: '**', children: []}]),
        {provide: UserService, useValue: {currentUser: () => ({id: 1, permissions: permissions(), userSettings: {sidebarLayout: sidebarLayout()}})}},
        {provide: ShelfQueryService, useValue: {shelves: () => ({queryKey: ['shelves'], queryFn: () => []})}},
        {provide: MetadataSourceCommandService, useValue: {refreshMetadata: () => ({mutationFn: () => Promise.resolve()})}},
        {provide: BookCommandService, useValue: {
          setReadStatus: () => ({mutationFn: () => Promise.resolve([])}),
          deleteBooks: () => ({mutationFn: () => Promise.resolve({removedBookIds: []})}),
          deleteAdditionalFile: () => ({mutationFn: () => Promise.resolve({bookId: 1, fileId: 10})}),
          setAllMetadataLocks: () => ({mutationFn: () => Promise.reject(new Error('failed'))}),
          resetProgress: () => ({mutationFn: () => Promise.resolve([])}),
          regenerateCover: () => ({mutationFn: regenerateCover}),
          generateCover: () => ({mutationFn: generateCover}),
          quickSend: () => ({mutationFn: () => Promise.resolve()}),
        }},
        {provide: ShelfCommandService, useValue: {
          updateMembership: () => ({
            mutationKey: ['test', 'shelf-membership'],
            mutationFn: () => Promise.resolve([{id: 1, shelves: []}]),
          }),
        }},
        {provide: BookDialogHelperService, useValue: {}},
        {provide: AppSettingsService, useValue: {appSettings: () => ({diskType: diskType()})}},
        {provide: FileDownloadService, useValue: {downloadFile: () => undefined}},
        {provide: BookNavigationService, useValue: {readBook: () => undefined}},
        {provide: ConfirmationService, useValue: {confirm: () => undefined}},
      ],
    });

    fixture = TestBed.createComponent(BookMenuComponent);
    element = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('openInNewTab', true);
    showBook(makeBook());
  });

  function showBook(book: BookSummary | null): void {
    (fixture.componentInstance as unknown as {bookSnapshot: {set(value: BookSummary | null): void}})
      .bookSnapshot.set(book);
  }

  function rowLabels(): string[] {
    fixture.detectChanges();
    const root = element.querySelector('app-menu') as HTMLElement;
    return Array.from(root.querySelectorAll(':scope > app-menu-item, :scope > div > app-menu-item')).map(
      el => el.textContent?.trim() ?? '',
    );
  }

  function row(label: string): HTMLElement {
    fixture.detectChanges();
    const root = element.querySelector('app-menu') as HTMLElement;
    return Array.from(root.querySelectorAll('app-menu-item'))
      .find(el => el.textContent?.trim() === label) as HTMLElement;
  }

  function hasSubmenu(label: string): boolean {
    return row(label).getAttribute('aria-haspopup') === 'true';
  }

  function submenuLabels(label: string): string[] {
    fixture.detectChanges();
    const panel = element.querySelector(`app-menu[aria-label="${label}"]`) as HTMLElement;
    return Array.from(panel.querySelectorAll('app-menu-item')).map(el => el.textContent?.trim() ?? '');
  }

  it('gates each row on permissions', () => {
    expect(rowLabels()).toEqual(['Read Book', 'Open Details in New Tab', 'Add to Shelf', 'Mark as', 'More']);

    permissions.set(ALL_PERMISSIONS);
    expect(rowLabels()).toEqual([
      'Read Book',
      'Open Details in New Tab',
      'Add to Shelf',
      'Mark as',
      'Send',
      'Download',
      'Metadata',
      'More',
      'Delete',
    ]);

    permissions.set({...ALL_PERMISSIONS, canMoveOrganizeFiles: false});
    fixture.componentRef.setInput('openInNewTab', false);
    expect(rowLabels()).toEqual(['Read Book', 'Add to Shelf', 'Mark as', 'Send', 'Download', 'Metadata', 'More', 'Delete']);
  });

  it('uses single-book cover commands matching the book formats', async () => {
    permissions.set({canEditMetadata: true});

    fixture.componentInstance['onChangeCovers']('regenerate');
    await vi.waitFor(() => expect(regenerateCover).toHaveBeenCalledWith({bookId: 1, target: 'ebook'}, expect.anything()));

    regenerateCover.mockClear();
    showBook(makeBook({
      primaryFile: {id: 10, bookId: 1, book: true, folderBased: false, bookType: 'EPUB'},
      alternativeFormats: [{id: 11, bookId: 1, book: true, folderBased: false, bookType: 'AUDIOBOOK'}],
    }));
    fixture.componentInstance['onChangeCovers']('generate');
    await vi.waitFor(() => expect(generateCover).toHaveBeenCalledTimes(2));
    expect(generateCover.mock.calls.map(call => call[0])).toEqual([
      {bookId: 1, target: 'ebook'},
      {bookId: 1, target: 'audiobook'},
    ]);

    generateCover.mockClear();
    showBook(makeBook({primaryFile: undefined, alternativeFormats: []}));
    expect(submenuLabels('Metadata')).not.toContain('Restore Cover from File');
    expect(submenuLabels('Metadata')).toContain('Generate Cover from Title');
    fixture.componentInstance['onChangeCovers']('generate');
    await vi.waitFor(() => expect(generateCover).toHaveBeenCalledWith({bookId: 1, target: 'ebook'}, expect.anything()));
  });

  it('drops Send and Download without a digital file, keeping them for any format', () => {
    permissions.set(ALL_PERMISSIONS);

    showBook(makeBook({primaryFile: undefined}));
    expect(rowLabels()).toEqual(['Open Details in New Tab', 'Add to Shelf', 'Mark as', 'Metadata', 'More', 'Delete']);

    showBook(makeBook({
      primaryFile: undefined,
      alternativeFormats: [{id: 11, bookId: 1, book: true, folderBased: false, bookType: 'AUDIOBOOK'}],
    }));
    expect(rowLabels()).toEqual([
      'Open Details in New Tab',
      'Add to Shelf',
      'Mark as',
      'Send',
      'Download',
      'Metadata',
      'More',
      'Delete',
    ]);
    expect(submenuLabels('Send')).toEqual(['Custom Send']);

    showBook(null);
    expect(rowLabels()).toEqual(['Add to Shelf', 'Mark as', 'Metadata', 'More', 'Delete']);
  });

  it('hides Organize File on a non-local disk', () => {
    permissions.set(ALL_PERMISSIONS);
    expect(submenuLabels('More')).toContain('Organize File');

    diskType.set('REMOTE');
    expect(submenuLabels('More')).not.toContain('Organize File');
  });

  it('keeps confirmed shelf state when the book leaves the current result page', async () => {
    showBook(makeBook({
      shelves: [{id: 7, name: 'Reading List', userId: 1, publicShelf: false}],
    }));
    fixture.componentRef.setInput('books', []);

    (fixture.componentInstance as unknown as {
      onToggleShelf(shelfId: number, checked: boolean): void;
    }).onToggleShelf(7, false);

    await vi.waitFor(() => {
      const book = (fixture.componentInstance as unknown as {book(): BookSummary | null}).book();
      expect(book?.shelves).toEqual([]);
    });
  });

  it('restores the confirmed metadata-lock state after a failed command', async () => {
    const component = fixture.componentInstance as unknown as {
      metadataLocked: WritableSignal<boolean>;
      onMetadataLockChange(locked: boolean): void;
    };
    component.metadataLocked.set(true);
    component.onMetadataLockChange(true);

    await vi.waitFor(() => expect(component.metadataLocked()).toBe(false));
  });

  it('opens a file submenu only when the book has more than its primary file', () => {
    permissions.set(ALL_PERMISSIONS);

    expect(hasSubmenu('Download')).toBe(false);
    expect(hasSubmenu('Delete')).toBe(false);

    showBook(makeBook({
      primaryFile: {id: 10, bookId: 1, book: true, folderBased: false, fileName: 'warden.epub', fileSizeKb: 2048},
      alternativeFormats: [
        {id: 11, bookId: 1, book: true, folderBased: false, fileName: 'warden.pdf', fileSizeKb: 30720},
      ],
      supplementaryFiles: [
        {id: 12, bookId: 1, book: false, folderBased: false, fileName: 'warden.opf'},
      ],
    }));

    expect(hasSubmenu('Download')).toBe(true);
    expect(hasSubmenu('Delete')).toBe(true);
    expect(submenuLabels('Download')).toEqual(['warden.epub (2.00 MB)', 'warden.pdf (30.0 MB)', 'warden.opf']);
    expect(submenuLabels('Delete')).toEqual(['Book & all files', 'warden.pdf (30.0 MB)', 'warden.opf']);
  });

  it('orders shelf submenu items using the sidebar shelf layout', () => {
    queryClient.setQueryData(['shelves'], [
      {id: 1, name: 'Zulu', userId: 1, publicShelf: false},
      {id: 2, name: 'Alpha', userId: 1, publicShelf: false},
      {id: 3, name: 'Foreign', userId: 2, publicShelf: false},
    ]);
    sidebarLayout.set({shelf: {sort: 'nameAsc', order: [], hidden: []}});

    expect(fixture.componentInstance['shelves']().map(shelf => shelf.name)).toEqual(['Alpha', 'Zulu']);
  });
});
