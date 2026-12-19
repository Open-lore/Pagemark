import {Component, computed, effect, inject} from '@angular/core';
import {UserService} from './user-management/user.service';
import {GlobalPreferencesComponent} from './global-preferences/global-preferences.component';
import {toSignal} from '@angular/core/rxjs-interop';
import {UserManagementComponent} from './user-management/user-management.component';
import {AuthenticationSettingsComponent} from '../../core/security/oauth2-management/authentication-settings.component';
import {ViewPreferencesParentComponent} from './view-preferences-parent/view-preferences-parent.component';
import {ReaderPreferences} from './reader-preferences/reader-preferences.component';
import {FileNamingPatternComponent} from './file-naming-pattern/file-naming-pattern.component';
import {TaskManagementComponent} from './task-management/task-management.component';
import {AuditLogsComponent} from './audit-logs/audit-logs.component';
import {OpdsSettings} from './opds-settings/opds-settings';
import {MetadataSettingsComponent} from './metadata-settings/metadata-settings-component';
import {DeviceSettingsComponent} from './device-settings/device-settings-component';
import {LibraryMetadataSettingsComponent} from './library-metadata-settings/library-metadata-settings.component';
import {PageTitleService} from "../../shared/service/page-title.service";
import {EmailV2Component} from './email-v2/email-v2.component';
import {translateSignal, TranslocoService} from '@jsverse/transloco';
import {
  LucideBookOpen,
  LucideDatabase,
  LucideFolderTree,
  type LucideIconData,
  LucideLayoutGrid,
  LucideLibraryBig,
  LucideListChecks,
  LucideMail,
  LucidePlug,
  LucideRss,
  LucideScrollText,
  LucideSettings,
  LucideShieldCheck,
  LucideUsers,
} from '@lucide/angular';
import {AppPageHeaderComponent} from '../../shared/layout/page-header/app.page-header.component';
import {type PageHeader} from '../../shared/layout/page-header/page-header.service';
import {AppTabContentDirective, AppTabPanelDirective, AppTabsDirective} from '../../shared/ui/tabs/app-tabs.directives';
import {injectQueryTab} from '../../shared/ui/tabs/query-tab';

export enum SettingsTab {
  ViewPreferences = 'view',
  ReaderSettings = 'reader',
  DeviceSettings = 'device',
  UserManagement = 'user',
  EmailSettingsV2 = 'email-v2',
  NamingPattern = 'naming-pattern',
  MetadataSettings = 'metadata',
  LibraryMetadataSettings = 'metadata-library',
  ApplicationSettings = 'application',
  AuthenticationSettings = 'authentication',
  OpdsV2 = 'opds',
  Tasks = 'task',
  AuditLogs = 'audit-logs',
}

@Component({
  selector: 'app-settings',
  imports: [
    AppPageHeaderComponent,
    AppTabsDirective,
    AppTabPanelDirective,
    AppTabContentDirective,
    GlobalPreferencesComponent,
    UserManagementComponent,
    AuthenticationSettingsComponent,
    ViewPreferencesParentComponent,
    ReaderPreferences,
    MetadataSettingsComponent,
    DeviceSettingsComponent,
    FileNamingPatternComponent,
    OpdsSettings,
    LibraryMetadataSettingsComponent,
    TaskManagementComponent,
    AuditLogsComponent,
    EmailV2Component,
  ],
  templateUrl: './settings.component.html',
})
export class SettingsComponent {
  protected userService = inject(UserService);
  private readonly pageTitle = inject(PageTitleService);
  private readonly transloco = inject(TranslocoService);

  SettingsTab = SettingsTab;

  private readonly tabs: readonly {id: SettingsTab; labelKey: string; icon: LucideIconData}[] = [
    {id: SettingsTab.ViewPreferences, labelKey: 'view', icon: LucideLayoutGrid.icon},
    {id: SettingsTab.ReaderSettings, labelKey: 'reader', icon: LucideBookOpen.icon},
    {id: SettingsTab.MetadataSettings, labelKey: 'metadata1', icon: LucideDatabase.icon},
    {id: SettingsTab.LibraryMetadataSettings, labelKey: 'metadata2', icon: LucideLibraryBig.icon},
    {id: SettingsTab.ApplicationSettings, labelKey: 'application', icon: LucideSettings.icon},
    {id: SettingsTab.UserManagement, labelKey: 'users', icon: LucideUsers.icon},
    {id: SettingsTab.EmailSettingsV2, labelKey: 'email', icon: LucideMail.icon},
    {id: SettingsTab.NamingPattern, labelKey: 'patterns', icon: LucideFolderTree.icon},
    {id: SettingsTab.AuthenticationSettings, labelKey: 'authentication', icon: LucideShieldCheck.icon},
    {id: SettingsTab.Tasks, labelKey: 'tasks', icon: LucideListChecks.icon},
    {id: SettingsTab.AuditLogs, labelKey: 'auditLogs', icon: LucideScrollText.icon},
    {id: SettingsTab.OpdsV2, labelKey: 'opds', icon: LucideRss.icon},
    {id: SettingsTab.DeviceSettings, labelKey: 'devices', icon: LucidePlug.icon},
  ];

  protected readonly visibleTabs = computed(() => this.tabs.filter(tab => this.canOpenTab(tab.id)));

  protected readonly tab = injectQueryTab(() => this.visibleTabs().map(tab => tab.id), SettingsTab.ViewPreferences);

  private readonly title = translateSignal('nav.settings');
  private readonly activeLang = toSignal(this.transloco.langChanges$, {initialValue: this.transloco.getActiveLang()});
  protected readonly pageHeader = computed<PageHeader>(() => {
    this.activeLang();
    return {
      title: this.title(),
      tabs: this.visibleTabs().map(tab => ({id: tab.id, label: this.transloco.translate('settings.tabs.' + tab.labelKey), icon: tab.icon})),
      selectedTabId: this.tab.active(),
    };
  });

  constructor() {
    effect(() => this.pageTitle.setPageTitle(this.title()));
  }

  protected canOpenTab(tab: SettingsTab): boolean {
    const permissions = this.userService.currentUser()?.permissions;

    switch (tab) {
      case SettingsTab.ViewPreferences:
      case SettingsTab.ReaderSettings:
        return true;
      case SettingsTab.MetadataSettings:
      case SettingsTab.LibraryMetadataSettings:
      case SettingsTab.NamingPattern:
        return !!(permissions?.admin || permissions?.canManageMetadataConfig);
      case SettingsTab.ApplicationSettings:
        return !!(permissions?.admin || permissions?.canManageGlobalPreferences);
      case SettingsTab.UserManagement:
      case SettingsTab.AuthenticationSettings:
      case SettingsTab.AuditLogs:
        return !!permissions?.admin;
      case SettingsTab.EmailSettingsV2:
        return !!(permissions?.admin || permissions?.canEmailBook);
      case SettingsTab.Tasks:
        return !!(permissions?.admin || permissions?.canAccessTaskManager);
      case SettingsTab.OpdsV2:
        return !!(permissions?.admin || permissions?.canAccessOpds);
      case SettingsTab.DeviceSettings:
        return !!(permissions?.admin || permissions?.canSyncKoReader || permissions?.canSyncKobo);
      default:
        return false;
    }
  }

}
