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
    sidebarEditing: signal(false),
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
    layoutService.sidebarEditing.set(false);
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
      more: [],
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
      more: [],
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
      more: [],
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
    fixture.componentRef.setInput('item', { id: 'magicShelf', label: 'Magic Shelves', items: [], more: [] });
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('h2')?.textContent?.trim()).toBe('Magic Shelves');
    expect(host.querySelector('h2 button')).toBeNull();
    expect(host.hasAttribute('data-has-items')).toBe(false);

    fixture.componentRef.setInput('item', {
      id: 'magicShelf',
      label: 'Magic Shelves',
      items: [],
      more: [{ id: 'magicShelf:1', label: 'Unread', routerLink: ['/magic-shelf/1/books'], hidden: true }],
    });
    await fixture.whenStable();

    expect(host.querySelector('h2 button')?.getAttribute('aria-expanded')).toBe('true');
    expect(host.hasAttribute('data-has-items')).toBe(false);
  });

  it('shows a plain heading in edit mode so the group name stays readable', async () => {
    fixture.componentRef.setInput('item', {
      id: 'library',
      label: 'Libraries',
      sort: 'creationAsc',
      items: [{ id: 'library:1', label: 'Alpha', hidden: false }],
      more: [],
    });
    layoutService.sidebarEditing.set(true);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('h2')?.textContent?.trim()).toBe('Libraries');
    expect(host.querySelector('h2 button')).toBeNull();
  });

  it('reveals hidden items in place and remembers the choice', async () => {
    fixture.componentRef.setInput('item', {
      id: 'library',
      label: 'Libraries',
      items: [{ id: 'library:1', label: 'Alpha', hidden: false, routerLink: ['/library/1/books'] }],
      more: [{ id: 'library:2', label: 'Bravo', hidden: true, routerLink: ['/library/2/books'] }],
    });
    await fixture.whenStable();

    const host = fixture.nativeElement as HTMLElement;
    const toggle = () => host.querySelector<HTMLButtonElement>('button[aria-controls="sidebar-more-library"]');
    const hiddenList = () => host.querySelector<HTMLElement>('#sidebar-more-library');
    expect(toggle()?.textContent?.trim()).toBe('More');
    expect(hiddenList()?.hidden).toBe(true);

    toggle()?.click();
    await fixture.whenStable();

    expect(layoutService.setSidebarExpanded).toHaveBeenCalledWith('library:more', true);
    expect(toggle()?.textContent?.trim()).toBe('Less');
    expect(toggle()?.getAttribute('aria-expanded')).toBe('true');
    expect(hiddenList()?.hidden).toBe(false);
    expect(host.querySelector('#sidebar-more-library a')?.textContent).toContain('Bravo');
  });

  it('reorders items with the move buttons and keeps keyboard focus on the moved button', async () => {
    const items = [
      { id: 'library:1', label: 'Alpha', hidden: false },
      { id: 'library:2', label: 'Bravo', hidden: false },
      { id: 'library:3', label: 'Charlie', hidden: false },
    ];
    const section = (order: string[]) => ({
      id: 'library',
      more: [],
      label: 'Libraries',
      sort: 'nameAsc',
      items: order.map((id) => items.find((item) => item.id === id)),
    });
    fixture.componentRef.setInput('item', section(['library:1', 'library:2', 'library:3']));
    layoutService.sidebarEditing.set(true);
    const changes: { sort: string; order: string[] }[] = [];
    component.sortChange.subscribe((change) => {
      changes.push(change);
      fixture.componentRef.setInput('item', section(change.order));
    });
    await fixture.whenStable();

    const button = (label: string) =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    expect(button('Move Alpha up')?.disabled).toBe(true);
    expect(button('Move Charlie down')?.disabled).toBe(true);

    button('Move Charlie up')?.focus();
    button('Move Charlie up')?.click();
    await fixture.whenStable();

    expect(changes).toEqual([{ sort: 'manual', order: ['library:1', 'library:3', 'library:2'] }]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Move Charlie up');
  });
});
