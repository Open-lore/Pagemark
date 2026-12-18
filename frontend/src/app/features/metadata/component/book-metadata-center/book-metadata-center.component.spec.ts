import {signal, type WritableSignal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {ActivatedRoute, convertToParamMap, NavigationSkipped, NavigationSkippedCode, Router, type Event as RouterEvent} from '@angular/router';
import {queryOptions} from '@tanstack/angular-query';
import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {BehaviorSubject, of, Subject} from 'rxjs';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {createQueryClientHarness} from '../../../../core/testing/query-testing';
import {AppSettings, type MetadataPersistenceSettings} from '../../../../shared/model/app-settings.model';
import {LayoutService} from '../../../../shared/layout/layout.service';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {Book} from '../../../book/model/book.model';
import {BookDialogHelperService} from '../../../book/service/book-dialog-helper.service';
import {BookService} from '../../../book/service/book.service';
import {UserService} from '../../../settings/user-management/user.service';
import {BookMetadataCenterComponent} from './book-metadata-center.component';
import {TranslocoService} from '@jsverse/transloco';

describe('BookMetadataCenterComponent', () => {
  let appSettingsSignal: WritableSignal<AppSettings | null>;
  let currentUserSignal: WritableSignal<{permissions?: {admin?: boolean; canEditMetadata?: boolean}} | null>;
  let queryParamMapSubject: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let routerNavigate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    const queryClientHarness = createQueryClientHarness();

    appSettingsSignal = signal<AppSettings | null>(null);
    currentUserSignal = signal({permissions: {admin: true, canEditMetadata: true}});
    queryParamMapSubject = new BehaviorSubject(convertToParamMap({}));
    routerNavigate = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        ...queryClientHarness.providers,
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: new BehaviorSubject(convertToParamMap({bookId: '1'})),
            queryParamMap: queryParamMapSubject.asObservable(),
            snapshot: {queryParamMap: convertToParamMap({})},
          }
        },
        {provide: Router, useValue: {navigate: routerNavigate}},
        {
          provide: BookService,
          useValue: {
            bookDetailQueryOptions: (bookId: number) => queryOptions({
              queryKey: ['books', 'detail', bookId, true],
              queryFn: async (): Promise<Book> => ({id: bookId} as Book),
            }),
          }
        },
        {provide: UserService, useValue: {currentUser: currentUserSignal}},
        {provide: AppSettingsService, useValue: {appSettings: appSettingsSignal}},
        {provide: TranslocoService, useValue: {translate: (key: string) => key, selectTranslate: (key: string) => of(key)}},
        {provide: BookDialogHelperService, useValue: {}},
        {provide: LayoutService, useValue: {isDesktop: signal(true)}},
      ],
    });
  });

  it('shows the sidecar tab only when sidecar JSON is enabled', () => {
    const component = TestBed.runInInjectionContext(() => new BookMetadataCenterComponent());
    TestBed.flushEffects();

    expect(component.canShowSidecarTab).toBe(false);

    appSettingsSignal.set(buildSettings({sidecarEnabled: true}));

    expect(component.canShowSidecarTab).toBe(true);

    appSettingsSignal.set(buildSettings({sidecarEnabled: false}));

    expect(component.canShowSidecarTab).toBe(false);
  });

  it('falls back to the view tab when the query param is invalid', () => {
    queryParamMapSubject.next(convertToParamMap({tab: 'missing'}));
    const component = TestBed.runInInjectionContext(() => new BookMetadataCenterComponent());

    expect(component.activeTab()).toBe('view');
  });

  it('falls back to the view tab when the user cannot open the requested tab', () => {
    currentUserSignal.set({permissions: {admin: false, canEditMetadata: false}});
    queryParamMapSubject.next(convertToParamMap({tab: 'edit'}));
    const component = TestBed.runInInjectionContext(() => new BookMetadataCenterComponent());

    expect(component.activeTab()).toBe('view');
  });

  it('opens a sidecar link once the app settings allow the tab', () => {
    queryParamMapSubject.next(convertToParamMap({tab: 'sidecar'}));
    const component = TestBed.runInInjectionContext(() => new BookMetadataCenterComponent());

    expect(component.activeTab()).toBe('view');

    appSettingsSignal.set(buildSettings({sidecarEnabled: true}));

    expect(component.activeTab()).toBe('sidecar');
  });

  it('closes the dialog when a link inside it points at the page already open', () => {
    const events = new Subject<RouterEvent>();
    const close = vi.fn();
    TestBed.overrideProvider(Router, {useValue: {navigate: routerNavigate, events}});
    TestBed.overrideProvider(DynamicDialogRef, {useValue: {close}});
    TestBed.overrideProvider(DynamicDialogConfig, {useValue: {data: {bookId: 1}}});
    const component = TestBed.runInInjectionContext(() => new BookMetadataCenterComponent());
    component.ngOnInit();

    events.next(new NavigationSkipped(1, '/library/1/books', 'same url', NavigationSkippedCode.IgnoredSameUrlNavigation));

    expect(close).toHaveBeenCalledOnce();
  });
});

function buildSettings({
  diskType = 'LOCAL',
  sidecarEnabled,
}: {
  diskType?: AppSettings['diskType'];
  sidecarEnabled: boolean;
}): AppSettings {
  const metadataPersistenceSettings: MetadataPersistenceSettings = {
    moveFilesToLibraryPattern: false,
    convertCbrCb7ToCbz: false,
    saveToOriginalFile: {
      epub: {enabled: false, maxFileSizeInMb: 250},
      pdf: {enabled: false, maxFileSizeInMb: 250},
      cbx: {enabled: false, maxFileSizeInMb: 250},
      audiobook: {enabled: false, maxFileSizeInMb: 1000},
    },
    sidecarSettings: {
      enabled: sidecarEnabled,
      writeOnUpdate: false,
      writeOnScan: false,
      includeCoverFile: false,
    },
  };

  return {
    diskType,
    metadataPersistenceSettings,
  } as AppSettings;
}
