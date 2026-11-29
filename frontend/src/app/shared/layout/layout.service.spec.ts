import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LayoutService } from './layout.service';
import { LocalStorageService } from '../service/local-storage.service';

describe('LayoutService', () => {
  let service: LayoutService;
  let routerEvents: Subject<unknown>;
  let resizeListener: (() => void) | undefined;
  let mobileShellActive = false;
  const localStorageService = {
    get: vi.fn((key: string) => {
      if (key === 'sidebarCollapsed') {
        return false;
      }
      if (key === 'sidebarWidth') {
        return 225;
      }
      return null;
    }),
    set: vi.fn(),
  };

  beforeEach(() => {
    routerEvents = new Subject<unknown>();
    resizeListener = undefined;
    mobileShellActive = false;
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener) => {
      if (type === 'resize') {
        resizeListener = listener as () => void;
      }
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation(vi.fn());
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({
      getPropertyValue: (property: string) =>
        property === '--mobile-shell-active' && mobileShellActive ? '1' : '',
    }) as CSSStyleDeclaration);
    TestBed.configureTestingModule({
      providers: [
        LayoutService,
        { provide: LocalStorageService, useValue: localStorageService },
        {
          provide: Router,
          useValue: {
            url: '/dashboard?tab=recent',
            events: routerEvents.asObservable(),
          },
        },
      ],
    });

    service = TestBed.inject(LayoutService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    localStorageService.get.mockClear();
    localStorageService.set.mockClear();
  });

  it('opens the mobile drawer, and closing it ends sidebar editing', () => {
    service.openMobileSidebar();
    service.sidebarEditing.set(true);
    expect(service.mobileDrawerOpen()).toBe(true);

    service.closeMobileSidebar();
    expect(service.mobileDrawerOpen()).toBe(false);
    expect(service.sidebarEditing()).toBe(false);
  });

  it('shows the desktop sidebar expanded while it is being edited, without changing the preference', () => {
    service.toggleSidebarCollapsed();
    expect(service.desktopSidebarCollapsed()).toBe(true);

    service.sidebarEditing.set(true);
    expect(service.desktopSidebarCollapsed()).toBe(false);
    expect(service.sidebarCollapsed()).toBe(true);
  });

  it('derives desktop state from the mobile shell CSS state', () => {
    expect(service.isDesktop()).toBe(true);

    mobileShellActive = true;
    resizeListener?.();
    expect(service.isDesktop()).toBe(false);

    service.mobileDrawerOpen.set(true);
    mobileShellActive = false;
    resizeListener?.();

    expect(service.isDesktop()).toBe(true);
    expect(service.mobileDrawerOpen()).toBe(false);
  });

  it('closeMobileSidebar resets mobileDrawerOpen to false', () => {
    service.mobileDrawerOpen.set(true);
    service.closeMobileSidebar();
    expect(service.mobileDrawerOpen()).toBe(false);
  });

  it('persists the collapsed state when toggled', () => {
    expect(service.sidebarCollapsed()).toBe(false);

    service.toggleSidebarCollapsed();

    expect(service.sidebarCollapsed()).toBe(true);
    expect(localStorageService.set).toHaveBeenCalledWith('sidebarCollapsed', true);
  });


  it('seeds currentPath from the router URL without query string', () => {
    expect(service.currentPath()).toBe('/dashboard');
  });

  it('updates currentPath on NavigationEnd', () => {
    routerEvents.next(new NavigationEnd(1, '/library/1/books', '/library/1/books'));

    expect(service.currentPath()).toBe('/library/1/books');
  });

  it('cleans up global listeners and router events when destroyed', () => {
    TestBed.resetTestingModule();
    routerEvents.next(new NavigationEnd(1, '/series', '/series'));

    expect(window.removeEventListener).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(service.currentPath()).toBe('/dashboard');
  });
});
