import {CdkScrollable} from '@angular/cdk/scrolling';
import {booleanAttribute, ChangeDetectionStrategy, Component, computed, inject, input, viewChild} from '@angular/core';
import {TranslocoPipe} from '@jsverse/transloco';

import {BrowseGridComponent} from '../../../../shared/browse/grid/grid.component';
import {BrowseEmptyDef, BrowseGridItemDef, BrowseGridSkeletonDef} from '../../../../shared/browse/grid/grid.directives';
import {type BrowseResults} from '../../../../shared/browse/results';
import {CoverScalePreferenceService} from '../../../../shared/service/cover-scale-preference.service';
import {type BookSummary} from '../../data/book-response.models';
import {BookNavigationService} from '../../service/book-navigation.service';
import {BookMenuComponent} from '../book-menu/book-menu.component';
import {BookCardComponent} from '../cards/book-card.component';
import {bookCardHeightForWidth} from '../cards/book-card.layout';
import {BookCardSkeletonComponent} from '../cards/book-card-skeleton.component';

@Component({
  selector: 'app-book-grid',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BookCardComponent,
    BookCardSkeletonComponent,
    BookMenuComponent,
    BrowseEmptyDef,
    BrowseGridComponent,
    BrowseGridItemDef,
    BrowseGridSkeletonDef,
    TranslocoPipe,
  ],
  host: {class: 'block'},
  template: `
    <app-book-menu [openInNewTab]="openInNewTab()" [books]="results().items()" />
    <app-browse-grid
      [scrollContainer]="scrollContainer"
      [items]="results().items()"
      [itemKey]="bookKey"
      [hasNextPage]="results().shownHasNextPage()"
      [status]="results().status()"
      [nextPageError]="results().nextPageError()"
      [fixedColumns]="undefined"
      [minItemWidth]="minItemWidth()"
      [gap]="gap"
      [rowGap]="undefined"
      [estimateItemHeight]="estimateItemHeight"
      [initialErrorMessage]="'browse.book.loadError' | transloco"
      [nextPageErrorMessage]="'browse.book.pageError' | transloco"
      (renderedRange)="results().onRenderedRange($event)"
      (retryInitial)="results().retryInitial()"
      (retryNextPage)="results().retryNextPage()">
      <ng-template [appBrowseGridItemOf]="results().items()" let-book>
        <app-book-card
          [book]="book"
          [showFormatPill]="true"
          [detailMode]="'link'"
          [menuOpen]="menu()?.openBookId() === book.id"
          (action)="bookNavigation.readBook(book)"
          (menuRequested)="menu()?.openFor(book, $event)" />
      </ng-template>
      <ng-template appBrowseGridSkeleton>
        <app-book-card-skeleton />
      </ng-template>
      <ng-template appBrowseEmpty>
        <p class="py-16 text-center text-sm text-text-muted">{{ emptyMessage() }}</p>
      </ng-template>
    </app-browse-grid>
  `,
})
export class BookGridComponent {
  protected readonly bookNavigation = inject(BookNavigationService);
  private readonly coverScale = inject(CoverScalePreferenceService);
  protected readonly scrollContainer = inject(CdkScrollable, {optional: true})?.getElementRef().nativeElement;

  readonly results = input.required<BrowseResults<BookSummary>>();
  readonly emptyMessage = input.required<string>();
  readonly openInNewTab = input(false, {transform: booleanAttribute});

  protected readonly menu = viewChild(BookMenuComponent);
  protected readonly gap = 16;
  protected readonly minItemWidth = computed(() => this.coverScale.currentCardSize().width);
  protected readonly bookKey = (book: BookSummary): number => book.id;
  protected readonly estimateItemHeight = (width: number): number =>
    bookCardHeightForWidth(width, {square: false, metaLines: 2});
}
