import {inject, Service, signal} from '@angular/core';
import {type Params, Router} from '@angular/router';

import {UserService} from '../../settings/user-management/user.service';
import {type BookFileType} from '../data/book-response.models';
import {BookDialogHelperService} from './book-dialog-helper.service';

export interface ReadableBook {
  readonly id: number;
  readonly primaryFile?: {readonly bookType?: BookFileType};
}

export interface ReadOptions {
  readonly bookType?: BookFileType;
  readonly streaming?: boolean;
  readonly peek?: boolean;
}

export const PEEKABLE_BOOK_TYPES: ReadonlySet<BookFileType> = new Set([
  'PDF',
  'EPUB',
  'CBX',
  'FB2',
  'MOBI',
  'AZW3',
]);

export function isPeekableBookType(bookType: BookFileType | undefined): boolean {
  return bookType != null && PEEKABLE_BOOK_TYPES.has(bookType);
}
@Service()
export class BookNavigationService {
  private readonly router = inject(Router);
  private readonly userService = inject(UserService);
  private readonly dialogHelper = inject(BookDialogHelperService);

  private readonly _contextBookIds = signal<readonly number[]>([]);
  readonly contextBookIds = this._contextBookIds.asReadonly();

  readBook(book: ReadableBook, {bookType = book.primaryFile?.bookType, streaming = false, peek = false}: ReadOptions = {}): void {
    const baseUrl = this.readerRoute(bookType);
    if (!baseUrl) {
      return;
    }

    const queryParams: Params = {};
    if (bookType !== book.primaryFile?.bookType) {
      queryParams['bookType'] = bookType;
    }
    if (streaming) {
      queryParams['streaming'] = true;
    }

    const readerPath = peek
      ? `/${baseUrl}/incognito/book/${book.id}`
      : `/${baseUrl}/book/${book.id}`;
    void this.router.navigate([readerPath], {queryParams});
  }

  openBook(bookId: number, contextIds: readonly number[]): void {
    this._contextBookIds.set(contextIds);

    const mode = this.userService.currentUser()?.userSettings.metadataCenterViewMode ?? 'route';
    if (mode === 'route') {
      void this.router.navigate(['/book', bookId]);
      return;
    }
    void this.dialogHelper.openBookDetailsDialog(bookId);
  }

  private readerRoute(bookType: BookFileType | undefined): string | null {
    switch (bookType) {
      case 'PDF':
        return 'pdf-reader';
      case 'EPUB':
      case 'FB2':
      case 'MOBI':
      case 'AZW3':
        return 'ebook-reader';
      case 'CBX':
        return 'cbx-reader';
      case 'AUDIOBOOK':
        return 'audiobook-player';
      default:
        return null;
    }
  }
}
