import {Component, DestroyRef, effect, inject} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormBuilder, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MessageService} from '@openng/optimus-ui/api';
import {MetadataMatchWeightsService} from '../../../../shared/service/metadata-match-weights.service';
import {Button} from '@openng/optimus-ui/button';
import {AppSettingKey, MetadataMatchWeights} from '../../../../shared/model/app-settings.model';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {InputNumber} from '@openng/optimus-ui/inputnumber';
import {METADATA_PROVIDER_SCORE_FIELDS} from '../../../../shared/metadata';
import {TranslocoDirective, TranslocoService} from '@jsverse/transloco';

const GENERIC_WEIGHT_KEYS = [
  'title', 'subtitle', 'authors', 'description', 'publisher', 'publishedDate',
  'categories', 'coverImage', 'seriesName', 'seriesNumber', 'seriesTotal',
  'language', 'isbn13', 'isbn10', 'pageCount',
];

@Component({
  selector: 'app-metadata-match-weights-component',
  imports: [
    ReactiveFormsModule,
    Button,
    InputNumber,
    TranslocoDirective
  ],
  templateUrl: './metadata-match-weights-component.html',
  styleUrl: './metadata-match-weights-component.scss'
})
export class MetadataMatchWeightsComponent {

  private readonly fb = inject(FormBuilder);
  private readonly weightsService = inject(MetadataMatchWeightsService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly messageService = inject(MessageService);
  private readonly t = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  readonly orderedKeys = [
    ...GENERIC_WEIGHT_KEYS,
    ...METADATA_PROVIDER_SCORE_FIELDS.map(field => field.name),
  ];

  form: FormGroup = this.buildForm();
  isSaving = false;
  isRecalculating = false;

  constructor() {
    effect(() => {
      const settings = this.appSettingsService.appSettings();
      if (settings?.metadataMatchWeights) {
        this.patchPristineControls(settings.metadataMatchWeights);
      }
    });
  }

  private buildForm(): FormGroup {
    return this.fb.group(Object.fromEntries(
      this.orderedKeys.map(key => [key, [0, [Validators.required, Validators.min(0)]]]),
    ));
  }

  getFieldLabel(key: string): string {
    const providerField = METADATA_PROVIDER_SCORE_FIELDS.find(field => field.name === key);
    return this.t.translate(providerField?.labelKey ?? 'settingsMeta.matchWeights.fields.' + key);
  }

  save(): void {
    if (this.form.invalid) return;

    this.isSaving = true;

    const payload = [
      {
        key: AppSettingKey.METADATA_MATCH_WEIGHTS,
        newValue: this.form.value
      }
    ];

    this.appSettingsService.saveSettings(payload).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.form.markAsPristine();
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('common.success'),
          detail: this.t.translate('settingsMeta.matchWeights.saveSuccess')
        });
        this.isSaving = false;
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('common.error'),
          detail: this.t.translate('settingsMeta.matchWeights.saveError')
        });
        this.isSaving = false;
      }
    });
  }

  recalculate(): void {
    this.isRecalculating = true;
    this.weightsService.recalculateAll().pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('common.success'),
          detail: this.t.translate('settingsMeta.matchWeights.recalcSuccess')
        });
        this.isRecalculating = false;
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('common.error'),
          detail: this.t.translate('settingsMeta.matchWeights.recalcError')
        });
        this.isRecalculating = false;
      }
    });
  }

  private patchPristineControls(weights: MetadataMatchWeights): void {
    Object.entries(weights).forEach(([key, value]) => {
      const control = this.form.get(key);
      if (control?.pristine) {
        control.patchValue(value, {emitEvent: false});
      }
    });
  }
}
