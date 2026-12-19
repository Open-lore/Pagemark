import {MetadataRefreshOptions} from '../../features/metadata/model/request/metadata-refresh-options.model';
import type {MetadataProviderFieldRecord, MetadataProviderScoreFieldName} from '../metadata/metadata-fields';

interface GenericMatchWeights {
  title: number;
  subtitle: number;
  description: number;
  authors: number;
  publisher: number;
  publishedDate: number;
  seriesName: number;
  seriesNumber: number;
  seriesTotal: number;
  isbn13: number;
  isbn10: number;
  language: number;
  pageCount: number;
  categories: number;
  coverImage: number;
}

export type MetadataMatchWeights = GenericMatchWeights & Record<MetadataProviderScoreFieldName, number>;

export interface OidcProviderDetails {
  providerName: string;
  clientId: string;
  issuerUri: string;
  scopes?: string;
  claimMapping: {
    username: string;
    email: string;
    name: string;
    groups: string;
  };
}

export interface OidcAutoProvisionDetails {
  enableAutoProvisioning: boolean;
  allowLocalAccountLinking: boolean;
  defaultPermissions: string[];
  defaultLibraryIds: number[];
}

export interface MetadataProviderSettings {
  openLibrary: OpenLibrary;
  amazon: Amazon;
  google: Google;
  goodReads: Goodreads;
  ranobedb: Ranobedb;
  hardcover: Hardcover;
  comicvine: Comicvine;
  douban: Douban;
  lubimyczytac: Lubimyczytac;
  audible: Audible;
  appleBooks: AppleBooks;
}

export interface OpenLibrary {
  enabled: boolean;
}

export interface Amazon {
  enabled: boolean;
  cookie: string;
  domain: string;
}

export interface Google {
  enabled: boolean;
  language: string;
  apiKey: string;
}

export interface Goodreads {
  enabled: boolean;
}

export interface Ranobedb {
  enabled: boolean;
  preferRomaji: boolean;
}

export interface Hardcover {
  enabled: boolean;
  apiKey: string;
}

export interface Comicvine {
  enabled: boolean;
  apiKey: string;
}

export interface Douban {
  enabled: boolean;
}

export interface Lubimyczytac {
  enabled: boolean;
}

export interface Audible {
  enabled: boolean;
  domain: string;
}

export interface AppleBooks {
  enabled: boolean;
  country: string;
}

export interface FormatWriteSettings {
  enabled: boolean;
  maxFileSizeInMb: number;
}

export interface SaveToOriginalFileSettings {
  epub: FormatWriteSettings;
  pdf: FormatWriteSettings;
  cbx: FormatWriteSettings;
  audiobook: FormatWriteSettings;
}

export interface SidecarSettings {
  enabled: boolean;
  writeOnUpdate: boolean;
  writeOnScan: boolean;
  includeCoverFile: boolean;
}

export interface MetadataPersistenceSettings {
  moveFilesToLibraryPattern: boolean;
  saveToOriginalFile: SaveToOriginalFileSettings;
  convertCbrCb7ToCbz: boolean;
  sidecarSettings?: SidecarSettings;
}

export interface ReviewProviderConfig {
  provider: string;
  enabled: boolean;
  maxReviews: number;
}

export interface PublicReviewSettings {
  downloadEnabled: boolean;
  autoDownloadEnabled: boolean;
  providers: ReviewProviderConfig[];
}

export interface KoboSettings {
  convertToKepub: boolean;
  conversionLimitInMb: number;
  conversionImageCompressionPercentage: number;
  convertCbxToEpub: boolean;
  conversionLimitInMbForCbx: number;
  forceEnableHyphenation: boolean;
  forwardToKoboStore: boolean;
}

export interface CoverCroppingSettings {
  verticalCroppingEnabled: boolean;
  horizontalCroppingEnabled: boolean;
  aspectRatioThreshold: number;
  smartCroppingEnabled: boolean;
}

export interface OidcTestCheck {
  name: string;
  status: 'PASS' | 'FAIL' | 'WARN' | 'SKIP';
  message: string;
}

export interface OidcTestResult {
  success: boolean;
  checks: OidcTestCheck[];
}

export interface AppSettings {
  autoBookSearch: boolean;
  similarBookRecommendation: boolean;
  defaultMetadataRefreshOptions: MetadataRefreshOptions;
  libraryMetadataRefreshOptions: MetadataRefreshOptions[];
  uploadPattern: string;
  opdsServerEnabled: boolean;
  remoteAuthEnabled: boolean;
  oidcEnabled: boolean;
  oidcProviderDetails: OidcProviderDetails;
  oidcProviderClientSecret: string | null;
  oidcRedirectUris: string[];
  oidcAutoProvisionDetails: OidcAutoProvisionDetails;
  maxFileUploadSizeInMb: number;
  metadataProviderSettings: MetadataProviderSettings;
  metadataMatchWeights: MetadataMatchWeights;
  metadataPersistenceSettings: MetadataPersistenceSettings;
  metadataPublicReviewsSettings: PublicReviewSettings;
  koboSettings: KoboSettings;
  coverCroppingSettings: CoverCroppingSettings;
  metadataDownloadOnBookdrop: boolean;
  metadataProviderSpecificFields: MetadataProviderSpecificFields;
  oidcSessionDurationHours: number | null;
  oidcGroupSyncMode: string | null;
  oidcForceOnlyMode: boolean;
  diskType: string;
}

export type MetadataProviderSpecificFields = MetadataProviderFieldRecord<boolean>;

export enum AppSettingKey {
  QUICK_BOOK_MATCH = 'QUICK_BOOK_MATCH',
  AUTO_BOOK_SEARCH = 'AUTO_BOOK_SEARCH',
  SIMILAR_BOOK_RECOMMENDATION = 'SIMILAR_BOOK_RECOMMENDATION',
  LIBRARY_METADATA_REFRESH_OPTIONS = 'LIBRARY_METADATA_REFRESH_OPTIONS',
  UPLOAD_FILE_PATTERN = 'UPLOAD_FILE_PATTERN',
  OPDS_SERVER_ENABLED = 'OPDS_SERVER_ENABLED',
  OIDC_ENABLED = 'OIDC_ENABLED',
  OIDC_PROVIDER_DETAILS = 'OIDC_PROVIDER_DETAILS',
  OIDC_PROVIDER_CLIENT_SECRET = 'OIDC_PROVIDER_CLIENT_SECRET',
  OIDC_REDIRECT_URIS = 'OIDC_REDIRECT_URIS',
  OIDC_AUTO_PROVISION_DETAILS = 'OIDC_AUTO_PROVISION_DETAILS',
  MAX_FILE_UPLOAD_SIZE_IN_MB = 'MAX_FILE_UPLOAD_SIZE_IN_MB',
  METADATA_PROVIDER_SETTINGS = 'METADATA_PROVIDER_SETTINGS',
  METADATA_MATCH_WEIGHTS = 'METADATA_MATCH_WEIGHTS',
  METADATA_PERSISTENCE_SETTINGS = 'METADATA_PERSISTENCE_SETTINGS',
  METADATA_DOWNLOAD_ON_BOOKDROP = 'METADATA_DOWNLOAD_ON_BOOKDROP',
  METADATA_PUBLIC_REVIEWS_SETTINGS = 'METADATA_PUBLIC_REVIEWS_SETTINGS',
  KOBO_SETTINGS = 'KOBO_SETTINGS',
  COVER_CROPPING_SETTINGS = 'COVER_CROPPING_SETTINGS',
  METADATA_PROVIDER_SPECIFIC_FIELDS = 'METADATA_PROVIDER_SPECIFIC_FIELDS',
  OIDC_SESSION_DURATION_HOURS = 'OIDC_SESSION_DURATION_HOURS',
  OIDC_GROUP_SYNC_MODE = 'OIDC_GROUP_SYNC_MODE',
  OIDC_FORCE_ONLY_MODE = 'OIDC_FORCE_ONLY_MODE',
}
