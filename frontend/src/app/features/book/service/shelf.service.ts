import {computed, effect, inject, Service} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {lastValueFrom, Observable} from 'rxjs';
import {tap} from 'rxjs/operators';
import {injectQuery, queryOptions, QueryClient} from '@tanstack/angular-query';

import {isKoboShelf, Shelf} from '../model/shelf.model';
import {shelfQueryKeys} from '../../shelf/data/shelf-query-keys';
import {invalidateAllBookCaches} from './legacy-book-cache';
import {SHELVES_QUERY_KEY} from './shelf-query-keys';
import {BookService} from './book.service';
import {API_CONFIG} from '../../../core/config/api-config';
import {Book} from '../model/book.model';
import {AuthService} from '../../../shared/service/auth.service';

@Service()
export class ShelfService {
  private readonly http = inject(HttpClient);
  private readonly bookService = inject(BookService);
  private readonly authService = inject(AuthService);
  private readonly queryClient = inject(QueryClient);
  private readonly url = `${API_CONFIG.BASE_URL}/api/v1/shelves`;
  private readonly token = this.authService.token;

  private readonly shelvesQuery = injectQuery(() => ({
    ...this.getShelvesQueryOptions(),
    enabled: !!this.token(),
  }));

  readonly shelves = computed(() => this.shelvesQuery.data() ?? []);

  readonly shelvesError = computed<string | null>(() => {
    if (!this.token() || !this.shelvesQuery.isError()) {
      return null;
    }

    const error = this.shelvesQuery.error();
    return error instanceof Error ? error.message : 'Failed to load shelves';
  });

  readonly isShelvesLoading = computed(() => !!this.token() && this.shelvesQuery.isPending());

  constructor() {
    effect(() => {
      const token = this.token();
      if (token === null) {
        this.queryClient.removeQueries({queryKey: SHELVES_QUERY_KEY});
      }
    });
  }

  private getShelvesQueryOptions() {
    return queryOptions({
      queryKey: SHELVES_QUERY_KEY,
      queryFn: async () => this.decorateShelves(await lastValueFrom(this.http.get<Shelf[]>(this.url)))
    });
  }

  reloadShelves(): void {
    void this.queryClient.invalidateQueries({queryKey: SHELVES_QUERY_KEY, exact: true});
  }

  createShelf(shelf: Shelf): Observable<Shelf> {
    return this.http.post<Shelf>(this.url, shelf).pipe(
      tap(() => {
        void this.queryClient.invalidateQueries({queryKey: SHELVES_QUERY_KEY, exact: true});
        void this.queryClient.invalidateQueries({queryKey: shelfQueryKeys.all()});
      })
    );
  }

  updateShelf(shelf: Shelf, id?: number): Observable<Shelf> {
    return this.http.put<Shelf>(`${this.url}/${id}`, shelf).pipe(
      tap(() => {
        void this.queryClient.invalidateQueries({queryKey: SHELVES_QUERY_KEY, exact: true});
        void this.queryClient.invalidateQueries({queryKey: shelfQueryKeys.all()});
        void invalidateAllBookCaches(this.queryClient);
      })
    );
  }

  deleteShelf(id: number): Observable<void> {
    return this.http.delete<void>(`${this.url}/${id}`).pipe(
      tap(() => {
        this.bookService.removeBooksFromShelf(id);
        void this.queryClient.invalidateQueries({queryKey: SHELVES_QUERY_KEY, exact: true});
        void this.queryClient.invalidateQueries({queryKey: shelfQueryKeys.all()});
      })
    );
  }

  getBooksOnShelf(shelfId: number): Observable<Book[]> {
    return this.http.get<Book[]>(`${this.url}/${shelfId}/books`);
  }

  private decorateShelves(shelves: Shelf[]): Shelf[] {
    return shelves.map((shelf) => ({
      ...shelf,
      systemKey: this.getSystemKey(shelf),
    }));
  }

  private getSystemKey(shelf: Shelf): Shelf['systemKey'] {
    return isKoboShelf(shelf) ? 'kobo' : null;
  }

}
