import {describe, expect, it} from 'vitest';

import {routes} from './app.routes';
import {AuthChildGuard, AuthGuard} from './core/security/auth.guard';
import {BookdropGuard} from './core/security/guards/bookdrop.guard';
import {EditMetadataGuard} from './core/security/guards/edit-metdata.guard';
import {StatsGuard} from './core/security/guards/stats.guard';
import {LoginGuard} from './shared/components/setup/login.guard';
import {SetupGuard} from './shared/components/setup/setup.guard';
import {SetupRedirectGuard} from './shared/components/setup/setup-redirect.guard';

describe('app routes', () => {
  it('defines the setup and auth entry routes', () => {
    const rootRedirect = routes.find(route => route.path === '' && route.pathMatch === 'full');
    const setupRoute = routes.find(route => route.path === 'setup');
    const loginRoute = routes.find(route => route.path === 'login');
    const wildcardRoute = routes.find(route => route.path === '**');

    expect(rootRedirect?.canActivate).toEqual([SetupRedirectGuard]);
    expect(setupRoute?.canActivate).toEqual([SetupGuard]);
    expect(loginRoute?.canActivate).toEqual([LoginGuard]);
    expect(wildcardRoute?.redirectTo).toBe('login');
  });

  it('defines the authenticated shell routes behind the auth guard', () => {
    const shellRoute = routes.find(route => route.path === '' && Array.isArray(route.children));
    const children = shellRoute?.children ?? [];
    const browsePage = (path: string) => children.find(route => route.path === path)
      ?.children?.find(route => route.path === '');
    const browseFilterPage = (path: string) => children.find(route => route.path === path)
      ?.children?.find(route => route.path === 'filter');

    expect(children).toHaveLength(23);
    expect(children.find(route => route.path === 'browse/filter')).toBeUndefined();
    expect(shellRoute?.canActivateChild).toEqual([AuthChildGuard]);
    expect(children.find(route => route.path === 'dashboard')?.canActivate).toBeUndefined();
    expect(children.find(route => route.path === 'all-books')?.canActivate).toBeUndefined();
    expect(children.find(route => route.path === 'magic-shelf/:magicShelfId/books')?.canActivate).toBeUndefined();
    expect(children.find(route => route.path === 'notebook')?.canActivate).toBeUndefined();
    expect(typeof browsePage('all-books')?.loadComponent).toBe('function');
    expect(typeof browseFilterPage('all-books')?.loadComponent).toBe('function');
    expect(children.find(route => route.path === 'browse')).toBeUndefined();
    expect(typeof browsePage('library/:libraryId/books')?.loadComponent).toBe('function');
    expect(typeof browsePage('shelf/:shelfId/books')?.loadComponent).toBe('function');
    expect(typeof browsePage('unshelved-books')?.loadComponent).toBe('function');
    expect(typeof browsePage('magic-shelf/:magicShelfId/books')?.loadComponent).toBe('function');
    expect(typeof children.find(route => route.path === 'design-system')?.loadComponent).toBe('function');
    expect(typeof children.find(route => route.path === 'design-system/form/library')?.loadComponent).toBe('function');
    expect(typeof children.find(route => route.path === 'design-system/form/device')?.loadComponent).toBe('function');
    expect(typeof children.find(route => route.path === 'design-system/form/everything')?.loadComponent).toBe('function');
  });

  it('defines guarded lazy routes for metadata, stats, and bookdrop', () => {
    const shellRoute = routes.find(route => route.path === '' && Array.isArray(route.children));
    const children = shellRoute?.children ?? [];

    expect(children.find(route => route.path === 'bookdrop')?.canActivate).toEqual([BookdropGuard]);
    expect(children.find(route => route.path === 'metadata-manager')?.canActivate).toEqual([EditMetadataGuard]);
    expect(children.find(route => route.path === 'stats')?.canActivate).toEqual([StatsGuard]);
    expect(typeof children.find(route => route.path === 'library-stats')?.redirectTo).toBe('function');
    expect(typeof children.find(route => route.path === 'reading-stats')?.redirectTo).toBe('function');

    expect(typeof children.find(route => route.path === 'settings')?.loadComponent).toBe('function');
    expect(typeof children.find(route => route.path === 'series')?.loadComponent).toBe('function');
    expect(typeof children.find(route => route.path === 'book/:bookId')?.loadComponent).toBe('function');
  });

  it('defines the dedicated reader routes outside the shell', () => {
    expect(routes.find(route => route.path === 'pdf-reader/book/:bookId')?.canActivate).toEqual([AuthGuard]);
    expect(routes.find(route => route.path === 'ebook-reader/book/:bookId')?.canActivate).toEqual([AuthGuard]);
    expect(routes.find(route => route.path === 'cbx-reader/book/:bookId')?.canActivate).toEqual([AuthGuard]);
    expect(routes.find(route => route.path === 'audiobook-player/book/:bookId')?.canActivate).toEqual([AuthGuard]);

    for (const reader of ['pdf-reader', 'ebook-reader', 'cbx-reader']) {
      const route = routes.find(candidate => candidate.path === `${reader}/incognito/book/:bookId`);
      expect(route?.canActivate).toEqual([AuthGuard]);
      expect(route?.data?.['trackingEnabled']).toBe(false);
    }
  });

  it('keeps the callback and password routes outside the authenticated shell', () => {
    expect(routes.find(route => route.path === 'oauth2-callback')?.component).toBeDefined();
    expect(routes.find(route => route.path === 'change-password')?.component).toBeDefined();
    expect(routes.find(route => route.path === 'change-password')?.canActivate).toBeUndefined();
  });
});
