import {provideZonelessChangeDetection, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

import {getTranslocoModule} from '../../../core/testing/transloco-testing';
import {LayoutService} from '../layout.service';
import {AppSidebarItemRowComponent} from './app.sidebar-item-row.component';

describe('AppSidebarItemRowComponent', () => {
  let fixture: ComponentFixture<AppSidebarItemRowComponent>;
  let component: AppSidebarItemRowComponent;
  const currentPath = signal('/');
  const desktopSidebarCollapsed = signal(false);

  beforeEach(() => {
    currentPath.set('/');
    desktopSidebarCollapsed.set(false);
    TestBed.configureTestingModule({
      imports: [AppSidebarItemRowComponent, getTranslocoModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {provide: LayoutService, useValue: {currentPath, desktopSidebarCollapsed, sidebarEditing: signal(false)}},
      ],
    });
    fixture = TestBed.createComponent(AppSidebarItemRowComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('item', {id: 'dashboard', label: 'Dashboard', routerLink: ['/dashboard']});
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('reports route as active and marks the rendered link with aria-current', async () => {
    currentPath.set('/dashboard');
    await fixture.whenStable();

    const link = (fixture.nativeElement as HTMLElement).querySelector('a');
    expect(component.isRouteActive()).toBe(true);
    expect(link?.getAttribute('aria-current')).toBe('page');
  });

  it('reports route as inactive when the path differs', async () => {
    currentPath.set('/library/1/books');
    await fixture.whenStable();

    const link = (fixture.nativeElement as HTMLElement).querySelector('a');
    expect(component.isRouteActive()).toBe(false);
    expect(link?.getAttribute('aria-current')).toBeNull();
  });

  it('formats book counts into compact labels', () => {
    expect(component.formattedCount()).toBe('');

    fixture.componentRef.setInput('item', {id: 'series', label: 'Series', bookCount: 42});
    expect(component.formattedCount()).toBe('42');

    fixture.componentRef.setInput('item', {id: 'books', label: 'Books', bookCount: 1250});
    expect(component.formattedCount()).toBe('1.2K');
  });

  it('derives icon selection from the item icon fields', () => {
    expect(component.iconSelection()).toBeNull();

    fixture.componentRef.setInput('item', {id: 'books', label: 'Books', icon: 'book'});
    expect(component.iconSelection()).toEqual({type: 'LUCIDE', value: 'book'});

    fixture.componentRef.setInput('item', {id: 'custom', label: 'Custom', icon: 'my-svg', iconType: 'CUSTOM_SVG'});
    expect(component.iconSelection()).toEqual({type: 'CUSTOM_SVG', value: 'my-svg'});
  });

  it('dismisses the collapsed link tooltip when the link is clicked', async () => {
    desktopSidebarCollapsed.set(true);
    await fixture.whenStable();

    const link = (fixture.nativeElement as HTMLElement).querySelector('a') as HTMLAnchorElement;
    link.dispatchEvent(new MouseEvent('mouseenter'));
    expect(document.querySelector('[role="tooltip"]')?.textContent?.trim()).toBe('Dashboard');

    link.dispatchEvent(new Event('click', {bubbles: true}));
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });

  it('dismisses the unhealthy library tooltip when tapped inside a link', async () => {
    fixture.componentRef.setInput('item', {
      id: 'library-1',
      label: 'Books',
      routerLink: ['/library/1/books'],
      unhealthy: true,
    });
    await fixture.whenStable();

    const indicator = (fixture.nativeElement as HTMLElement).querySelector('[role="img"]') as HTMLElement;
    const pointerDown = new Event('pointerdown', {bubbles: true});
    Object.defineProperty(pointerDown, 'pointerType', {value: 'touch'});
    indicator.dispatchEvent(pointerDown);
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull();

    indicator.dispatchEvent(new Event('click', {bubbles: true}));
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });
});
