import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Button } from '@openng/optimus-ui/button';
import { ProgressSpinner } from '@openng/optimus-ui/progressspinner';
import { Tag } from '@openng/optimus-ui/tag';
import { translateSignal, TranslocoDirective } from '@jsverse/transloco';
import { LucidePencil, LucideSearch, LucideUser } from '@lucide/angular';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { AuthorQueryService } from '../../data/author-query.service';
import { UrlHelperService } from '../../../../shared/service/url-helper.service';
import { UserService } from '../../../settings/user-management/user.service';
import { AuthorMatchComponent } from '../author-match/author-match.component';
import { AuthorEditorComponent } from '../author-editor/author-editor.component';
import { injectAuthorQuickMatch } from '../../components/author-quick-match';
import { PageTitleService } from '../../../../shared/service/page-title.service';
import { createBrowseResults } from '../../../../shared/browse/results';
import { BookQueryService } from '../../../book/data/book-query.service';
import { DEFAULT_BOOK_SORT_TERMS } from '../../../book/data/book-query-params';
import { injectInfiniteQuery, injectQuery } from '@tanstack/angular-query';
import { BookGridComponent } from '../../../book/components/book-grid/book-grid.component';
import { AppPageHeaderComponent } from '../../../../shared/layout/page-header/app.page-header.component';
import { type PageHeader } from '../../../../shared/layout/page-header/page-header.service';
import { type TabItem } from '../../../../shared/ui/tabs/app-tab-list.component';
import { AppTabContentDirective, AppTabPanelDirective, AppTabsDirective } from '../../../../shared/ui/tabs/app-tabs.directives';
import { injectQueryTab } from '../../../../shared/ui/tabs/query-tab';

@Component({
  selector: 'app-author-detail',
  standalone: true,
  templateUrl: './author-detail.component.html',
  styleUrls: ['./author-detail.component.scss'],
  imports: [
    AppPageHeaderComponent,
    AppTabsDirective,
    AppTabPanelDirective,
    AppTabContentDirective,
    Button,
    ProgressSpinner,
    Tag,
    TranslocoDirective,
    Tooltip,
    AuthorMatchComponent,
    AuthorEditorComponent,
    BookGridComponent,
  ]
})
export class AuthorDetailComponent {
  private readonly urlHelper = inject(UrlHelperService);
  private readonly authorQueries = inject(AuthorQueryService);

  private readonly route = inject(ActivatedRoute);
  private readonly bookQueryService = inject(BookQueryService);
  protected userService = inject(UserService);
  private readonly pageTitle = inject(PageTitleService);

  private readonly authorId = Number(this.route.snapshot.paramMap.get('authorId'));
  protected readonly authorQuery = injectQuery(() => this.authorQueries.detail(this.authorId));
  isExpanded = false;
  readonly photoTimestamp = signal(Date.now());
  readonly hasPhoto = linkedSignal({source: this.photoTimestamp, computation: () => true});
  protected readonly authorQuickMatch = injectAuthorQuickMatch();

  readonly booksQuery = injectInfiniteQuery(() => ({
    ...this.bookQueryService.infinitePage({
      size: 30,
      sort: DEFAULT_BOOK_SORT_TERMS,
      facets: {
        author: {include: [this.authorQuery.data()?.name ?? ''], exclude: []}
      },
    }),
    enabled: this.authorQuery.data() != null,
  }));

  readonly results = createBrowseResults({
    query: this.booksQuery,
    listKey: computed(() => this.authorQuery.data()?.name ?? ''),
    artworkUrls: () => [],
    scrollToTop: () => undefined,
  });


  private readonly authorsLabel = translateSignal('layout.menu.authors');
  private readonly booksTabLabel = translateSignal('authorBrowser.detail.booksTab');
  private readonly editTabLabel = translateSignal('authorBrowser.detail.editTab');
  private readonly matchTabLabel = translateSignal('authorBrowser.detail.matchTab');
  private readonly tabs = computed<TabItem[]>(() => [
    {id: 'books', label: this.booksTabLabel(), icon: LucideUser.icon},
    ...(this.canEditMetadata
      ? [
          {id: 'edit', label: this.editTabLabel(), icon: LucidePencil.icon},
          {id: 'match', label: this.matchTabLabel(), icon: LucideSearch.icon},
        ]
      : []),
  ]);
  readonly tab = injectQueryTab(() => this.tabs().map(tab => tab.id), 'books');
  protected readonly pageHeader = computed<PageHeader>(() => ({
    title: this.authorQuery.data()?.name,
    breadcrumbs: [{label: this.authorsLabel(), commands: ['/authors']}],
    tabs: this.tabs(),
    selectedTabId: this.tab.active(),
  }));

  get photoUrl(): string {
    const author = this.authorQuery.data();
    if (!author) return '';
    return this.urlHelper.getAuthorPhotoUrl(author.id, this.photoTimestamp());
  }

  get canEditMetadata(): boolean {
    const user = this.userService.getCurrentUser();
    return !!user?.permissions?.admin || !!user?.permissions?.canEditMetadata;
  }

  constructor() {
    effect(() => {
      const author = this.authorQuery.data();
      if (author) {
        this.pageTitle.setPageTitle(author.name);
      }
    });
  }

  onPhotoError(): void {
    this.hasPhoto.set(false);
  }

  onAuthorUpdated(): void {
    this.photoTimestamp.set(Date.now());
  }

  quickMatch(): void {
    const author = this.authorQuery.data();
    if (!author || this.authorQuickMatch.isPending()) return;
    this.authorQuickMatch.run(author.id, () => this.onAuthorUpdated());
  }
}
