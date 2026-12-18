import {TestBed} from '@angular/core/testing';
import {Router} from '@angular/router';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {UserService} from '../../settings/user-management/user.service';
import {BookDialogHelperService} from './book-dialog-helper.service';
import {BookNavigationService} from './book-navigation.service';

const navigate = vi.fn(() => Promise.resolve(true));

function createService(): BookNavigationService {
  TestBed.configureTestingModule({
    providers: [
      {provide: Router, useValue: {navigate}},
      {provide: UserService, useValue: {currentUser: () => null}},
      {provide: BookDialogHelperService, useValue: {openBookDetailsDialog: () => Promise.resolve()}},
    ],
  });
  return TestBed.inject(BookNavigationService);
}

describe('BookNavigationService', () => {
  beforeEach(() => navigate.mockClear());

  it.each([
    ['PDF', '/pdf-reader/book/7'],
    ['EPUB', '/ebook-reader/book/7'],
    ['FB2', '/ebook-reader/book/7'],
    ['MOBI', '/ebook-reader/book/7'],
    ['AZW3', '/ebook-reader/book/7'],
    ['CBX', '/cbx-reader/book/7'],
    ['AUDIOBOOK', '/audiobook-player/book/7'],
  ] as const)('opens %s books in the matching reader', (bookType, route) => {
    const service = createService();

    service.readBook({id: 7, primaryFile: {bookType}});

    expect(navigate).toHaveBeenCalledWith([route], {queryParams: {}});
  });

  it('opens an alternative format with its book type', () => {
    const service = createService();

    service.readBook({id: 7, primaryFile: {bookType: 'AUDIOBOOK'}}, {bookType: 'PDF'});

    expect(navigate).toHaveBeenCalledWith(['/pdf-reader/book/7'], {queryParams: {bookType: 'PDF'}});
  });

  it('opens EPUBs in the streaming reader when asked', () => {
    const service = createService();

    service.readBook({id: 7, primaryFile: {bookType: 'EPUB'}}, {streaming: true});

    expect(navigate).toHaveBeenCalledWith(['/ebook-reader/book/7'], {queryParams: {streaming: true}});
  });

  it.each([
    ['PDF', '/pdf-reader/incognito/book/7'],
    ['EPUB', '/ebook-reader/incognito/book/7'],
    ['FB2', '/ebook-reader/incognito/book/7'],
    ['MOBI', '/ebook-reader/incognito/book/7'],
    ['AZW3', '/ebook-reader/incognito/book/7'],
    ['CBX', '/cbx-reader/incognito/book/7'],
  ] as const)('opens %s books through the dedicated incognito route', (bookType, route) => {
    const service = createService();

    service.readBook({id: 7, primaryFile: {bookType}}, {peek: true});

    expect(navigate).toHaveBeenCalledWith([route], {queryParams: {}});
  });
});
