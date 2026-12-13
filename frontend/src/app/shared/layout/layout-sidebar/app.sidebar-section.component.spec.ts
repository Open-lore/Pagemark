import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { getTranslocoModule } from '../../../core/testing/transloco-testing';
import { AppSidebarSectionComponent } from './app.sidebar-section.component';
import { LayoutService } from '../layout.service';

describe('AppSidebarSectionComponent', () => {
  let fixture: ComponentFixture<AppSidebarSectionComponent>;
  let component: AppSidebarSectionComponent;

  const currentPath = signal('/');
  const sidebarCollapsed = signal(false);
  const isDesktop = signal(true);
  const layoutService = {
    currentPath,
    sidebarCollapsed,
    isDesktop,
    desktopSidebarCollapsed: computed(() => isDesktop() && sidebarCollapsed()),
    sidebarExpandedState: signal<Readonly<Record<string, boolean>>>({}),
    isSidebarExpanded: vi.fn((key: string, defaultExpanded: boolean) => {
      const value = layoutService.sidebarExpandedState()[key];
      return value === undefined ? defaultExpanded : value;
    }),
    setSidebarExpanded: vi.fn((key: string, expanded: boolean) => {
      layoutService.sidebarExpandedState.set({
        ...layoutService.sidebarExpandedState(),
        [key]: expanded,
      });
    }),
  };

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [AppSidebarSectionComponent, getTranslocoModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: LayoutService, useValue: layoutService },
      ],
    });

    fixture = TestBed.createComponent(AppSidebarSectionComponent);
    component = fixture.componentInstance;

    layoutService.sidebarExpandedState.set({});
    layoutService.sidebarCollapsed.set(false);
    layoutService.isDesktop.set(true);
    layoutService.isSidebarExpanded.mockClear();
    layoutService.setSidebarExpanded.mockClear();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('treats sections as default-expanded', async () => {
    fixture.componentRef.setInput('item', {
      id: 'library',
      label: 'Libraries',
      items: [{ id: 'library-1', label: 'Library A', routerLink: ['/library/1/books'] }],
    });

    await fixture.whenStable();

    const host = fixture.nativeElement as HTMLElement;
    const submenu = host.querySelector('ul')?.closest('[aria-hidden]');
    expect(component.expanded()).toBe(true);
    expect(host.querySelector('h2 > button')?.textContent?.trim()).toBe('Libraries');
    expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe('true');
    expect(submenu?.getAttribute('aria-hidden')).toBe('false');
    expect(submenu?.hasAttribute('inert')).toBe(false);
  });

  it('persists expanded state and updates submenu accessibility when toggled', async () => {
    fixture.componentRef.setInput('item', {
      id: 'library',
      label: 'Libraries',
      items: [{ id: 'library-1', label: 'Library A', routerLink: ['/library/1/books'] }],
    });

    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    host.querySelector('button')?.click();
    await fixture.whenStable();

    const submenu = host.querySelector('ul')?.closest('[aria-hidden]');
    expect(layoutService.setSidebarExpanded).toHaveBeenCalledWith('library', false);
    expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
    expect(submenu?.getAttribute('aria-hidden')).toBe('true');
    expect(submenu?.hasAttribute('inert')).toBe(true);
  });

  it('keeps children available while the sidebar is collapsed even if the saved section state is closed', async () => {
    fixture.componentRef.setInput('item', {
      id: 'library',
      label: 'Libraries',
      items: [{ id: 'library-1', label: 'Library A', routerLink: ['/library/1/books'] }],
    });

    layoutService.sidebarExpandedState.set({ 'library': false });
    layoutService.sidebarCollapsed.set(true);
    await fixture.whenStable();

    const host = fixture.nativeElement as HTMLElement;
    const submenu = host.querySelector('ul')?.closest('[aria-hidden]');
    expect(component.expanded()).toBe(false);
    expect(component.submenuVisible()).toBe(true);
    expect(submenu?.getAttribute('aria-hidden')).toBe('false');
    expect(submenu?.hasAttribute('inert')).toBe(false);
  });

  it('shows an empty section as a plain heading and marks it so the collapsed rail can leave it out', async () => {
    fixture.componentRef.setInput('item', { id: 'magicShelf', label: 'Magic Shelves', items: [] });
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('h2')?.textContent?.trim()).toBe('Magic Shelves');
    expect(host.querySelector('h2 button')).toBeNull();
    expect(host.hasAttribute('data-has-items')).toBe(false);

    fixture.componentRef.setInput('item', {
      id: 'magicShelf',
      label: 'Magic Shelves',
      items: [{ id: 'magicShelf:1', label: 'Unread', routerLink: ['/magic-shelf/1/books'] }],
    });
    await fixture.whenStable();

    expect(host.querySelector('h2 button')?.getAttribute('aria-expanded')).toBe('true');
    expect(host.hasAttribute('data-has-items')).toBe(true);
  });
});
