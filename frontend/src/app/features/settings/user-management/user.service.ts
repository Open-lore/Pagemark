import { computed, effect, inject, Service } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { lastValueFrom, Observable, throwError } from 'rxjs';
import { API_CONFIG } from '../../../core/config/api-config';
import { Library } from '../../book/model/library.model';
import { catchError, map, tap } from 'rxjs/operators';
import { AuthService } from '../../../shared/service/auth.service';
import { DashboardConfig } from '../../dashboard/models/dashboard-config.model';
import type { SidebarLayout } from '../../../shared/layout/layout-sidebar/sidebar-layout';
import { injectQuery, queryOptions, QueryClient } from '@tanstack/angular-query';
import { CURRENT_USER_QUERY_KEY } from './user-query-keys';
import { AppTheme, CustomPrimary } from '../../../shared/model/app-state.model';
import {DEFAULT_UI_FONT, normalizeUiFont, type UiFontPreference} from '../../../shared/model/ui-font.model';
import {type BookDetailLineSortKey} from '../../book/browse/book-browse-fields';

export interface EntityViewPreferences {
  global: EntityViewPreference;
  overrides: EntityViewPreferenceOverride[] | null;
}

export interface SortCriterion {
  field: string;
  direction: 'ASC' | 'DESC';
}

export interface EntityViewPreference {
  sortKey: string;
  sortDir: 'ASC' | 'DESC';
  sortCriteria?: SortCriterion[];
  view: 'GRID' | 'TABLE';
  cardDetail?: BookDetailLineSortKey | null;
  coverSize: number;
  seriesCollapsed: boolean;
  overlayBookType: boolean;
}

export interface EntityViewPreferenceOverride {
  entityType: 'LIBRARY' | 'SHELF' | 'MAGIC_SHELF';
  entityId: number;
  preferences: EntityViewPreference;
}

export interface PerBookSetting {
  pdf: string;
  epub: string;
  cbx: string;
  newPdf?: string;
}

export type PageSpread = 'off' | 'even' | 'odd';


export enum CbxPageViewMode {
  SINGLE_PAGE = 'SINGLE_PAGE',
  TWO_PAGE = 'TWO_PAGE',
  TWO_PAGE_REVERSED = 'TWO_PAGE_REVERSED',
}

export enum CbxPageSplitOption {
  NO_SPLIT = 'NO_SPLIT',
  FIT_SPLIT = 'FIT_SPLIT',
  SPLIT_LEFT_TO_RIGHT = 'SPLIT_LEFT_TO_RIGHT',
  SPLIT_RIGHT_TO_LEFT = 'SPLIT_RIGHT_TO_LEFT',
}

export enum CbxPageSpread {
  EVEN = 'EVEN',
  ODD = 'ODD',
}

export enum CbxBackgroundColor {
  GRAY = 'GRAY',
  BLACK = 'BLACK',
  WHITE = 'WHITE'
}

export enum CbxFitMode {
  ACTUAL_SIZE = 'ACTUAL_SIZE',
  FIT_PAGE = 'FIT_PAGE',
  FIT_WIDTH = 'FIT_WIDTH',
  FIT_HEIGHT = 'FIT_HEIGHT',
  AUTO = 'AUTO'
}

export enum CbxScrollMode {
  PAGINATED = 'PAGINATED',
  INFINITE = 'INFINITE',
  LONG_STRIP = 'LONG_STRIP'
}

export enum CbxReadingDirection {
  LTR = 'LTR',
  RTL = 'RTL'
}

export enum CbxSlideshowInterval {
  THREE_SECONDS = 3000,
  FIVE_SECONDS = 5000,
  TEN_SECONDS = 10000,
  FIFTEEN_SECONDS = 15000,
  THIRTY_SECONDS = 30000
}

export enum CbxMagnifierZoom {
  ZOOM_1_5X = 1.5,
  ZOOM_2X = 2,
  ZOOM_2_5X = 2.5,
  ZOOM_3X = 3,
  ZOOM_4X = 4
}

export enum CbxMagnifierLensSize {
  SMALL = 150,
  MEDIUM = 200,
  LARGE = 250,
  EXTRA_LARGE = 300
}

export interface PdfReaderSetting {
  pageSpread: PageSpread;
  pageZoom: string;
  showSidebar: boolean;
  scrollLayout?: 'vertical' | 'horizontal';
}

export enum PdfPageViewMode {
  SINGLE_PAGE = 'SINGLE_PAGE',
  TWO_PAGE = 'TWO_PAGE',
}

export enum PdfPageSpread {
  EVEN = 'EVEN',
  ODD = 'ODD',
}

export enum PdfBackgroundColor {
  GRAY = 'GRAY',
  BLACK = 'BLACK',
  WHITE = 'WHITE'
}

export enum PdfFitMode {
  ACTUAL_SIZE = 'ACTUAL_SIZE',
  FIT_PAGE = 'FIT_PAGE',
  FIT_WIDTH = 'FIT_WIDTH',
  FIT_HEIGHT = 'FIT_HEIGHT',
  AUTO = 'AUTO'
}

export enum PdfScrollMode {
  PAGINATED = 'PAGINATED',
  INFINITE = 'INFINITE'
}

export interface NewPdfReaderSetting {
  pageSpread: PdfPageSpread;
  pageViewMode: PdfPageViewMode;
  fitMode: PdfFitMode;
  scrollMode?: PdfScrollMode;
  backgroundColor?: PdfBackgroundColor;
}

export interface EbookReaderSetting {
  lineHeight: number;
  justify: boolean;
  hyphenate: boolean;
  maxColumnCount: number;
  gap: number;
  fontSize: number;
  theme: string
  maxInlineSize: number;
  maxBlockSize: number;
  fontFamily: string;
  isDark: boolean;
  flow: 'paginated' | 'scrolled';
  tapToTurnPage?: boolean;
}

export interface EpubReaderSetting {
  theme: string;
  font: string;
  fontSize: number;
  flow: string;
  spread: string;
  lineHeight: number;
  margin: number;
  letterSpacing: number;
  customFontId?: number | null;
}

export interface CbxReaderSetting {
  pageSpread: CbxPageSpread;
  pageViewMode: CbxPageViewMode;
  fitMode: CbxFitMode;
  scrollMode?: CbxScrollMode;
  backgroundColor?: CbxBackgroundColor;
  readingDirection?: CbxReadingDirection;
  slideshowInterval?: CbxSlideshowInterval;
  pageSplitOption?: CbxPageSplitOption;
  brightness?: number;
  emulateBook?: boolean;
  clickToPaginate?: boolean;
  autoCloseMenu?: boolean;
  /** 50–100: max width % of reader for infinite / long-strip (global setting). */
  stripMaxWidthPercent?: number;
}

export interface TableColumnPreference {
  field: string;
  visible: boolean;
  order: number;
}

export interface UserSettings {
  perBookSetting: PerBookSetting;
  pdfReaderSetting: PdfReaderSetting;
  epubReaderSetting: EpubReaderSetting;
  ebookReaderSetting: EbookReaderSetting;
  cbxReaderSetting: CbxReaderSetting;
  newPdfReaderSetting: NewPdfReaderSetting;
  sidebarLayout?: SidebarLayout;
  metadataCenterViewMode: 'route' | 'dialog';
  enableSeriesView: boolean;
  entityViewPreferences: EntityViewPreferences;
  tableColumnPreference?: TableColumnPreference[];
  dashboardConfig?: DashboardConfig;
  koReaderEnabled: boolean;
  autoSaveMetadata: boolean;
}

export interface User {
  id: number;
  username: string;
  name: string;
  email: string;
  locale: string;
  theme: AppTheme;
  themeAccent: CustomPrimary | null;
  themeSyncEnabled: boolean;
  uiFont?: UiFontPreference;
  assignedLibraries: Library[];
  permissions: {
    admin: boolean;
    canUpload: boolean;
    canDownload: boolean;
    canEmailBook: boolean;
    canDeleteBook: boolean;
    canEditMetadata: boolean;
    canManageLibrary: boolean;
    canManageMetadataConfig: boolean;
    canSyncKoReader: boolean;
    canSyncKobo: boolean;
    canAccessOpds: boolean;
    canAccessBookdrop: boolean;
    canAccessLibraryStats: boolean;
    canAccessUserStats: boolean;
    canAccessTaskManager: boolean;
    canManageEmailConfig: boolean;
    canManageGlobalPreferences: boolean;
    canManageIcons: boolean;
    canManageFonts: boolean;
    demoUser: boolean;
    canBulkAutoFetchMetadata: boolean;
    canBulkCustomFetchMetadata: boolean;
    canBulkEditMetadata: boolean;
    canBulkRegenerateCover: boolean;
    canMoveOrganizeFiles: boolean;
    canBulkLockUnlockMetadata: boolean;
    canBulkResetGrimmoryReadProgress?: boolean;
    // TODO(grimmory-cleanup): Remove once the backend no longer serves the legacy Booklore permission name.
    canBulkResetBookloreReadProgress?: boolean;
    canBulkResetKoReaderReadProgress?: boolean;
    canBulkResetBookReadStatus?: boolean;
  };
  userSettings: UserSettings;
  provisioningMethod?: 'LOCAL' | 'OIDC' | 'REMOTE';
}

export interface UserState {
  user: User | null;
  loaded: boolean;
  error: string | null;
}

export interface UserUpdateRequest {
  name?: string;
  email?: string;
  permissions?: User['permissions'];
  assignedLibraries?: number[];
}

export interface UserProfileUpdateRequest {
  name?: string;
  email?: string;
  locale?: string;
  theme?: AppTheme;
  themeAccent?: CustomPrimary | null;
  themeSyncEnabled?: boolean;
  uiFont?: UiFontPreference;
}

@Service()
export class UserService {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly queryClient = inject(QueryClient);
  private readonly apiUrl = `${API_CONFIG.BASE_URL}/api/v1/auth/register`;
  private readonly userUrl = `${API_CONFIG.BASE_URL}/api/v1/users`;
  private readonly token = this.authService.token;

  private readonly userQuery = injectQuery(() => ({
    ...this.getUserQueryOptions(),
    enabled: !!this.token(),
  }));

  readonly currentUser = computed(() => this.userQuery.data() ?? null);
  readonly isUserLoading = computed(() => !!this.token() && this.userQuery.isPending());
  readonly userError = computed<string | null>(() => {
    if (!this.token() || !this.userQuery.isError()) return null;
    const error = this.userQuery.error();
    return error instanceof Error ? error.message : 'Failed to load user';
  });

  constructor() {
    effect(() => {
      const token = this.token();
      if (token === null) {
        this.queryClient.removeQueries({ queryKey: CURRENT_USER_QUERY_KEY });
      }
    });
  }

  getUserQueryOptions() {
    return queryOptions({
      queryKey: CURRENT_USER_QUERY_KEY,
      queryFn: () => lastValueFrom(
        this.http.get<User>(`${this.userUrl}/me`).pipe(
          map(user => this.normalizeUser(user))
        )
      )
    });
  }

  setInitialUser(user: User): void {
    this.queryClient.setQueryData(CURRENT_USER_QUERY_KEY, this.normalizeUser(user));
  }

  getCurrentUser(): User | null {
    return this.currentUser();
  }

  getMyself(): Observable<User> {
    return this.http.get<User>(`${this.userUrl}/me`).pipe(
      map(user => this.normalizeUser(user)),
      tap(user => this.queryClient.setQueryData(CURRENT_USER_QUERY_KEY, user))
    );
  }

  createUser<T extends object>(userData: T): Observable<void> {
    return this.http.post<void>(this.apiUrl, this.serializeUserPayload(userData));
  }

  getUsers(): Observable<User[]> {
    return this.http.get<User[]>(this.userUrl).pipe(
      map(users => users.map(user => this.normalizeUser(user)))
    );
  }

  updateUser(userId: number, updateData: UserUpdateRequest): Observable<User> {
    return this.http.put<User>(`${this.userUrl}/${userId}`, this.serializeUserPayload(updateData)).pipe(
      map(user => this.normalizeUser(user))
    );
  }

  updateUserProfile(userId: number, updateData: UserProfileUpdateRequest): Observable<User> {
    return this.http.put<User>(`${this.userUrl}/${userId}/profile`, updateData).pipe(
      map(user => this.normalizeUser(user)),
      tap(user => {
        if (this.currentUser()?.id === user.id) {
          this.queryClient.setQueryData(CURRENT_USER_QUERY_KEY, user);
        }
      })
    );
  }

  async updateCurrentUserProfile(updateData: UserProfileUpdateRequest): Promise<User | null> {
    const user = this.currentUser();
    if (!user) return null;

    return lastValueFrom(this.updateUserProfile(user.id, updateData));
  }

  deleteUser(userId: number): Observable<void> {
    return this.http.delete<void>(`${this.userUrl}/${userId}`);
  }

  changeUserPassword(userId: number, newPassword: string): Observable<void> {
    const payload = {
      userId: userId,
      newPassword: newPassword
    };
    return this.http.put<void>(`${this.userUrl}/change-user-password`, payload).pipe(
      catchError((error) => {
        const errorMessage = error?.error?.message || 'An unexpected error occurred. Please try again.';
        return throwError(() => new Error(errorMessage));
      })
    );
  }

  changePassword(currentPassword: string, newPassword: string): Observable<void> {
    const payload = {
      currentPassword: currentPassword,
      newPassword: newPassword
    };
    return this.http.put<void>(`${this.userUrl}/change-password`, payload).pipe(
      catchError((error) => {
        const errorMessage = error?.error?.message || 'An unexpected error occurred. Please try again.';
        return throwError(() => new Error(errorMessage));
      })
    );
  }

  updateUserSetting(userId: number, key: string, value: unknown, onError?: () => void, onSuccess?: () => void): void {
    const payload = {
      key,
      value
    };
    this.http.put<void>(`${this.userUrl}/${userId}/settings`, payload, {
      headers: { 'Content-Type': 'application/json' },
      responseType: 'text' as 'json'
    }).subscribe({
      next: () => {
        const currentUser = this.currentUser();
        if (currentUser) {
          const updatedSettings = { ...currentUser.userSettings, [key]: value };
          const updatedUser = { ...currentUser, userSettings: updatedSettings };
          this.queryClient.setQueryData(CURRENT_USER_QUERY_KEY, updatedUser);
        }
        onSuccess?.();
      },
      error: onError,
    });
  }

  private normalizeUser(user: User): User {
    const permissions = user.permissions;
    const theme = user.theme ?? 'grimmory';
    return {
      ...user,
      locale: user.locale ?? 'en',
      theme,
      themeAccent: theme === 'custom' ? user.themeAccent ?? 'orange' : null,
      themeSyncEnabled: user.themeSyncEnabled ?? true,
      uiFont: normalizeUiFont(user.uiFont ?? DEFAULT_UI_FONT),
      permissions: {
        ...permissions,
        canBulkResetGrimmoryReadProgress: permissions.canBulkResetGrimmoryReadProgress ?? permissions.canBulkResetBookloreReadProgress,
        canBulkResetBookloreReadProgress: permissions.canBulkResetBookloreReadProgress ?? permissions.canBulkResetGrimmoryReadProgress,
      }
    };
  }

  private serializeUserPayload<T extends object>(payload: T): T {
    const payloadRecord = payload as Record<string, unknown>;
    const nextPayload: Record<string, unknown> = { ...payloadRecord };

    if ('permissions' in payloadRecord && payloadRecord['permissions'] && typeof payloadRecord['permissions'] === 'object') {
      const permissions = payloadRecord['permissions'] as User['permissions'];
      // TODO(grimmory-cleanup): Drop the legacy Booklore permission alias after the backend accepts only Grimmory names.
      const canBulkResetReadProgress =
        permissions.canBulkResetGrimmoryReadProgress ?? permissions.canBulkResetBookloreReadProgress;

      nextPayload['permissions'] = {
        ...permissions,
        canBulkResetGrimmoryReadProgress: canBulkResetReadProgress,
        canBulkResetBookloreReadProgress: canBulkResetReadProgress,
      };
    }

    if ('permissionBulkResetGrimmoryReadProgress' in payloadRecord || 'permissionBulkResetBookloreReadProgress' in payloadRecord) {
      // TODO(grimmory-cleanup): Drop the flat Booklore form field alias after the create-user API accepts only Grimmory names.
      const canBulkResetReadProgress =
        (payloadRecord['permissionBulkResetGrimmoryReadProgress'] as boolean | undefined)
        ?? (payloadRecord['permissionBulkResetBookloreReadProgress'] as boolean | undefined);

      nextPayload['permissionBulkResetGrimmoryReadProgress'] = canBulkResetReadProgress;
      nextPayload['permissionBulkResetBookloreReadProgress'] = canBulkResetReadProgress;
    }

    return nextPayload as T;
  }
}
