import {Component, computed, effect, inject, Input, output, signal} from '@angular/core';
import {FormGroup, FormsModule, ReactiveFormsModule} from '@angular/forms';
import {Button} from '@openng/optimus-ui/button';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {InputText} from '@openng/optimus-ui/inputtext';
import {BookMetadata} from '../../../book/model/book.model';
import {UrlHelperService} from '../../../../shared/service/url-helper.service';
import {Textarea} from '@openng/optimus-ui/textarea';
import {AutoComplete} from '@openng/optimus-ui/autocomplete';
import {Image} from '@openng/optimus-ui/image';
import {LazyLoadImageModule} from 'ng-lazyload-image';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {CdkDragDrop, CdkDropList, CdkDrag, moveItemInArray} from '@angular/cdk/drag-drop';
import {AutoCompleteSelectEvent} from '@openng/optimus-ui/autocomplete';
import {DatePicker} from '@openng/optimus-ui/datepicker';
import {ALL_METADATA_FIELDS, GENERIC_METADATA_FIELDS, getArrayFields, getBottomFields, getTextareaFields, MetadataFieldConfig} from '../../../../shared/metadata';
import {MetadataUtilsService} from '../../../../shared/metadata';
import {MetadataProviderSpecificFields} from '../../../../shared/model/app-settings.model';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {TranslocoDirective, TranslocoService} from '@jsverse/transloco';

@Component({
  selector: 'app-bookdrop-file-metadata-picker-component',
  imports: [
    ReactiveFormsModule,
    Button,
    Tooltip,
    InputText,
    FormsModule,
    Textarea,
    AutoComplete,
    Image,
    LazyLoadImageModule,
    DatePicker,
    TranslocoDirective,
    CdkDropList,
    CdkDrag,
  ],
  templateUrl: './bookdrop-file-metadata-picker.component.html',
  styleUrl: './bookdrop-file-metadata-picker.component.scss'
})
export class BookdropFileMetadataPickerComponent {

  private readonly confirmationService = inject(ConfirmationService);
  private readonly metadataUtils = inject(MetadataUtilsService);
  protected readonly urlHelper = inject(UrlHelperService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly t = inject(TranslocoService);

  @Input() fetchedMetadata!: BookMetadata;
  @Input() originalMetadata?: BookMetadata;
  @Input() metadataForm!: FormGroup;
  @Input() copiedFields: Record<string, boolean> = {};
  @Input() savedFields: Record<string, boolean> = {};
  @Input() bookdropFileId!: number;

  readonly metadataCopied = output<boolean>();

  authorInputValue = '';

  private readonly enabledProviderFields = signal<MetadataProviderSpecificFields | null>(null);

  metadataFieldsTop: MetadataFieldConfig[] = GENERIC_METADATA_FIELDS.filter(f =>
    ['title', 'subtitle', 'publisher'].includes(f.controlName)
  );

  metadataPublishDate: MetadataFieldConfig[] = GENERIC_METADATA_FIELDS.filter(f =>
    f.controlName === 'publishedDate'
  );

  metadataChips: MetadataFieldConfig[] = getArrayFields();

  metadataDescription: MetadataFieldConfig[] = getTextareaFields();

  readonly metadataFieldsBottom = computed(() => getBottomFields(ALL_METADATA_FIELDS, this.enabledProviderFields()));

  constructor() {
    effect(() => {
      const settings = this.appSettingsService.appSettings();
      if (settings?.metadataProviderSpecificFields) {
        this.enabledProviderFields.set(settings.metadataProviderSpecificFields);
      }
    });
  }

  fieldLabel(field: MetadataFieldConfig): string {
    return field.labelKey ? this.t.translate(field.labelKey) : field.label ?? field.controlName;
  }

  copyMissing(): void {
    this.metadataUtils.copyMissingFields(
      this.fetchedMetadata,
      this.metadataForm,
      this.copiedFields,
      (field) => this.copyFetchedToCurrent(field)
    );
  }

  copyAll(includeCover: boolean = true): void {
    const excludeFields = includeCover ? ['bookId'] : ['thumbnailUrl', 'bookId'];
    this.metadataUtils.copyAllFields(
      this.fetchedMetadata,
      this.metadataForm,
      (field) => this.copyFetchedToCurrent(field),
      excludeFields
    );
  }

  copyFetchedToCurrent(field: string): void {
    if (this.metadataUtils.copyFieldToForm(field, this.fetchedMetadata, this.metadataForm, this.copiedFields)) {
      this.metadataCopied.emit(true);
    }
  }

  isValueChanged(field: string): boolean {
    return this.metadataUtils.isValueChanged(field, this.metadataForm, this.originalMetadata);
  }

  isFetchedDifferent(field: string): boolean {
    return this.metadataUtils.isFetchedDifferent(field, this.metadataForm, this.fetchedMetadata);
  }

  isValueCopied(field: string): boolean {
    return this.copiedFields[field];
  }

  isValueSaved(field: string): boolean {
    return this.savedFields[field];
  }

  resetField(field: string): void {
    this.metadataUtils.resetField(field, this.metadataForm, this.originalMetadata, this.copiedFields);
    if (field === 'thumbnailUrl') {
      this.metadataForm.get('thumbnailUrl')?.setValue(this.urlHelper.getBookdropCoverUrl(this.bookdropFileId));
    }
  }

  dropAuthor(event: CdkDragDrop<string[]>) {
    const authors = [...(this.metadataForm.get('authors')?.value ?? [])];
    moveItemInArray(authors, event.previousIndex, event.currentIndex);
    this.metadataForm.get('authors')?.setValue(authors);
    this.metadataForm.get('authors')?.markAsDirty();
  }

  removeAuthor(index: number) {
    const authors = [...(this.metadataForm.get('authors')?.value ?? [])];
    authors.splice(index, 1);
    this.metadataForm.get('authors')?.setValue(authors);
    this.metadataForm.get('authors')?.markAsDirty();
  }

  onAuthorInputKeyUp(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      const value = this.authorInputValue?.trim();
      if (value) {
        const authors = this.metadataForm.get('authors')?.value || [];
        if (!authors.includes(value)) {
          this.metadataForm.get('authors')?.setValue([...authors, value]);
          this.metadataForm.get('authors')?.markAsDirty();
        }
        this.authorInputValue = '';
      }
    }
  }

  onAuthorInputSelect(event: AutoCompleteSelectEvent) {
    const authors = (this.metadataForm.get('authors')?.value as string[]) || [];
    const value = event.value as string;
    if (!authors.includes(value)) {
      this.metadataForm.get('authors')?.setValue([...authors, value]);
      this.metadataForm.get('authors')?.markAsDirty();
    }
    setTimeout(() => this.authorInputValue = '');
  }

  onAutoCompleteBlur(fieldName: string, event: Event): void {
    const target = event.target as HTMLInputElement;
    const inputValue = target?.value?.trim();
    if (inputValue) {
      const currentValue = this.metadataForm.get(fieldName)?.value || [];
      const values = Array.isArray(currentValue) ? currentValue :
        typeof currentValue === 'string' && currentValue ? currentValue.split(',').map((v: string) => v.trim()) : [];
      if (!values.includes(inputValue)) {
        values.push(inputValue);
        this.metadataForm.get(fieldName)?.setValue(values);
      }
      if (target) {
        target.value = '';
      }
    }
  }

  confirmReset(): void {
    this.confirmationService.confirm({
      message: this.t.translate('bookdrop.metadataPicker.confirmResetMessage'),
      header: this.t.translate('bookdrop.metadataPicker.confirmResetHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => this.resetAll()
    });
  }

  resetAll(): void {
    if (this.originalMetadata) {
      const patchData: Record<string, unknown> = {};

      for (const field of ALL_METADATA_FIELDS) {
        const key = field.controlName as keyof BookMetadata;
        const value = this.originalMetadata[key];

        if (field.type === 'array') {
          patchData[field.controlName] = [...(value as string[] ?? [])].sort();
        } else {
          patchData[field.controlName] = value ?? null;
        }
      }

      patchData['thumbnailUrl'] = this.urlHelper.getBookdropCoverUrl(this.bookdropFileId);

      this.metadataForm.patchValue(patchData);
    }
    this.copiedFields = {};
    this.metadataCopied.emit(false);
  }
}
