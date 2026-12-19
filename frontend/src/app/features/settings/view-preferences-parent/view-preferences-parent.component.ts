import {Component, inject} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {TableModule} from '@openng/optimus-ui/table';

import {ViewPreferencesComponent} from './view-preferences/view-preferences.component';
import {MetaCenterViewModeComponent} from './meta-center-view-mode/meta-center-view-mode-component';
import {DisplayPreferencesComponent} from './display-preferences/display-preferences.component';
import {DashboardPreferencesComponent} from './dashboard-preferences/dashboard-preferences.component';
import {TranslocoDirective, TranslocoService} from '@jsverse/transloco';
import {Slider} from '@openng/optimus-ui/slider';
import {MessageService} from '@openng/optimus-ui/api';
import {LayoutService, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH} from '../../../shared/layout/layout.service';

@Component({
  selector: 'app-view-preferences-parent',
  standalone: true,
  imports: [
    FormsModule,
    TableModule,
    ViewPreferencesComponent,
    MetaCenterViewModeComponent,
    DisplayPreferencesComponent,
    DashboardPreferencesComponent,
    TranslocoDirective,
    Slider,
  ],
  templateUrl: './view-preferences-parent.component.html',
  styleUrl: './view-preferences-parent.component.scss'
})
export class ViewPreferencesParentComponent {
  private readonly layoutService = inject(LayoutService);
  private readonly messageService = inject(MessageService);
  private readonly t = inject(TranslocoService);

  readonly SIDEBAR_MIN_WIDTH = SIDEBAR_MIN_WIDTH;
  readonly SIDEBAR_MAX_WIDTH = SIDEBAR_MAX_WIDTH;

  get sidebarWidth(): number {
    return this.layoutService.sidebarWidth();
  }
  set sidebarWidth(value: number) {
    this.layoutService.setSidebarWidth(value, false);
  }

  saveSidebarWidth(): void {
    this.layoutService.setSidebarWidth(this.layoutService.sidebarWidth(), true);
    this.messageService.add({
      severity: 'success',
      summary: this.t.translate('settingsView.layout.saved'),
      detail: this.t.translate('settingsView.layout.savedDetail')
    });
  }
}
