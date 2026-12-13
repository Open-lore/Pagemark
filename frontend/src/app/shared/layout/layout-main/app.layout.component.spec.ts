import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { getTranslocoModule } from '../../../core/testing/transloco-testing';
import { AppLayoutComponent } from './app.layout.component';
import { AppSidebarComponent } from '../layout-sidebar/app.sidebar.component';
import { AppMobileTopbarComponent } from '../layout-mobile-topbar/app.mobile-topbar.component';
import { LocalStorageService } from '../../service/local-storage.service';
import { LayoutService } from '../layout.service';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  template: '',
})
class StubSidebarComponent {}

@Component({
  selector: 'app-mobile-topbar',
  standalone: true,
  template: '',
})
class StubMobileTopbarComponent {}

@Component({
  standalone: true,
  template: '',
})
class DummyRouteComponent {}

describe('AppLayoutComponent', () => {
  let fixture: ComponentFixture<AppLayoutComponent>;
  let router: Router;
  let layoutService: LayoutService;

  const localStorageValues: Record<string, unknown> = {};
  const localStorageService = {
    get: vi.fn((key: string) => localStorageValues[key]),
    set: vi.fn((key: string, value: unknown) => {
      localStorageValues[key] = value;
    }),
  };

  beforeEach(async () => {
    for (const key of Object.keys(localStorageValues)) {
      delete localStorageValues[key];
    }
    localStorageValues['sidebarWidth'] = 225;
    localStorageService.get.mockClear();
    localStorageService.set.mockClear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [
        AppLayoutComponent,
        getTranslocoModule(),
      ],
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'next', component: DummyRouteComponent },
        ]),
        { provide: LocalStorageService, useValue: localStorageService },
      ],
    });

    TestBed.overrideComponent(AppLayoutComponent, {
      remove: {
        imports: [AppSidebarComponent, AppMobileTopbarComponent],
      },
      add: {
        imports: [StubSidebarComponent, StubMobileTopbarComponent],
      },
    });

    fixture = TestBed.createComponent(AppLayoutComponent);
    router = TestBed.inject(Router);
    layoutService = TestBed.inject(LayoutService);

    fixture.detectChanges();
    await router.navigateByUrl('/');
    fixture.detectChanges();
  });

  afterEach(() => {
    document.body.classList.remove('mobile-shell:overflow-hidden', 'cursor-col-resize!', 'select-none');
    fixture?.destroy();
    vi.restoreAllMocks();
  });

  it('closes the mobile sidebar when the mask is clicked', () => {
    layoutService.mobileDrawerOpen.set(true);
    fixture.detectChanges();

    const mask = fixture.nativeElement.querySelector('button[aria-label="Close navigation"]') as HTMLButtonElement;
    mask.click();
    fixture.detectChanges();

    expect(layoutService.mobileDrawerOpen()).toBe(false);
  });

  it('toggles the body scroll lock with mobile sidebar state', () => {
    layoutService.mobileDrawerOpen.set(true);
    fixture.detectChanges();

    expect(document.body.classList.contains('mobile-shell:overflow-hidden')).toBe(true);

    layoutService.mobileDrawerOpen.set(false);
    fixture.detectChanges();

    expect(document.body.classList.contains('mobile-shell:overflow-hidden')).toBe(false);
  });

  it('closes the mobile sidebar on navigation', async () => {
    layoutService.mobileDrawerOpen.set(true);
    fixture.detectChanges();

    await router.navigateByUrl('/next');
    fixture.detectChanges();

    expect(layoutService.mobileDrawerOpen()).toBe(false);
  });

  it('cleans up an active sidebar resize when the component is destroyed', () => {
    const component = fixture.componentInstance;

    layoutService.sidebarCollapsed.set(false);
    layoutService.isDesktop.set(true);
    component.startResize(new MouseEvent('mousedown', { clientX: 200 }));
    fixture.detectChanges();
    const wrapper = fixture.nativeElement.querySelector('.layout-wrapper') as HTMLDivElement;
    expect(document.body.classList.contains('cursor-col-resize!')).toBe(true);
    expect(document.body.classList.contains('select-none')).toBe(true);
    expect(wrapper.classList.contains('transition-none')).toBe(true);

    fixture.destroy();
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 260 }));

    expect(document.body.classList.contains('cursor-col-resize!')).toBe(false);
    expect(document.body.classList.contains('select-none')).toBe(false);
    expect(layoutService.sidebarWidth()).toBe(225);
  });

  it('supports keyboard resizing for the desktop sidebar handle', () => {
    layoutService.sidebarCollapsed.set(false);
    layoutService.isDesktop.set(true);
    layoutService.sidebarWidth.set(225);
    fixture.detectChanges();

    const handle = fixture.nativeElement.querySelector('[role="separator"]') as HTMLDivElement;
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    fixture.detectChanges();

    expect(layoutService.sidebarWidth()).toBe(241);
    expect(localStorageService.set).not.toHaveBeenCalledWith('sidebarWidth', 241);

    handle.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight' }));
    fixture.detectChanges();

    expect(localStorageService.set).toHaveBeenCalledWith('sidebarWidth', 241);
    expect(handle.getAttribute('aria-orientation')).toBe('vertical');
    expect(handle.getAttribute('tabindex')).toBe('0');
  });

  it('collapses and restores the sidebar with Enter on the resize handle', () => {
    layoutService.sidebarCollapsed.set(false);
    layoutService.isDesktop.set(true);
    fixture.detectChanges();
    const handle = fixture.nativeElement.querySelector('[role="separator"]') as HTMLDivElement;

    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    expect(layoutService.sidebarCollapsed()).toBe(true);
    expect(handle.getAttribute('aria-valuetext')).toBe('Collapsed');

    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    expect(layoutService.sidebarCollapsed()).toBe(false);
    expect(handle.hasAttribute('aria-valuetext')).toBe(false);
  });

  it('closes the mobile drawer on Escape and returns focus to the element that opened it', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    layoutService.mobileDrawerOpen.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    const nav = fixture.nativeElement.querySelector('nav') as HTMLElement;
    (nav.querySelector('[tabindex="0"]') as HTMLElement).focus();

    nav.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(layoutService.mobileDrawerOpen()).toBe(false);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('gives the whole layout the collapsed rail width, wider for touch, while preserving the stored expanded width', () => {
    layoutService.sidebarWidth.set(225);
    layoutService.sidebarCollapsed.set(true);
    layoutService.isDesktop.set(true);
    fixture.detectChanges();

    const wrapper = fixture.nativeElement.querySelector('.layout-wrapper') as HTMLElement;
    const sidebar = fixture.nativeElement.querySelector('nav') as HTMLElement;

    expect(wrapper.classList).toContain('[--sidebar-width:3rem]');
    expect(wrapper.classList).toContain('pointer-coarse:[--sidebar-width:3.5rem]');
    expect(document.documentElement.style.getPropertyValue('--sidebar-width')).toBe('225px');
    expect(sidebar.hasAttribute('data-collapsed')).toBe(true);

    layoutService.sidebarCollapsed.set(false);
    fixture.detectChanges();

    expect(wrapper.classList).not.toContain('[--sidebar-width:3rem]');
    expect(document.documentElement.style.getPropertyValue('--sidebar-width')).toBe('225px');
    expect(sidebar.hasAttribute('data-collapsed')).toBe(false);
  });
});
