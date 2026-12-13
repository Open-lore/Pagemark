import {ChangeDetectionStrategy, Component} from '@angular/core';

import {controlHeightBySize} from '../../ui/control.styles';

@Component({
  selector: 'app-header-toolbar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {class: 'flex min-w-0 grow items-start gap-2'},
  template: `
    <div class="peer flex min-w-0 flex-wrap items-center gap-2 empty:hidden">
      <ng-content />
    </div>
    <span class="@container-size flex min-w-0 grow self-stretch peer-empty:*:hidden has-[+:empty]:hidden">
      <span [class]="dividerClass">
        <span class="h-6 w-px shrink-0 bg-border" aria-hidden="true"></span>
      </span>
    </span>
    <div class="flex shrink-0 items-center empty:hidden">
      <ng-content select="[appHeaderToolbarMore]" />
    </div>
  `,
})
export class HeaderToolbarComponent {
  protected readonly dividerClass =
    `flex items-center @min-[4px]:hidden [@container(height>=4rem)]:hidden ${controlHeightBySize.md}`;
}
