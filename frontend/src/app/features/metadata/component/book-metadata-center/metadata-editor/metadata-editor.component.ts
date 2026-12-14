import {HttpErrorResponse} from '@angular/common/http';
import {Component, computed, DestroyRef, inject, Input, OnInit, output} from "@angular/core";
import {InputText} from "@openng/optimus-ui/inputtext";
import {Button} from "@openng/optimus-ui/button";
import {Divider} from "@openng/optimus-ui/divider";
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule,} from "@angular/forms";
import {Observable, sample} from "rxjs";
import {MessageService} from "@openng/optimus-ui/api";
import {Book, BookMetadata, ComicMetadata, MetadataClearFlags, MetadataUpdateWrapper,} from "../../../../book/model/book.model";
import {UrlHelperService} from "../../../../../shared/service/url-helper.service";
import {CoverComponent} from "../../../../../shared/components/cover/cover.component";
import {ALL_COMIC_METADATA_FIELDS, AUDIOBOOK_METADATA_FIELDS, COMIC_FORM_TO_MODEL_LOCK, COMIC_TEXT_METADATA_FIELDS, COMIC_ARRAY_METADATA_FIELDS, COMIC_TEXTAREA_METADATA_FIELDS, isFieldEmbeddable, hasMetadataWriter, METADATA_PROVIDER_FIELDS, providerFieldRecord} from '../../../../../shared/metadata';
import {FileUpload, FileUploadEvent,} from "@openng/optimus-ui/fileupload";
import {HttpResponse} from "@angular/common/http";
import {BookService} from "../../../../book/service/book.service";
import {FacetSuggestionsDirective} from '../../../../book/components/facet-suggestions.directive';
import {BookMetadataManageService} from "../../../../book/service/book-metadata-manage.service";
import {ProgressSpinner} from "@openng/optimus-ui/progressspinner";
import {Tooltip} from "@openng/optimus-ui/tooltip";
import {filter, finalize, take, tap} from "rxjs/operators";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {MetadataRefreshType} from "../../../model/request/metadata-refresh-type.enum";
import {AutoComplete, AutoCompleteSelectEvent} from "@openng/optimus-ui/autocomplete";
import {DatePicker} from "@openng/optimus-ui/datepicker";
import {Textarea} from "@openng/optimus-ui/textarea";
import {Select} from "@openng/optimus-ui/select";
import {TaskHelperService} from '../../../../settings/task-management/task-helper.service';
import {BookDialogHelperService} from "../../../../book/service/book-dialog-helper.service";
import {BookNavigationService} from '../../../../book/service/book-navigation.service';
import {BookMetadataHostService} from '../../../../../shared/service/book-metadata-host.service';
import {Router} from '@angular/router';
import {UserService} from '../../../../settings/user-management/user.service';
import {AppSettingsService} from '../../../../../shared/service/app-settings.service';
import {MetadataProviderSpecificFields} from '../../../../../shared/model/app-settings.model';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {CdkDragDrop, CdkDropList, CdkDrag, moveItemInArray} from '@angular/cdk/drag-drop';

import {QueryClient} from '@tanstack/angular-query';
import {MetadataSourceQueryService} from '../../../sources/metadata-source-query.service';
import {extractLegacyBackCover} from '../../../util/booknode-back-cover';

@Component({
  selector: "app-metadata-editor",
  standalone: true,
  templateUrl: "./metadata-editor.component.html",
  styleUrls: ["./metadata-editor.component.scss"],
  imports: [
    InputText,
    Button,
    Divider,
    FormsModule,
    ReactiveFormsModule,
    FileUpload,
    ProgressSpinner,
    Tooltip,
    AutoComplete,
    DatePicker,
    Textarea,
    Select,
    TranslocoDirective,
    TranslocoPipe,
    CdkDropList,
    CdkDrag,
    CoverComponent,
    FacetSuggestionsDirective,
  ],
})
export class MetadataEditorComponent implements OnInit {
  private readonly messageService = inject(MessageService);
  private readonly bookService = inject(BookService);
  private readonly bookMetadataManageService = inject(BookMetadataManageService);
  private readonly taskHelperService = inject(TaskHelperService);
  protected urlHelper = inject(UrlHelperService);
  private readonly bookDialogHelperService = inject(BookDialogHelperService);
  private readonly bookNavigationService = inject(BookNavigationService);
  private readonly metadataHostService = inject(BookMetadataHostService);
  private readonly router = inject(Router);
  private readonly userService = inject(UserService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly t = inject(TranslocoService);
  private readonly queryClient = inject(QueryClient);
  private readonly sources = inject(MetadataSourceQueryService);
  protected readonly providerFields = METADATA_PROVIDER_FIELDS;
  private currentBook: Book | null = null;

  @Input()
  set book(value: Book | null) {
    this.currentBook = value;

    const metadata = value?.metadata;
    if (!metadata) return;

    this.currentBookId = metadata.bookId;
    if (this.refreshingBookIds.has(value.id)) {
      this.refreshingBookIds.delete(value.id);
      this.isAutoFetching = false;
    }

    const legacy = extractLegacyBackCover(metadata.description ?? '');
    const backCoverUrl = metadata.backCoverUrl ?? legacy.url;
    this.originalMetadata = structuredClone({...metadata, backCoverUrl});
    this.populateFormFromMetadata({...metadata, backCoverUrl, description: legacy.url ? legacy.description : metadata.description});
  }

  get book(): Book | null {
    return this.currentBook;
  }

  readonly nextBookClicked = output<void>();
  readonly previousBookClicked = output<void>();
  readonly closeDialogButtonClicked = output<void>();

  @Input() disableNext = false;
  @Input() disablePrevious = false;
  @Input() showNavigationButtons = false;

  metadataForm: FormGroup;
  currentBookId!: number;
  isUploading = false;
  isLoading = false;
  isSaving = false;
  isGeneratingCover = false;
  isGeneratingAudiobookCover = false;

  refreshingBookIds = new Set<number>();
  isAutoFetching = false;
  isFetchingFromFile = false;
  autoSaveEnabled = false;

  originalMetadata!: BookMetadata;

  authorInputValue = '';
  private metadataCenterViewMode: 'route' | 'dialog' = 'route';

  contentRatingOptions: {label: string, value: string}[] = [];
  ageRatingOptions: {label: string, value: number}[] = [];
  booleanOptions: {label: string, value: boolean | null}[] = [];

  comicSectionExpanded = true;
  audiobookSectionExpanded = true;
  providerSectionExpanded = true;

  comicTextFields = COMIC_TEXT_METADATA_FIELDS;
  comicArrayFields = COMIC_ARRAY_METADATA_FIELDS;
  comicTextareaFields = COMIC_TEXTAREA_METADATA_FIELDS;
  audiobookMetadataFields = AUDIOBOOK_METADATA_FIELDS;

  private readonly providerSpecificFields = computed<MetadataProviderSpecificFields>(
    () => this.appSettingsService.appSettings()?.metadataProviderSpecificFields
      ?? providerFieldRecord(METADATA_PROVIDER_FIELDS, () => true),
  );

  private readonly providerFieldNames = new Set(METADATA_PROVIDER_FIELDS.map(field => field.name));

  readonly navigationState = this.bookNavigationService.navigationState;
  readonly canNavigatePrevious = this.bookNavigationService.canNavigatePrevious;
  readonly canNavigateNext = this.bookNavigationService.canNavigateNext;
  readonly navigationPosition = computed(() => {
    const position = this.bookNavigationService.currentPosition();
    return position
      ? this.t.translate('metadata.editor.navigationPosition', {current: position.current, total: position.total})
      : '';
  });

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

  constructor() {
    this.metadataForm = new FormGroup({
      title: new FormControl(""),
      subtitle: new FormControl(""),
      authors: new FormControl(""),
      categories: new FormControl(""),
      moods: new FormControl(""),
      tags: new FormControl(""),
      publisher: new FormControl(""),
      publishedDate: new FormControl(""),
      isbn10: new FormControl(""),
      isbn13: new FormControl(""),
      description: new FormControl(""),
      backCoverUrl: new FormControl(""),
      pageCount: new FormControl(""),
      language: new FormControl(""),
      seriesName: new FormControl(""),
      seriesNumber: new FormControl(""),
      seriesTotal: new FormControl(""),
      babelioUrl: new FormControl(""),
      thumbnailUrl: new FormControl(""),
      audiobookCover: new FormControl(""),

      titleLocked: new FormControl(false),
      subtitleLocked: new FormControl(false),
      authorsLocked: new FormControl(false),
      categoriesLocked: new FormControl(false),
      moodsLocked: new FormControl(false),
      tagsLocked: new FormControl(false),
      publisherLocked: new FormControl(false),
      publishedDateLocked: new FormControl(false),
      isbn10Locked: new FormControl(false),
      isbn13Locked: new FormControl(false),
      descriptionLocked: new FormControl(false),
      pageCountLocked: new FormControl(false),
      languageLocked: new FormControl(false),
      seriesNameLocked: new FormControl(false),
      seriesNumberLocked: new FormControl(false),
      seriesTotalLocked: new FormControl(false),
      babelioUrlLocked: new FormControl(false),
      coverLocked: new FormControl(false),
      audiobookCoverLocked: new FormControl(false),
      reviewsLocked: new FormControl(false),
      ageRating: new FormControl(""),
      contentRating: new FormControl(""),
      ageRatingLocked: new FormControl(false),
      contentRatingLocked: new FormControl(false),
    });

    this.booleanOptions = [
      {label: this.t.translate('metadata.editor.booleanUnknown'), value: null},
      {label: this.t.translate('metadata.editor.booleanYes'), value: true},
      {label: this.t.translate('metadata.editor.booleanNo'), value: false},
    ];

    this.contentRatingOptions = [
      {label: this.t.translate('metadata.editor.contentRatingEveryone'), value: 'EVERYONE'},
      {label: this.t.translate('metadata.editor.contentRatingTeen'), value: 'TEEN'},
      {label: this.t.translate('metadata.editor.contentRatingMature'), value: 'MATURE'},
      {label: this.t.translate('metadata.editor.contentRatingAdult'), value: 'ADULT'},
      {label: this.t.translate('metadata.editor.contentRatingExplicit'), value: 'EXPLICIT'}
    ];

    this.ageRatingOptions = [
      {label: this.t.translate('metadata.editor.ageRatingAllAges'), value: 0},
      {label: '6+', value: 6},
      {label: '10+', value: 10},
      {label: '13+', value: 13},
      {label: '16+', value: 16},
      {label: '18+', value: 18},
      {label: '21+', value: 21}
    ];

    for (const field of METADATA_PROVIDER_FIELDS) {
      this.metadataForm.addControl(field.name, new FormControl(''));
      this.metadataForm.addControl(field.lockName, new FormControl(false));
    }

    // Add audiobook metadata form controls
    for (const field of AUDIOBOOK_METADATA_FIELDS) {
      const defaultValue = field.type === 'boolean' ? null : '';
      this.metadataForm.addControl(field.controlName, new FormControl(defaultValue));
      this.metadataForm.addControl(field.lockedKey, new FormControl(false));
    }

    // Add comic metadata form controls
    for (const field of ALL_COMIC_METADATA_FIELDS) {
      const defaultValue = field.type === 'array' ? [] : (field.type === 'number' || field.type === 'boolean') ? null : '';
      this.metadataForm.addControl(field.controlName, new FormControl(defaultValue));
      this.metadataForm.addControl(field.lockedKey, new FormControl(false));
    }
  }

  ngOnInit(): void {
    const user = this.userService.currentUser();
    if (user) {
      this.metadataCenterViewMode = user.userSettings.metadataCenterViewMode ?? 'route';
      this.autoSaveEnabled = user.userSettings.autoSaveMetadata ?? false;
    }
  }

  private populateFormFromMetadata(metadata: BookMetadata): void {
    this.metadataForm.patchValue({
      title: metadata.title ?? null,
      subtitle: metadata.subtitle ?? null,
      authors: [...(metadata.authors ?? [])],
      categories: [...(metadata.categories ?? [])].sort(),
      moods: [...(metadata.moods ?? [])].sort(),
      tags: [...(metadata.tags ?? [])].sort(),
      publisher: metadata.publisher ?? null,
      publishedDate: metadata.publishedDate ?? null,
      isbn10: metadata.isbn10 ?? null,
      isbn13: metadata.isbn13 ?? null,
      description: metadata.description ?? null,
      backCoverUrl: metadata.backCoverUrl ?? null,
      pageCount: metadata.pageCount ?? null,
      language: metadata.language ?? null,
      rating: metadata.rating ?? null,
      reviewCount: metadata.reviewCount ?? null,
      seriesName: metadata.seriesName ?? null,
      seriesNumber: metadata.seriesNumber ?? null,
      seriesTotal: metadata.seriesTotal ?? null,
      babelioUrl: metadata.babelioUrl ?? '',
      titleLocked: metadata.titleLocked ?? false,
      subtitleLocked: metadata.subtitleLocked ?? false,
      authorsLocked: metadata.authorsLocked ?? false,
      categoriesLocked: metadata.categoriesLocked ?? false,
      moodsLocked: metadata.moodsLocked ?? false,
      tagsLocked: metadata.tagsLocked ?? false,
      publisherLocked: metadata.publisherLocked ?? false,
      publishedDateLocked: metadata.publishedDateLocked ?? false,
      isbn10Locked: metadata.isbn10Locked ?? false,
      isbn13Locked: metadata.isbn13Locked ?? false,
      descriptionLocked: metadata.descriptionLocked ?? false,
      pageCountLocked: metadata.pageCountLocked ?? false,
      languageLocked: metadata.languageLocked ?? false,
      seriesNameLocked: metadata.seriesNameLocked ?? false,
      seriesNumberLocked: metadata.seriesNumberLocked ?? false,
      seriesTotalLocked: metadata.seriesTotalLocked ?? false,
      babelioUrlLocked: metadata.babelioUrlLocked ?? false,
      coverLocked: metadata.coverLocked ?? false,
      audiobookCoverLocked: metadata.audiobookCoverLocked ?? false,
      reviewsLocked: metadata.reviewsLocked ?? false,
      ageRating: metadata.ageRating ?? null,
      contentRating: metadata.contentRating ?? null,
      ageRatingLocked: metadata.ageRatingLocked ?? false,
      contentRatingLocked: metadata.contentRatingLocked ?? false,
    });

    const providerPatch: Record<string, string | number | boolean | null> = {};
    for (const field of METADATA_PROVIDER_FIELDS) {
      providerPatch[field.name] = metadata[field.name] ?? null;
      providerPatch[field.lockName] = metadata[field.lockName] ?? false;
    }
    this.metadataForm.patchValue(providerPatch);

    // Patch audiobook metadata
    const audiobookPatch: Record<string, unknown> = {};
    for (const field of AUDIOBOOK_METADATA_FIELDS) {
      const key = field.controlName as keyof BookMetadata;
      const lockedKey = field.lockedKey as keyof BookMetadata;
      audiobookPatch[field.controlName] = metadata[key] ?? (field.type === 'boolean' ? null : '');
      audiobookPatch[field.lockedKey] = metadata[lockedKey] ?? false;
    }
    this.metadataForm.patchValue(audiobookPatch);

    // Patch comic metadata
    const comicMeta = metadata.comicMetadata;
    const comicPatch: Record<string, unknown> = {};
    for (const field of ALL_COMIC_METADATA_FIELDS) {
      const value = comicMeta?.[field.fetchedKey as keyof ComicMetadata];
      if (field.type === 'array') {
        comicPatch[field.controlName] = [...(value as string[] ?? [])].sort();
      } else if (field.type === 'boolean' || field.type === 'number') {
        comicPatch[field.controlName] = value ?? null;
      } else {
        comicPatch[field.controlName] = value ?? '';
      }
      const modelLockKey = COMIC_FORM_TO_MODEL_LOCK[field.lockedKey];
      comicPatch[field.lockedKey] = comicMeta?.[modelLockKey as keyof ComicMetadata] ?? false;
    }
    this.metadataForm.patchValue(comicPatch);
  }

  onAutoCompleteSelect(fieldName: string, event: AutoCompleteSelectEvent) {
    const values = (this.metadataForm.get(fieldName)?.value as string[]) || [];
    if (!values.includes(event.value as string)) {
      this.metadataForm.get(fieldName)?.setValue([...values, event.value as string]);
    }
    (event.originalEvent.target as HTMLInputElement).value = "";
  }

  onAutoCompleteKeyUp(fieldName: string, event: KeyboardEvent) {
    if (event.key === "Enter") {
      const input = event.target as HTMLInputElement;
      const value = input.value?.trim();
      if (value) {
        const values = this.metadataForm.get(fieldName)?.value || [];
        if (!values.includes(value)) {
          this.metadataForm.get(fieldName)?.setValue([...values, value]);
        }
        input.value = "";
      }
    }
  }

  onSave(): void {
    this.saveMetadata().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  saveMetadata(): Observable<unknown> {
    this.isSaving = true;
    return this.bookMetadataManageService
      .updateBookMetadata(
        this.currentBookId,
        this.buildMetadataWrapper(undefined),
        false
      )
      .pipe(
        tap({
          next: () => {
            this.isSaving = false;
            this.messageService.add({
              severity: "info",
              summary: this.t.translate('metadata.editor.toast.successSummary'),
              detail: this.t.translate('metadata.editor.toast.metadataUpdated'),
            });
            this.metadataForm.markAsPristine();
          },
          error: (err: unknown) => {
            this.isSaving = false;
            const errorMessage =
              err && typeof err === 'object' && 'error' in err && err.error &&
              typeof err.error === 'object' && 'message' in err.error &&
              typeof err.error.message === 'string'
                ? err.error.message
                : this.t.translate('metadata.editor.toast.metadataUpdateFailed');
            this.messageService.add({
              severity: "error",
              summary: this.t.translate('metadata.editor.toast.errorSummary'),
              detail: errorMessage,
            });
          },
        })
      );
  }

  toggleLock(field: string): void {
    if (field === "thumbnailUrl") {
      field = "cover";
    }
    const isLocked = this.metadataForm.get(field + "Locked")?.value;
    const updatedLockedState = !isLocked;
    this.metadataForm.get(field + "Locked")?.setValue(updatedLockedState);

    this.updateMetadata(undefined);
  }

  lockAll(): void {
    Object.keys(this.metadataForm.controls).forEach((key) => {
      if (key.endsWith("Locked")) {
        this.metadataForm.get(key)?.setValue(true);
      }
    });
    this.updateMetadata(true);
  }

  unlockAll(): void {
    Object.keys(this.metadataForm.controls).forEach((key) => {
      if (key.endsWith("Locked")) {
        this.metadataForm.get(key)?.setValue(false);
      }
    });
    this.updateMetadata(false);
  }

  private buildMetadataWrapper(shouldLockAllFields?: boolean): MetadataUpdateWrapper {
    const form = this.metadataForm;

    const metadata: BookMetadata = {
      bookId: this.currentBookId,
      title: form.get("title")?.value,
      subtitle: form.get("subtitle")?.value,
      authors: form.get("authors")?.value ?? [],
      categories: form.get("categories")?.value ?? [],
      moods: form.get("moods")?.value ?? [],
      tags: form.get("tags")?.value ?? [],
      publisher: form.get("publisher")?.value,
      publishedDate: form.get("publishedDate")?.value,
      isbn10: form.get("isbn10")?.value,
      isbn13: form.get("isbn13")?.value,
      description: form.get("description")?.value,
      backCoverUrl: form.get("backCoverUrl")?.value?.trim() || undefined,
      pageCount: form.get("pageCount")?.value,
      rating: form.get("rating")?.value,
      reviewCount: form.get("reviewCount")?.value,
      language: form.get("language")?.value,
      seriesName: form.get("seriesName")?.value,
      seriesNumber: form.get("seriesNumber")?.value,
      seriesTotal: form.get("seriesTotal")?.value,
      babelioUrl: form.get("babelioUrl")?.value,
      thumbnailUrl: form.get("thumbnailUrl")?.value,
      audiobookCover: form.get("audiobookCover")?.value,

      // Audiobook metadata
      narrator: form.get("narrator")?.value,
      abridged: form.get("abridged")?.value,
      narratorLocked: form.get("narratorLocked")?.value,
      abridgedLocked: form.get("abridgedLocked")?.value,

      // Locks
      titleLocked: form.get("titleLocked")?.value,
      subtitleLocked: form.get("subtitleLocked")?.value,
      authorsLocked: form.get("authorsLocked")?.value,
      categoriesLocked: form.get("categoriesLocked")?.value,
      moodsLocked: form.get("moodsLocked")?.value,
      tagsLocked: form.get("tagsLocked")?.value,
      publisherLocked: form.get("publisherLocked")?.value,
      publishedDateLocked: form.get("publishedDateLocked")?.value,
      isbn10Locked: form.get("isbn10Locked")?.value,
      isbn13Locked: form.get("isbn13Locked")?.value,
      descriptionLocked: form.get("descriptionLocked")?.value,
      pageCountLocked: form.get("pageCountLocked")?.value,
      languageLocked: form.get("languageLocked")?.value,
      seriesNameLocked: form.get("seriesNameLocked")?.value,
      seriesNumberLocked: form.get("seriesNumberLocked")?.value,
      seriesTotalLocked: form.get("seriesTotalLocked")?.value,
      babelioUrlLocked: form.get("babelioUrlLocked")?.value,
      coverLocked: form.get("coverLocked")?.value,
      audiobookCoverLocked: form.get("audiobookCoverLocked")?.value,
      reviewsLocked: form.get("reviewsLocked")?.value,
      ageRating: form.get("ageRating")?.value,
      contentRating: form.get("contentRating")?.value,
      ageRatingLocked: form.get("ageRatingLocked")?.value,
      contentRatingLocked: form.get("contentRatingLocked")?.value,

      ...(shouldLockAllFields !== undefined && {
        allFieldsLocked: shouldLockAllFields,
      }),
    };

    for (const field of METADATA_PROVIDER_FIELDS) {
      metadata[field.name] = form.get(field.name)?.value;
      metadata[field.lockName] = form.get(field.lockName)?.value;
    }

    // Build comic metadata from form controls
    const comicMetadata: Record<string, unknown> = {};
    for (const field of ALL_COMIC_METADATA_FIELDS) {
      const value = form.get(field.controlName)?.value;
      if (field.type === 'array') {
        comicMetadata[field.fetchedKey] = Array.isArray(value) ? value : [];
      } else if (field.type === 'number') {
        comicMetadata[field.fetchedKey] = value !== '' && value !== null ? Number(value) : null;
      } else if (field.type === 'boolean') {
        comicMetadata[field.fetchedKey] = value ?? null;
      } else {
        comicMetadata[field.fetchedKey] = value ?? '';
      }
    }
    // Consolidate comic lock states to model lock keys
    const lockGroups: Record<string, boolean> = {};
    for (const [formKey, modelKey] of Object.entries(COMIC_FORM_TO_MODEL_LOCK)) {
      const value = form.get(formKey)?.value ?? false;
      if (value) {
        lockGroups[modelKey] = true;
      } else if (!(modelKey in lockGroups)) {
        lockGroups[modelKey] = false;
      }
    }
    for (const [modelKey, value] of Object.entries(lockGroups)) {
      comicMetadata[modelKey] = value;
    }
    metadata.comicMetadata = comicMetadata;

    const original = this.originalMetadata;

    const wasCleared = (key: keyof BookMetadata): boolean => {
      const current = (metadata[key]) ?? null;
      const prev = (original[key]) ?? null;

      const isEmpty = (val: unknown): boolean =>
        val === null || val === "" || (Array.isArray(val) && val.length === 0);

      return isEmpty(current) && !isEmpty(prev);
    };

    const clearFlags: MetadataClearFlags = {
      title: wasCleared("title"),
      subtitle: wasCleared("subtitle"),
      authors: wasCleared("authors"),
      categories: wasCleared("categories"),
      moods: wasCleared("moods"),
      tags: wasCleared("tags"),
      publisher: wasCleared("publisher"),
      publishedDate: wasCleared("publishedDate"),
      isbn10: wasCleared("isbn10"),
      isbn13: wasCleared("isbn13"),
      description: wasCleared("description"),
      backCoverUrl: wasCleared("backCoverUrl"),
      pageCount: wasCleared("pageCount"),
      language: wasCleared("language"),
      seriesName: wasCleared("seriesName"),
      seriesNumber: wasCleared("seriesNumber"),
      seriesTotal: wasCleared("seriesTotal"),
      babelioUrl: wasCleared("babelioUrl"),
      narrator: wasCleared("narrator"),
      abridged: wasCleared("abridged"),
      audiobookCover: wasCleared("audiobookCover"),
      cover: false,
      ageRating: wasCleared("ageRating"),
      contentRating: wasCleared("contentRating"),
    };

    for (const field of METADATA_PROVIDER_FIELDS) {
      clearFlags[field.name] = wasCleared(field.name);
    }

    return {metadata, clearFlags};
  }

  private updateMetadata(shouldLockAllFields: boolean | undefined): void {
    const metadataUpdateWrapper = this.buildMetadataWrapper(shouldLockAllFields);
    this.bookMetadataManageService
      .updateBookMetadata(this.currentBookId, metadataUpdateWrapper, false)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (shouldLockAllFields !== undefined) {
            this.messageService.add({
              severity: "success",
              summary: shouldLockAllFields
                ? this.t.translate('metadata.editor.toast.metadataLocked')
                : this.t.translate('metadata.editor.toast.metadataUnlocked'),
              detail: shouldLockAllFields
                ? this.t.translate('metadata.editor.toast.allFieldsLocked')
                : this.t.translate('metadata.editor.toast.allFieldsUnlocked'),
            });
          }
        },
        error: () => {
          this.messageService.add({
            severity: "error",
            summary: this.t.translate('metadata.editor.toast.errorSummary'),
            detail: this.t.translate('metadata.editor.toast.lockStateFailed'),
          });
        },
      });
  }

  getUploadCoverUrl(): string {
    return this.bookMetadataManageService.getUploadCoverUrl(this.currentBookId);
  }

  onBeforeSend(): void {
    this.isUploading = true;
  }

  onUpload(event: FileUploadEvent): void {
    const response: HttpResponse<unknown> =
      event.originalEvent as HttpResponse<unknown>;
    if (response?.status === 200) {
      this.isUploading = false;
      this.bookService.handleBookMetadataUpdate(this.currentBookId);
    } else {
      this.isUploading = false;
      this.messageService.add({
        severity: "error",
        summary: this.t.translate('metadata.editor.toast.uploadFailedSummary'),
        detail: this.t.translate('metadata.editor.toast.uploadFailedDetail'),
        life: 3000,
      });
    }
  }

  onUploadError() {
    this.isUploading = false;
    this.messageService.add({
      severity: "error",
      summary: this.t.translate('metadata.editor.toast.uploadErrorSummary'),
      detail: this.t.translate('metadata.editor.toast.uploadErrorDetail'),
      life: 3000,
    });
  }

  regenerateCover(bookId: number) {
    this.bookMetadataManageService.regenerateCover(bookId).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.messageService.add({
          severity: "success",
          summary: this.t.translate('metadata.editor.toast.successSummary'),
          detail: this.t.translate('metadata.editor.toast.coverRegenerated'),
        });
      },
      error: (err: unknown) => {
        const errorMessage =
          err && typeof err === 'object' && 'error' in err && err.error &&
          typeof err.error === 'object' && 'message' in err.error &&
          typeof err.error.message === 'string'
            ? err.error.message
            : this.t.translate('metadata.editor.toast.coverRegenFailed');
        this.messageService.add({
          severity: "error",
          summary: this.t.translate('metadata.editor.toast.errorSummary'),
          detail: errorMessage,
        });
      }
    });
  }

  generateCustomCover(bookId: number) {
    this.isGeneratingCover = true;
    this.bookMetadataManageService.generateCustomCover(bookId).pipe(
      finalize(() => this.isGeneratingCover = false),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.messageService.add({
          severity: "success",
          summary: this.t.translate('metadata.editor.toast.successSummary'),
          detail: this.t.translate('metadata.editor.toast.customCoverGenerated'),
        });
      },
      error: () => {
        this.messageService.add({
          severity: "error",
          summary: this.t.translate('metadata.editor.toast.errorSummary'),
          detail: this.t.translate('metadata.editor.toast.customCoverFailed'),
        });
      }
    });
  }

  regenerateAudiobookCover(bookId: number) {
    this.bookMetadataManageService.regenerateAudiobookCover(bookId).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.messageService.add({
          severity: "success",
          summary: this.t.translate('metadata.editor.toast.successSummary'),
          detail: this.t.translate('metadata.editor.toast.audiobookCoverRegenerated'),
        });
      },
      error: (err) => {
        this.messageService.add({
          severity: "error",
          summary: this.t.translate('metadata.editor.toast.errorSummary'),
          detail: err?.error?.message || this.t.translate('metadata.editor.toast.audiobookCoverRegenFailed'),
        });
      }
    });
  }

  generateCustomAudiobookCover(bookId: number) {
    this.isGeneratingAudiobookCover = true;
    this.bookMetadataManageService.generateCustomAudiobookCover(bookId).pipe(
      finalize(() => this.isGeneratingAudiobookCover = false),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.messageService.add({
          severity: "success",
          summary: this.t.translate('metadata.editor.toast.successSummary'),
          detail: this.t.translate('metadata.editor.toast.customAudiobookCoverGenerated'),
        });
      },
      error: () => {
        this.messageService.add({
          severity: "error",
          summary: this.t.translate('metadata.editor.toast.errorSummary'),
          detail: this.t.translate('metadata.editor.toast.customAudiobookCoverFailed'),
        });
      }
    });
  }

  autoFetch(bookId: number) {
    this.refreshingBookIds.add(bookId);
    this.isAutoFetching = true;

    this.taskHelperService.refreshMetadataTask({
      refreshType: MetadataRefreshType.BOOKS,
      bookIds: [bookId],
    }).subscribe({
      next: () => {
        this.isAutoFetching = false;
      },
      error: () => {
        this.isAutoFetching = false;
      },
      complete: () => {
        this.isAutoFetching = false;
        this.refreshingBookIds.delete(bookId);
      }
    });

    setTimeout(() => {
      this.isAutoFetching = false;
      this.refreshingBookIds.delete(bookId);
    }, 15000);
  }

  private applyFileMetadata(metadata: BookMetadata): void {
    const kept = new Map<string, unknown>();
    kept.set('backCoverUrl', this.metadataForm.get('backCoverUrl')?.value);
    for (const lockKey of Object.keys(this.metadataForm.controls).filter(key => key.endsWith('Locked'))) {
      kept.set(lockKey, this.metadataForm.get(lockKey)?.value);
      if (this.metadataForm.get(lockKey)?.value === true) {
        const field = lockKey.slice(0, -'Locked'.length);
        kept.set(field, this.metadataForm.get(field)?.value);
      }
    }
    this.populateFormFromMetadata(metadata);
    kept.forEach((value, key) => this.metadataForm.get(key)?.setValue(value));
  }

  async fetchFromFile(bookId: number): Promise<void> {
    this.isFetchingFromFile = true;
    try {
      this.applyFileMetadata(await this.queryClient.query(this.sources.fileMetadata(bookId)));
      this.metadataForm.markAsDirty();
      this.messageService.add({
        severity: 'info',
        summary: this.t.translate('metadata.editor.toast.successSummary'),
        detail: this.t.translate('metadata.editor.toast.fileMetadataLoaded'),
      });
    } catch (err) {
      const message: unknown = err instanceof HttpErrorResponse ? err.error?.message : null;
      this.messageService.add({
        severity: 'error',
        summary: this.t.translate('metadata.editor.toast.errorSummary'),
        detail: typeof message === 'string' ? message : this.t.translate('metadata.editor.toast.fileMetadataFailed'),
      });
    } finally {
      this.isFetchingFromFile = false;
    }
  }

  onNext() {
    if (this.autoSaveEnabled && this.metadataForm.dirty) {
      this.saveMetadata().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.nextBookClicked.emit());
    } else {
      this.nextBookClicked.emit();
    }
  }

  onPrevious() {
    if (this.autoSaveEnabled && this.metadataForm.dirty) {
      this.saveMetadata().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.previousBookClicked.emit());
    } else {
      this.previousBookClicked.emit();
    }
  }

  closeDialog() {
    this.closeDialogButtonClicked.emit();
  }

  async openCoverSearch() {
    const ref = await this.bookDialogHelperService.openCoverSearchDialog(this.currentBookId, 'ebook');
    ref?.onClose.pipe(
      take(1),
      filter(result => !!result),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  navigatePrevious(): void {
    const prevBookId = this.bookNavigationService.previousBookId();
    if (prevBookId) {
      if (this.autoSaveEnabled && this.metadataForm.dirty) {
        this.saveMetadata().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.navigateToBook(prevBookId));
      } else {
        this.navigateToBook(prevBookId);
      }
    }
  }

  navigateNext(): void {
    const nextBookId = this.bookNavigationService.nextBookId();
    if (nextBookId) {
      if (this.autoSaveEnabled && this.metadataForm.dirty) {
        this.saveMetadata().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.navigateToBook(nextBookId));
      } else {
        this.navigateToBook(nextBookId);
      }
    }
  }

  private navigateToBook(bookId: number): void {
    this.bookNavigationService.updateCurrentBook(bookId);
    if (this.metadataCenterViewMode === 'route') {
      this.router.navigate(['/book', bookId], {
        queryParams: {tab: 'edit'}
      });
    } else {
      this.metadataHostService.switchBook(bookId);
    }
  }

  isFieldVisible(field: keyof MetadataProviderSpecificFields): boolean {
    return this.providerSpecificFields()[field];
  }

  protected readonly sample = sample;

  onFieldChange(): void {
    this.metadataForm.markAsDirty();
  }

  // Cover type detection methods
  hasEbookFormat(book: Book): boolean {
    if (book.isPhysical) {
      return true;
    }
    const allFiles = [book.primaryFile, ...(book.alternativeFormats ?? [])].filter(f => f?.bookType);
    return allFiles.some(f => f!.bookType !== 'AUDIOBOOK');
  }

  hasAudiobookFormat(book: Book): boolean {
    const allFiles = [book.primaryFile, ...(book.alternativeFormats ?? [])].filter(f => f?.bookType);
    return allFiles.some(f => f!.bookType === 'AUDIOBOOK');
  }

  supportsDualCovers(book: Book): boolean {
    return this.bookMetadataManageService.supportsDualCovers(book);
  }

  isCBX(book: Book): boolean {
    return book.primaryFile?.bookType === 'CBX';
  }

  isAudiobook(book: Book): boolean {
    return book.primaryFile?.bookType === 'AUDIOBOOK';
  }

  isEmbeddable(controlName: string, book: Book): boolean {
    return isFieldEmbeddable(book.primaryFile?.bookType, controlName, this.providerFieldNames);
  }

  hasWriter(book: Book): boolean {
    return hasMetadataWriter(book.primaryFile?.bookType);
  }

  getUploadAudiobookCoverUrl(): string {
    return this.bookMetadataManageService.getUploadAudiobookCoverUrl(this.currentBookId);
  }

  async openAudiobookCoverSearch() {
    const ref = await this.bookDialogHelperService.openCoverSearchDialog(this.currentBookId, 'audiobook');
    ref?.onClose.pipe(
      take(1),
      filter(result => !!result),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  onAudiobookCoverUpload(event: FileUploadEvent): void {
    const response: HttpResponse<unknown> =
      event.originalEvent as HttpResponse<unknown>;
    if (response?.status === 200) {
      this.isUploading = false;
      this.bookService.handleBookMetadataUpdate(this.currentBookId);
    } else {
      this.isUploading = false;
      this.messageService.add({
        severity: 'error',
        summary: this.t.translate('metadata.editor.toast.uploadFailedSummary'),
        detail: this.t.translate('metadata.editor.toast.audiobookUploadFailed'),
        life: 3000,
      });
    }
  }
}
