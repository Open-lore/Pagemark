import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {of, Subject, type Observable} from 'rxjs';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {TranslocoService} from '@jsverse/transloco';

import {AppSettings, KoboSettings} from '../../../../../shared/model/app-settings.model';
import {getTranslocoModule} from '../../../../../core/testing/transloco-testing';
import {SettingsHelperService} from '../../../../../shared/service/settings-helper.service';
import {ShelfService} from '../../../../book/service/shelf.service';
import {UserService, type User} from '../../../user-management/user.service';
import {KoboService, type KoboSyncSettings} from './kobo.service';
import {KoboSyncSettingsComponent} from './kobo-sync-settings-component';
import {AppSettingsService} from '../../../../../shared/service/app-settings.service';
import {ConfirmationService, MessageService} from '@openng/optimus-ui/api';

const DEFAULT_KOBO_SYNC_SETTINGS: KoboSyncSettings = {
  token: '',
  syncEnabled: false,
  progressMarkAsReadingThreshold: 1,
  progressMarkAsFinishedThreshold: 99,
  autoAddToShelf: false,
  readingTrackingEnabled: false,
};

const DEFAULT_KOBO_ADMIN_SETTINGS: KoboSettings = {
  convertToKepub: false,
  conversionLimitInMb: 100,
  convertCbxToEpub: false,
  conversionImageCompressionPercentage: 85,
  conversionLimitInMbForCbx: 100,
  forceEnableHyphenation: false,
  forwardToKoboStore: false,
};

function buildUser(overrides: Partial<User['permissions']> = {}): User {
  return {
    id: 1,
    username: 'admin',
    name: 'Admin',
    email: 'admin@example.com',
    locale: 'en',
    theme: 'grimmory',
    themeAccent: null,
    themeSyncEnabled: true,
    assignedLibraries: [],
    permissions: {admin: false, ...overrides} as User['permissions'],
    userSettings: {} as User['userSettings'],
  };
}

function buildAppSettings(koboSettings: KoboSettings): AppSettings {
  return {koboSettings} as AppSettings;
}

interface KoboTestEnv {
  userState: ReturnType<typeof signal<User | null>>;
  appSettingsState: ReturnType<typeof signal<AppSettings | null>>;
  getUser: () => Observable<KoboSyncSettings>;
  updateSettings?: (settings: KoboSyncSettings) => Observable<KoboSyncSettings>;
}

function setupKoboTest(env: KoboTestEnv): void {
  TestBed.configureTestingModule({
    imports: [KoboSyncSettingsComponent],
    providers: [
      {provide: UserService, useValue: {currentUser: () => env.userState()}},
      {provide: AppSettingsService, useValue: {appSettings: () => env.appSettingsState()}},
      {
        provide: KoboService,
        useValue: {
          getUser: env.getUser,
          updateSettings: env.updateSettings ?? ((s: KoboSyncSettings) => of(s)),
        },
      },
      {provide: SettingsHelperService, useValue: {saveSetting: vi.fn()}},
      {provide: ShelfService, useValue: {reloadShelves: vi.fn()}},
      {provide: TranslocoService, useValue: {translate: vi.fn((key: string) => key)}},
    ],
  });
  TestBed.overrideComponent(KoboSyncSettingsComponent, {set: {template: ''}});
}

describe('KoboSyncSettingsComponent', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('hydrates admin kobo settings when app settings arrive after the user', () => {
    const userState = signal<User | null>(buildUser({admin: true}));
    const appSettingsState = signal<AppSettings | null>(null);

    setupKoboTest({userState, appSettingsState, getUser: () => of(DEFAULT_KOBO_SYNC_SETTINGS)});

    const fixture = TestBed.createComponent(KoboSyncSettingsComponent);
    const component = fixture.componentInstance;

    TestBed.flushEffects();
    expect(component.koboSettings.convertToKepub).toBe(true);

    appSettingsState.set(buildAppSettings({
      convertToKepub: false,
      conversionLimitInMb: 42,
      convertCbxToEpub: true,
      conversionImageCompressionPercentage: 73,
      conversionLimitInMbForCbx: 84,
      forceEnableHyphenation: true,
      forwardToKoboStore: true,
    }));

    TestBed.flushEffects();

    expect(component.koboSettings).toEqual({
      convertToKepub: false,
      conversionLimitInMb: 42,
      convertCbxToEpub: true,
      conversionImageCompressionPercentage: 73,
      conversionLimitInMbForCbx: 84,
      forceEnableHyphenation: true,
      forwardToKoboStore: true,
    });

    fixture.destroy();
  });

  it('does not overwrite an in-flight admin slider edit when settings arrive late', () => {
    const userState = signal<User | null>(buildUser({admin: true}));
    const appSettingsState = signal<AppSettings | null>(null);

    setupKoboTest({userState, appSettingsState, getUser: () => of(DEFAULT_KOBO_SYNC_SETTINGS)});

    const fixture = TestBed.createComponent(KoboSyncSettingsComponent);
    const component = fixture.componentInstance;

    TestBed.flushEffects();

    appSettingsState.set(buildAppSettings(DEFAULT_KOBO_ADMIN_SETTINGS));
    TestBed.flushEffects();

    component.koboSettings.conversionLimitInMb = 250;

    appSettingsState.set(buildAppSettings(DEFAULT_KOBO_ADMIN_SETTINGS));
    TestBed.flushEffects();

    expect(component.koboSettings.conversionLimitInMb).toBe(250);

    fixture.destroy();
  });

  it('preserves edits made while updateSettings is in flight', () => {
    const userState = signal<User | null>(buildUser({canSyncKobo: true}));
    const appSettingsState = signal<AppSettings | null>(null);
    const updateSettings$ = new Subject<KoboSyncSettings>();

    const initialSettings: KoboSyncSettings = {
      token: 'token-abc',
      syncEnabled: true,
      progressMarkAsReadingThreshold: 1,
      progressMarkAsFinishedThreshold: 99,
      autoAddToShelf: false,
      readingTrackingEnabled: false,
    };

    setupKoboTest({
      userState,
      appSettingsState,
      getUser: () => of(initialSettings),
      updateSettings: () => updateSettings$.asObservable(),
    });

    const fixture = TestBed.createComponent(KoboSyncSettingsComponent);
    const component = fixture.componentInstance;

    TestBed.flushEffects();

    // User toggles autoAddToShelf -> triggers updateKoboSettings (which is now in flight).
    component.syncForm.controls.autoAddToShelf.setValue(true);
    component.syncForm.controls.autoAddToShelf.markAsDirty();
    component.onAutoAddToggle(true);

    // Before the response arrives, the user edits a different control.
    component.syncForm.controls.progressMarkAsFinishedThreshold.setValue(4);
    component.syncForm.controls.progressMarkAsFinishedThreshold.markAsDirty();

    // Server confirms the autoAddToShelf change
    updateSettings$.next({
      ...initialSettings,
      autoAddToShelf: true,
    });

    // The newer in-flight edit must not be reverted.
    expect(component.syncForm.controls.progressMarkAsFinishedThreshold.value).toBe(4);
    expect(component.syncForm.controls.progressMarkAsFinishedThreshold.dirty).toBe(true);
    expect(component.syncForm.controls.autoAddToShelf.value).toBe(true);
    expect(component.syncForm.controls.autoAddToShelf.pristine).toBe(true);

    fixture.destroy();
  });

  it('sends the reading tracking opt-in when the toggle is switched on', () => {
    const userState = signal<User | null>(buildUser({canSyncKobo: true}));
    const appSettingsState = signal<AppSettings | null>(null);
    const updateSettings = vi.fn((settings: KoboSyncSettings) => of(settings));

    setupKoboTest({
      userState,
      appSettingsState,
      getUser: () => of({...DEFAULT_KOBO_SYNC_SETTINGS, token: 'token-abc', syncEnabled: true}),
      updateSettings,
    });

    const fixture = TestBed.createComponent(KoboSyncSettingsComponent);
    const component = fixture.componentInstance;
    TestBed.flushEffects();

    expect(component.syncForm.controls.readingTrackingEnabled.value).toBe(false);

    component.syncForm.controls.readingTrackingEnabled.setValue(true);
    component.syncForm.controls.readingTrackingEnabled.markAsDirty();
    component.onReadingTrackingToggle(true);

    expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({readingTrackingEnabled: true}));
    expect(component.syncForm.controls.readingTrackingEnabled.value).toBe(true);

    fixture.destroy();
  });

  it('hydrates the sync form and rendered toggle when user settings load after mount', async () => {
    const userState = signal<User | null>(buildUser({canSyncKobo: true}));
    const appSettingsState = signal<AppSettings | null>(null);
    const koboSettings$ = new Subject<KoboSyncSettings>();

    await TestBed.configureTestingModule({
      imports: [KoboSyncSettingsComponent, getTranslocoModule()],
      providers: [
        {provide: UserService, useValue: {currentUser: () => userState()}},
        {provide: AppSettingsService, useValue: {appSettings: () => appSettingsState()}},
        {provide: KoboService, useValue: {getUser: () => koboSettings$.asObservable()}},
        {provide: SettingsHelperService, useValue: {saveSetting: vi.fn()}},
        {provide: ShelfService, useValue: {reloadShelves: vi.fn()}},
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(KoboSyncSettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    koboSettings$.next({
      token: 'token-123',
      syncEnabled: true,
      progressMarkAsReadingThreshold: 2,
      progressMarkAsFinishedThreshold: 95,
      autoAddToShelf: true,
      readingTrackingEnabled: true,
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const syncToggle = fixture.nativeElement.querySelector('input#koboSyncEnabled') as HTMLInputElement | null;

    expect(syncToggle).not.toBeNull();
    expect(syncToggle?.checked).toBe(true);
    expect(fixture.componentInstance.syncForm.getRawValue()).toEqual({
      token: 'token-123',
      syncEnabled: true,
      progressMarkAsReadingThreshold: 2,
      progressMarkAsFinishedThreshold: 95,
      autoAddToShelf: true,
      readingTrackingEnabled: true,
    });
    expect(fixture.nativeElement.querySelector('input#koboToken')).not.toBeNull();

    const apiPathInput = fixture.nativeElement.querySelector('input#koboApiPath') as HTMLInputElement | null;
    expect(apiPathInput).not.toBeNull();
    expect(apiPathInput?.value).toBe(`${window.location.origin}/api/kobo/token-123`);

    fixture.destroy();
  });

  it('recomputes the API path when the token is regenerated', () => {
    const userState = signal<User | null>(buildUser({canSyncKobo: true}));
    const appSettingsState = signal<AppSettings | null>(null);
    const initialSettings: KoboSyncSettings = {
      ...DEFAULT_KOBO_SYNC_SETTINGS,
      token: 'old-token',
      syncEnabled: true,
    };

    TestBed.configureTestingModule({
      imports: [KoboSyncSettingsComponent],
      providers: [
        {provide: UserService, useValue: {currentUser: () => userState()}},
        {provide: AppSettingsService, useValue: {appSettings: () => appSettingsState()}},
        {
          provide: KoboService,
          useValue: {
            getUser: () => of(initialSettings),
            updateSettings: (s: KoboSyncSettings) => of(s),
            createOrUpdateToken: () => of({...initialSettings, token: 'new-token'}),
          },
        },
        {provide: SettingsHelperService, useValue: {saveSetting: vi.fn()}},
        {provide: ShelfService, useValue: {reloadShelves: vi.fn()}},
        {provide: TranslocoService, useValue: {translate: vi.fn((key: string) => key)}},
      ],
    });
    // Auto-accept the confirmation dialog and stub the toast so no template is needed.
    // The rendered [value]="koboApiPath" binding is covered by the hydration test above;
    // here we assert the recompute at the component-state level after regeneration.
    TestBed.overrideComponent(KoboSyncSettingsComponent, {
      set: {
        template: '',
        providers: [
          {provide: ConfirmationService, useValue: {confirm: (o: {accept?: () => void}) => o.accept?.()}},
          {provide: MessageService, useValue: {add: vi.fn()}},
        ],
      },
    });

    const fixture = TestBed.createComponent(KoboSyncSettingsComponent);
    const component = fixture.componentInstance;

    TestBed.flushEffects();
    expect(component.koboApiPath).toBe(`${window.location.origin}/api/kobo/old-token`);

    component.confirmRegenerateToken();

    expect(component.syncForm.controls.token.value).toBe('new-token');
    expect(component.koboApiPath).toBe(`${window.location.origin}/api/kobo/new-token`);

    fixture.destroy();
  });

  it('builds the full Kobo API path from the token and is empty without one', () => {
    const userState = signal<User | null>(buildUser({canSyncKobo: true}));
    const appSettingsState = signal<AppSettings | null>(null);

    setupKoboTest({userState, appSettingsState, getUser: () => of(DEFAULT_KOBO_SYNC_SETTINGS)});

    const fixture = TestBed.createComponent(KoboSyncSettingsComponent);
    const component = fixture.componentInstance;

    TestBed.flushEffects();

    expect(component.koboApiPath).toBe('');

    component.syncForm.controls.token.setValue('token-xyz');
    expect(component.koboApiPath).toBe(`${window.location.origin}/api/kobo/token-xyz`);

    fixture.destroy();
  });
});
