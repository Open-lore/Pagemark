import {Component, input, output} from '@angular/core';
import {Button} from '@openng/optimus-ui/button';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {TranslocoPipe} from '@jsverse/transloco';

@Component({
  selector: 'app-optimus-book-stepper',
  imports: [Button, Tooltip, TranslocoPipe],
  host: {class: 'flex items-center gap-1.5'},
  template: `
    <p-button
      icon="pi pi-chevron-left"
      outlined
      severity="secondary"
      [disabled]="disabled() || position().current <= 1"
      [ariaLabel]="'metadata.viewer.goToPreviousBook' | transloco"
      [pTooltip]="'metadata.viewer.goToPreviousBook' | transloco"
      tooltipPosition="bottom"
      (onClick)="previousBookClicked.emit()" />
    <span class="text-app-sm tabular-nums text-text-secondary">{{ 'metadata.viewer.navigationPosition' | transloco: position() }}</span>
    <p-button
      icon="pi pi-chevron-right"
      outlined
      severity="secondary"
      [disabled]="disabled() || position().current >= position().total"
      [ariaLabel]="'metadata.viewer.goToNextBook' | transloco"
      [pTooltip]="'metadata.viewer.goToNextBook' | transloco"
      tooltipPosition="bottom"
      (onClick)="nextBookClicked.emit()" />
  `,
})
export class OptimusBookStepperComponent {
  readonly position = input.required<{current: number; total: number}>();
  readonly disabled = input(false);
  readonly previousBookClicked = output<void>();
  readonly nextBookClicked = output<void>();
}
