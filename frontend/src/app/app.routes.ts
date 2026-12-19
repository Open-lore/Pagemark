import {inject} from '@angular/core';
import {Router, Routes} from '@angular/router';
import {AppLayoutComponent} from './shared/layout/layout-main/app.layout.component';
import {LoginComponent} from './shared/components/login/login.component';
import {AuthChildGuard, AuthGuard} from './core/security/auth.guard';
import {ChangePasswordComponent} from './shared/components/change-password/change-password.component';
import {SetupComponent} from './shared/components/setup/setup.component';
import {SetupGuard} from './shared/components/setup/setup.guard';
import {SetupRedirectGuard} from './shared/components/setup/setup-redirect.guard';
import {EmptyComponent} from './shared/components/empty/empty.component';
import {OidcCallbackComponent} from './core/security/oidc-callback/oidc-callback.component';
import {DashboardPageComponent} from './features/dashboard/components/dashboard-page/dashboard-page.component';
import {LoginGuard} from './shared/components/setup/login.guard';
import {BookdropGuard} from './core/security/guards/bookdrop.guard';
import {StatsGuard} from './core/security/guards/stats.guard';
import {EditMetadataGuard} from './core/security/guards/edit-metdata.guard';
import {UNSHELVED_BROWSE_SCOPE, validBookBrowseScope} from './features/book/browse/book-browse-scope';
import {dashboardRowScopeResolver} from './features/dashboard/dashboard-rows';
import {type StatsPageId} from './features/stats/card/stats-context';

const loadBookBrowsePage = () =>
  import('./features/book/browse/book-browse-page.component').then(m => m.BookBrowsePageComponent);
const loadBookBrowseFilterPage = () =>
  import('./features/book/browse/book-browse-filter-page.component').then(m => m.BookBrowseFilterPageComponent);

const loadStatsPage = () =>
  import('./features/stats/page/stats-page.component').then(m => m.StatsPageComponent);

const redirectToStatsTab = (tab: StatsPageId) => () =>
  inject(Router).createUrlTree(['/stats'], {queryParams: {tab}});

const bookBrowseRoutes = () => [
  {path: '', loadComponent: loadBookBrowsePage},
  {path: 'filter', loadComponent: loadBookBrowseFilterPage},
];

export const routes: Routes = [
  {
    path: '',
    canActivate: [SetupRedirectGuard],
    pathMatch: 'full',
    component: EmptyComponent
  },
  {
    path: 'setup',
    component: SetupComponent,
    canActivate: [SetupGuard]
  },
  {path: 'oauth2-callback', component: OidcCallbackComponent},
  {
    path: '',
    component: AppLayoutComponent,
    canActivateChild: [AuthChildGuard],
    children: [
      {path: 'dashboard', component: DashboardPageComponent},
      {path: 'dashboard/:rowId/books', resolve: {browseScope: dashboardRowScopeResolver}, children: bookBrowseRoutes()},
      {path: 'all-books', children: bookBrowseRoutes()},
      {path: 'settings', loadComponent: () => import('./features/settings/settings.component').then(m => m.SettingsComponent)},
      {path: 'library/:libraryId/books', canActivateChild: [validBookBrowseScope], children: bookBrowseRoutes()},
      {path: 'shelf/:shelfId/books', canActivateChild: [validBookBrowseScope], children: bookBrowseRoutes()},
      {path: 'unshelved-books', data: {browseScope: UNSHELVED_BROWSE_SCOPE}, children: bookBrowseRoutes()},
      {path: 'series', loadComponent: () => import('./features/series-browser/components/series-browser/series-browser.component').then(m => m.SeriesBrowserComponent)},
      {path: 'series/:seriesName', loadComponent: () => import('./features/book/components/series-page/series-page.component').then(m => m.SeriesPageComponent)},
      {path: 'authors', children: [
        {path: '', loadComponent: () => import('./features/author/browse/author-browse-page.component').then(m => m.AuthorBrowsePageComponent)},
        {path: 'filter', loadComponent: () => import('./features/author/browse/author-browse-filter-page.component').then(m => m.AuthorBrowseFilterPageComponent)},
      ]},
      {path: 'author/:authorId', loadComponent: () => import('./features/author/detail/author-detail/author-detail.component').then(m => m.AuthorDetailComponent)},
      {path: 'magic-shelf/:magicShelfId/books', canActivateChild: [validBookBrowseScope], children: bookBrowseRoutes()},
      {path: 'book/:bookId', loadComponent: () => import('./features/metadata/component/book-metadata-center/book-metadata-center.component').then(m => m.BookMetadataCenterComponent)},
      {path: 'bookdrop', loadComponent: () => import('./features/bookdrop/component/bookdrop-file-review/bookdrop-file-review.component').then(m => m.BookdropFileReviewComponent), canActivate: [BookdropGuard]},
      {path: 'metadata-manager', loadComponent: () => import('./features/metadata/component/metadata-manager/metadata-manager.component').then(m => m.MetadataManagerComponent), canActivate: [EditMetadataGuard]},
      {path: 'stats', loadComponent: loadStatsPage, canActivate: [StatsGuard], runGuardsAndResolvers: 'paramsOrQueryParamsChange'},
      {path: 'library-stats', pathMatch: 'full', redirectTo: redirectToStatsTab('library')},
      {path: 'reading-stats', pathMatch: 'full', redirectTo: redirectToStatsTab('reading')},
      {path: 'notebook', loadComponent: () => import('./features/notebook/components/notebook/notebook.component').then(m => m.NotebookComponent)},
      {path: 'design-system', loadComponent: () => import('./features/design-system/design-system.component').then(m => m.DesignSystemComponent)},
      {path: 'design-system/form/library', loadComponent: () => import('./features/design-system/forms/library-form.component').then(m => m.LibraryFormExampleComponent)},
      {path: 'design-system/form/device', loadComponent: () => import('./features/design-system/forms/device-form.component').then(m => m.DeviceFormExampleComponent)},
      {path: 'design-system/form/everything', loadComponent: () => import('./features/design-system/forms/everything-form.component').then(m => m.EverythingFormExampleComponent)},
    ]
  },
  {
    path: 'pdf-reader/book/:bookId',
    loadComponent: () => import('./features/readers/pdf-reader/pdf-reader.component').then(m => m.PdfReaderComponent),
    canActivate: [AuthGuard]
  },
  {
    path: 'pdf-reader/incognito/book/:bookId',
    loadComponent: () => import('./features/readers/pdf-reader/pdf-reader.component').then(m => m.PdfReaderComponent),
    canActivate: [AuthGuard],
    data: {trackingEnabled: false}
  },
  {
    path: 'ebook-reader/book/:bookId',
    loadComponent: () => import('./features/readers/ebook-reader/ebook-reader.component').then(m => m.EbookReaderComponent),
    canActivate: [AuthGuard]
  },
  {
    path: 'ebook-reader/incognito/book/:bookId',
    loadComponent: () => import('./features/readers/ebook-reader/ebook-reader.component').then(m => m.EbookReaderComponent),
    canActivate: [AuthGuard],
    data: {trackingEnabled: false}
  },
  {
    path: 'cbx-reader/book/:bookId',
    loadComponent: () => import('./features/readers/cbx-reader/cbx-reader.component').then(m => m.CbxReaderComponent),
    canActivate: [AuthGuard]
  },
  {
    path: 'cbx-reader/incognito/book/:bookId',
    loadComponent: () => import('./features/readers/cbx-reader/cbx-reader.component').then(m => m.CbxReaderComponent),
    canActivate: [AuthGuard],
    data: {trackingEnabled: false}
  },
  {
    path: 'audiobook-player/book/:bookId',
    loadComponent: () => import('./features/readers/audiobook-player/audiobook-player.component').then(m => m.AudiobookPlayerComponent),
    canActivate: [AuthGuard]
  },
  {
    path: 'login',
    component: LoginComponent,
    canActivate: [LoginGuard]
  },
  {
    path: 'change-password',
    component: ChangePasswordComponent
  },
  {
    path: '**',
    redirectTo: 'login',
    pathMatch: 'full'
  }
];
