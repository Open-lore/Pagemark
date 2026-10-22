import {HttpErrorResponse} from '@angular/common/http';
import {HttpTestingController} from '@angular/common/http/testing';
import {Injectable, inject} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {injectInfiniteQuery, QueryClient} from '@tanstack/angular-query';
import {afterEach, beforeEach, describe, expect, expectTypeOf, it, vi} from 'vitest';

import {API_CONFIG} from '../../../core/config/api-config';
import {
  createAuthServiceStub,
  createQueryClientHarness,
  flushSignalAndQueryEffects,
} from '../../../core/testing/query-testing';
import {AuthService} from '../../../shared/service/auth.service';
import {bookQueryKeys} from './book-query-keys';
import {BookPageParams} from './book-query-params';
import {BrowsePage} from '../../../core/data/browse.models';
import {BookDetail, BookSummary} from './book-response.models';
import {retryTransientQueryError} from '../../../core/data/query-transport';
import {BookQueryService} from './book-query.service';

const PARAMS: BookPageParams = {
  query: 'dune',
  facets: {genre: {include: ['Science Fiction'], exclude: []}},
  sort: [{key: 'title', direction: 'asc'}],
  size: 20,
};

const ORIGINAL_API_BASE = API_CONFIG.BASE_URL;

function page(ids: number[]): BrowsePage<BookSummary> {
  return {
    content: ids.map(id => ({id, libraryId: 1, libraryName: 'Library'})),
    page: {
      number: 0,
      size: 20,
      totalElements: ids.length,
      totalPages: ids.length === 0 ? 0 : 1,
      cursor: 'opaque-cursor',
    },
    links: [],
  };
}

@Injectable()
class InfiniteQueryHost {
  private readonly books = inject(BookQueryService);
  readonly query = injectInfiniteQuery(() => this.books.infinitePage(PARAMS));
}

describe('BookQueryService', () => {
  let service: BookQueryService;
  let queryClient: QueryClient;
  let authService: ReturnType<typeof createAuthServiceStub>;
  let http: HttpTestingController;

  beforeEach(() => {
    const harness = createQueryClientHarness();
    queryClient = harness.queryClient;
    authService = createAuthServiceStub();
    queryClient.setDefaultOptions({queries: {retry: false}});

    TestBed.configureTestingModule({
      providers: [
        ...harness.providers,
        {provide: AuthService, useValue: authService},
        BookQueryService,
        InfiniteQueryHost,
      ],
    });

    service = TestBed.inject(BookQueryService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    API_CONFIG.BASE_URL = ORIGINAL_API_BASE;
    vi.restoreAllMocks();
  });

  it('removes its cached book queries when the authenticated session ends', () => {
    const key = bookQueryKeys.detail(7, false);
    queryClient.setQueryData(key, {id: 7});

    authService.token.set(null);
    flushSignalAndQueryEffects();

    expect(queryClient.getQueryData(key)).toBeUndefined();
  });

  it('fetches one bounded summary page with normalized parameters', async () => {
    const resultPromise = queryClient.query(service.page(PARAMS));
    const request = http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/page?query=dune&facet=genre:Science%20Fiction&sort=title&size=20`);
    request.flush(page([1, 2]));

    await expect(resultPromise).resolves.toMatchObject({
      content: [{id: 1}, {id: 2}],
    });
  });

  it('sends every selected facet value as a repeated facet parameter', async () => {
    const resultPromise = queryClient.query(service.page({
      ...PARAMS,
      facets: {
        genre: {include: ['Science Fiction'], exclude: []},
        language: {include: ['English'], exclude: []},
      },
    }));
    const request = http.expectOne(
      `${API_CONFIG.BASE_URL}/api/v1/books/page?query=dune&facet=genre:Science%20Fiction&facet=language:English&sort=title&size=20`,
    );
    request.flush(page([1]));

    await expect(resultPromise).resolves.toMatchObject({content: [{id: 1}]});
  });

  it('fetches the facet index as the keys of facets with items and sort tokens', async () => {
    const resultPromise = queryClient.query(service.facetIndex(PARAMS));
    const request = http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/facets?query=dune&facet=genre:Science%20Fiction`);
    request.flush({
      links: [{rel: 'self', href: '/api/v1/books/facets?query=dune', type: 'application/json'}],
      facets: [{
        metadata: {rel: 'facet', key: 'genre', title: 'Genre', hasItems: true},
        links: [],
      }, {
        metadata: {rel: 'facet', key: 'narrator', title: 'Narrator', hasItems: false},
        links: [],
      }, {
        metadata: {rel: 'sort', key: 'sort', title: 'Sort'},
        links: [
          {rel: 'sort', href: '', type: '', title: 'title ascending', value: 'title'},
          {rel: 'sort', href: '', type: '', title: 'title descending', value: '-title'},
        ],
      }],
    });

    await expect(resultPromise).resolves.toEqual({
      facetKeys: ['genre'],
      sortTokens: ['title', '-title'],
    });
  });

  it('fetches one facet page with its search, noting whether more values follow', async () => {
    const resultPromise = queryClient.query(service.facet('author', PARAMS, ' tolk '));
    const request = http.expectOne(
      `${API_CONFIG.BASE_URL}/api/v1/books/facets/author?query=dune&facet=genre:Science%20Fiction&size=100&search=tolk`,
    );
    request.flush({
      links: [
        {rel: 'self', href: '/api/v1/books/facets/author?page=0&size=100', type: 'application/json'},
        {rel: 'next', href: '/api/v1/books/facets/author?page=1&size=100', type: 'application/json'},
      ],
      facets: [{
        metadata: {rel: 'facet', key: 'author', title: 'Authors'},
        links: [{rel: 'facet', href: '', type: '', title: 'J. R. R. Tolkien', value: 'J. R. R. Tolkien', properties: {numberOfItems: 3}}],
      }],
    });

    await expect(resultPromise).resolves.toEqual({
      key: 'author',
      values: [{value: 'J. R. R. Tolkien', title: 'J. R. R. Tolkien', count: 3}],
      complete: false,
    });
  });

  it('sends page and size parameters for paged facet queries', async () => {
    const resultPromise = queryClient.query(service.facet('author', PARAMS, '', {page: 2, size: 50}));
    const request = http.expectOne(
      `${API_CONFIG.BASE_URL}/api/v1/books/facets/author?query=dune&facet=genre:Science%20Fiction&size=50&page=2`,
    );
    request.flush({
      links: [{rel: 'self', href: '/api/v1/books/facets/author?page=2&size=50', type: 'application/json'}],
      facets: [{
        metadata: {rel: 'facet', key: 'author', title: 'Authors'},
        links: [{rel: 'facet', href: '', type: '', title: 'Frank Herbert', value: 'Frank Herbert', properties: {numberOfItems: 2}}],
      }],
    });

    await expect(resultPromise).resolves.toEqual({
      key: 'author',
      values: [{value: 'Frank Herbert', title: 'Frank Herbert', count: 2}],
      complete: true,
    });
  });

  it('reads a number facet\'s bounds from its templated range link, keeping bands as values', async () => {
    const resultPromise = queryClient.query(service.facet('goodreads_rating', PARAMS));
    http.expectOne(request => request.url === `${API_CONFIG.BASE_URL}/api/v1/books/facets/goodreads_rating`).flush({
      links: [{rel: 'self', href: '/api/v1/books/facets/goodreads_rating', type: 'application/json'}],
      facets: [{
        metadata: {rel: 'facet', key: 'goodreads_rating', title: 'Goodreads Rating'},
        links: [
          {rel: 'facet', href: '/api/v1/books/page?facet=goodreads_rating%3A{min}..{max}', type: 'application/json',
            templated: true, title: 'Goodreads Rating', properties: {min: 3.5, max: 4.8}},
          {rel: 'facet', href: '', type: '', title: '4..<4.5', value: '4..<4.5', properties: {numberOfItems: 1}},
        ],
      }],
    });

    await expect(resultPromise).resolves.toEqual({
      key: 'goodreads_rating',
      values: [{value: '4..<4.5', title: '4..<4.5', count: 1}],
      min: 3.5,
      max: 4.8,
      complete: true,
    });
  });

  it('fetches matching IDs with sort but no size', async () => {
    const resultPromise = queryClient.query(service.ids(PARAMS));
    const request = http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/ids?query=dune&facet=genre:Science%20Fiction&sort=title`);
    request.flush([3, 1, 2]);

    await expect(resultPromise).resolves.toEqual([3, 1, 2]);
  });

  it.each(['', '/grimmory', '/apps/books'])('follows next href without duplicating base path %s', async prefix => {
    API_CONFIG.BASE_URL = `https://books.example.test${prefix}`;
    // Recreate the service: it captures the API base when instantiated.
    TestBed.resetTestingModule();
    const harness = createQueryClientHarness();
    queryClient = harness.queryClient;
    TestBed.configureTestingModule({providers: [
      ...harness.providers,
      {provide: AuthService, useValue: authService},
      BookQueryService, InfiniteQueryHost,
    ]});
    http = TestBed.inject(HttpTestingController);
    const host = TestBed.inject(InfiniteQueryHost);
    flushSignalAndQueryEffects();

    const firstRequest = http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/page?query=dune&facet=genre:Science%20Fiction&sort=title&size=20`);
    expect(firstRequest.request.params.has('cursor')).toBe(false);
    firstRequest.flush({
      ...page([1]),
      links: [
        {
          rel: 'self',
          href: `${prefix}/api/v1/books/page?cursor=origin`,
          type: 'application/json',
        },
        {
          rel: 'next',
          href: `${prefix}/api/v1/books/page?facet=genre%3AScience%20Fiction&cursor=opaque`,
          type: 'application/json',
        },
      ],
    });
    await vi.waitFor(() => expect(host.query.isSuccess()).toBe(true));

    const nextPromise = host.query.fetchNextPage();
    const nextRequest = http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/page?facet=genre%3AScience%20Fiction&cursor=opaque`);
    nextRequest.flush(page([2]));
    const nextResult = await nextPromise;

    expect(nextResult.data?.pages.flatMap(current => current.content.map(book => book.id)))
      .toEqual([1, 2]);
  });

  it('stops paging when the backend emits no next link', async () => {
    const host = TestBed.inject(InfiniteQueryHost);
    flushSignalAndQueryEffects();

    http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/page?query=dune&facet=genre:Science%20Fiction&sort=title&size=20`)
      .flush(page([1]));
    await vi.waitFor(() => expect(host.query.isSuccess()).toBe(true));

    expect(host.query.hasNextPage()).toBe(false);
  });

  it('keys an infinite query by its normalized parameters alone so the cache is shared', () => {
    expect(service.infinitePage(PARAMS).queryKey).toEqual(service.infinitePage(PARAMS).queryKey);
  });

  it('keys and requests infinitePage with optional pageParams', async () => {
    const collapsed = service.infinitePage(PARAMS, {collapse_series: 'true'});
    expect(collapsed.queryKey).not.toEqual(service.infinitePage(PARAMS).queryKey);

    const resultPromise = queryClient.fetchInfiniteQuery(collapsed);
    http.expectOne(
      `${API_CONFIG.BASE_URL}/api/v1/books/page?query=dune&facet=genre:Science%20Fiction&sort=title&size=20&collapse_series=true`,
    ).flush(page([1]));
    await resultPromise;
  });

  it('fetches full book detail with the description flag', async () => {
    const resultPromise = queryClient.query(service.detail(42, {withDescription: true}));
    expectTypeOf(resultPromise).toEqualTypeOf<Promise<BookDetail>>();
    const request = http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/42?withDescription=true`);
    const response: BookDetail = {
      id: 42,
      libraryId: 1,
      libraryName: 'Library',
      metadata: {bookId: 42, title: 'Dune', description: 'Desert power.'},
    };
    request.flush(response);

    await expect(resultPromise).resolves.toMatchObject({
      id: 42,
      metadata: {description: 'Desert power.'},
    });
  });

  it('fetches recommendations and preserves the server order', async () => {
    const resultPromise = queryClient.fetchQuery(service.recommendations(42, 2));
    expectTypeOf(resultPromise).toEqualTypeOf<Promise<BookSummary[]>>();
    const request = http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/42/recommendations?limit=2`);
    const response: BookSummary[] = [
      {id: 5, libraryId: 1, libraryName: 'Library'},
      {id: 8, libraryId: 1, libraryName: 'Library'},
    ];
    request.flush(response);

    await expect(resultPromise).resolves.toMatchObject([{id: 5}, {id: 8}]);
  });

  it('cancels an active HTTP request through the query signal', async () => {
    const options = service.detail(42, {withDescription: false});
    const resultPromise = queryClient.query(options);
    const request = http.expectOne(`${API_CONFIG.BASE_URL}/api/v1/books/42?withDescription=false`);

    await queryClient.cancelQueries({queryKey: options.queryKey});

    expect(request.cancelled).toBe(true);
    await expect(resultPromise).rejects.toBeDefined();
  });

  it('retries only transient failures and only twice', () => {
    const networkError = new HttpErrorResponse({status: 0});
    const badRequest = new HttpErrorResponse({status: 400});
    const serverError = new HttpErrorResponse({status: 503});

    expect(retryTransientQueryError(0, networkError)).toBe(true);
    expect(retryTransientQueryError(0, badRequest)).toBe(false);
    expect(retryTransientQueryError(0, serverError)).toBe(true);
    expect(retryTransientQueryError(0, new Error('Unexpected failure'))).toBe(false);
    expect(retryTransientQueryError(2, serverError)).toBe(false);
  });
});
