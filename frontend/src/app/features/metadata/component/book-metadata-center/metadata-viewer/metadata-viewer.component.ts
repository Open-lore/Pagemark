import {AfterViewChecked, Component, computed, DestroyRef, ElementRef, inject, Input, OnInit, signal, ViewChild} from '@angular/core';
import {Button} from '@openng/optimus-ui/button';
import {DecimalPipe} from '@angular/common';
import {BookService} from '../../../../book/service/book.service';
import {BookFileService} from '../../../../book/service/book-file.service';
import {FormsModule} from '@angular/forms';
import {Book, BookFile, BookMetadata, BookType, ComicMetadata, FileInfo, ReadStatus} from '../../../../book/model/book.model';
import {UrlHelperService} from '../../../../../shared/service/url-helper.service';
import {CoverComponent} from '../../../../../shared/components/cover/cover.component';
import {AppRatingComponent} from '../../../../../shared/ui/rating/app-rating.component';
import {UserService} from '../../../../settings/user-management/user.service';
import {SplitButton} from '@openng/optimus-ui/splitbutton';
import {ConfirmationService, MenuItem, MessageService} from '@openng/optimus-ui/api';
import {DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {EmailService} from '../../../../settings/email-v2/email.service';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {takeUntilDestroyed, toSignal} from '@angular/core/rxjs-interop';
import {ProgressBar} from '@openng/optimus-ui/progressbar';
import {MetadataRefreshType} from '../../../model/request/metadata-refresh-type.enum';
import {Router} from '@angular/router';
import {take} from 'rxjs/operators';
import {Menu} from '@openng/optimus-ui/menu';
import {ResetProgressType, ResetProgressTypes} from '../../../../../shared/constants/reset-progress-type';
import {DatePicker} from '@openng/optimus-ui/datepicker';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {TieredMenu} from '@openng/optimus-ui/tieredmenu';
import {BookDialogHelperService} from '../../../../book/service/book-dialog-helper.service';
import {LibraryService} from '../../../../book/service/library.service';
import {TagColor, TagComponent} from '../../../../../shared/components/tag/tag.component';
import {TaskHelperService} from '../../../../settings/task-management/task-helper.service';
import {formatRangeToken} from '../../../../../shared/browse/facet-ranges';
import {BOOK_READ_STATUSES} from '../../../../book/data/book-response.models';
import {
  BOOK_READ_STATUS_LABEL_KEYS,
  bookAgeRatingLabelKey,
  bookContentRatingLabelKey,
  bookReadStatusLabelKey,
  CLEAR_BOOK_READ_STATUS,
  findBookMatchScoreBand,
} from '../../../../book/data/book-values';
import {BookNavigationService, type ReadOptions} from '../../../../book/service/book-navigation.service';
import {BookMetadataHostService} from '../../../../../shared/service/book-metadata-host.service';
import {AppSettingsService} from '../../../../../shared/service/app-settings.service';
import {LanguageResolverService} from '../../../../../shared/service/language-resolver.service';
import {DeleteBookFileEvent, DeleteSupplementaryFileEvent, DetachBookFileEvent, DownloadAdditionalFileEvent, DownloadAllFilesEvent, DownloadEvent, MetadataTabsComponent} from './metadata-tabs/metadata-tabs.component';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {QueryClient} from '@tanstack/angular-query';
import {AuthorQueryService} from '../../../../author/data/author-query.service';
import {Dialog} from '@openng/optimus-ui/dialog';
import {Checkbox} from '@openng/optimus-ui/checkbox';
import DOMPurify from 'dompurify';
import {MetadataCatalogService} from '../../../../../shared/metadata/metadata-catalog.service';
import {METADATA_PROVIDER_SCORE_FIELDS} from '../../../../../shared/metadata/metadata-fields';
import type {MetadataProviderId} from '../../../../../shared/metadata/metadata-providers';
import {extractLegacyBackCover} from '../../../util/booknode-back-cover';

interface ProviderBadge {
  id: MetadataProviderId;
  labelKey: string;
  rating: number | null;
  tooltip: string | undefined;
}

const PAGE_COUNT_RANGES = [
  {min: 0, max: 50},
  {min: 50, max: 100},
  {min: 100, max: 200},
  {min: 200, max: 400},
  {min: 400, max: 600},
  {min: 600, max: 1000},
  {min: 1000, max: null},
] as const;

@Component({
  selector: 'app-metadata-viewer',
  standalone: true,
  templateUrl: './metadata-viewer.component.html',
  styleUrl: './metadata-viewer.component.scss',
  imports: [Button, AppRatingComponent, FormsModule, SplitButton, Tooltip, DecimalPipe, ProgressBar, Menu, DatePicker, ProgressSpinner, TieredMenu, TagComponent, MetadataTabsComponent, TranslocoDirective, TranslocoPipe, Dialog, Checkbox, CoverComponent]
})
export class MetadataViewerComponent implements OnInit, AfterViewChecked {
  private readonly bookService = inject(BookService);
  private readonly t = inject(TranslocoService);
  private readonly libraryService = inject(LibraryService);
  private readonly bookDialogHelperService = inject(BookDialogHelperService)
  private readonly emailService = inject(EmailService);
  private readonly messageService = inject(MessageService);
  private readonly bookFileService = inject(BookFileService);
  private readonly taskHelperService = inject(TaskHelperService);
  private readonly authorQueries = inject(AuthorQueryService);
  private readonly queryClient = inject(QueryClient);
  protected urlHelper = inject(UrlHelperService);
  protected userService = inject(UserService);
  protected languageResolver = inject(LanguageResolverService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogRef = inject(DynamicDialogRef, { optional: true });
  private readonly catalog = inject(MetadataCatalogService);
  private readonly bookNavigationService = inject(BookNavigationService);
  private readonly metadataHostService = inject(BookMetadataHostService);
  private readonly currentBook = signal<Book | null>(null);

  protected readonly synopsis = computed(() => {
    const metadata = this.currentBook()?.metadata;
    const legacy = extractLegacyBackCover(metadata?.description ?? '');
    return {
      description: DOMPurify.sanitize(legacy.description),
      backCoverUrl: metadata?.backCoverUrl ?? legacy.url,
    };
  });
  protected showBackCover = false;
  protected backCoverFailed = false;

  @Input()
  set book(value: Book | null) {
    const previous = this.currentBook();
    if (previous?.id !== value?.id || previous?.metadata?.backCoverUrl !== value?.metadata?.backCoverUrl) {
      this.showBackCover = false;
      this.backCoverFailed = false;
    }
    this.currentBook.set(value);

    if (!value?.metadata) {
      return;
    }

    this.isAutoFetching = false;
    this.selectedReadStatus = value.readStatus ?? ReadStatus.UNREAD;
  }

  get book(): Book | null {
    return this.currentBook();
  }

  private readonly activeLang = toSignal(this.t.langChanges$, {initialValue: this.t.getActiveLang()});
  private readonly userState = this.userService.currentUser;
  private readonly appSettings = this.appSettingsService.appSettings;

  readonly providerBadges = computed((): ProviderBadge[] => {
    const metadata = this.currentBook()?.metadata;
    if (!metadata) {
      return [];
    }

    return this.catalog.providers().map(provider => {
      const score = (role: 'rating' | 'reviewCount') => {
        const field = METADATA_PROVIDER_SCORE_FIELDS.find(candidate => candidate.provider === provider.id && candidate.providerRole === role);
        return (field ? metadata[field.name] : null) ?? null;
      };
      const rating = score('rating');

      return {
        id: provider.id,
        labelKey: provider.labelKey,
        rating,
        tooltip: this.ratingTooltip(rating, score('reviewCount')),
      };
    }).filter(provider => provider.rating !== null);
  });

  private ratingTooltip(rating: number | null, reviewCount: number | null): string | undefined {
    if (rating === null) return undefined;
    return reviewCount === null
      ? this.t.translate('metadata.viewer.ratingTooltipNoReviews', {rating}, this.activeLang())
      : this.t.translate('metadata.viewer.ratingTooltip', {rating, reviews: reviewCount.toLocaleString()}, this.activeLang());
  }

  getBabelioUrl(value: string | null | undefined): string | null {
    if (!value) return null;
    try {
      const url = new URL(value);
      const host = url.hostname.toLowerCase();
      return url.protocol === 'https:'
        && !url.username
        && !url.password
        && !url.port
        && (host === 'babelio.com' || host.endsWith('.babelio.com'))
        && url.pathname.startsWith('/livres/')
        && url.pathname.length > '/livres/'.length
        ? url.href
        : null;
    } catch {
      return null;
    }
  }

  private navigateAfterDialogClose(navigate: () => void): void {
    if (this.metadataCenterViewMode !== 'dialog') {
      navigate();
      return;
    }

    const dialogRef = this.dialogRef;
    if (!dialogRef) {
      navigate();
      return;
    }

    dialogRef.onClose
      .pipe(take(1), takeUntilDestroyed(this.destroyRef))
      .subscribe(navigate);
    dialogRef.close();
  }

  readonly readMenuItems = computed<MenuItem[]>(() => {
    const book = this.currentBook();
    if (!book) {
      return [];
    }

    const items: MenuItem[] = [];
    const primaryType = book.primaryFile?.bookType;
    if (primaryType === 'EPUB') {
      items.push({
        label: this.t.translate('metadata.viewer.menuStreamingReader'),
        icon: 'pi pi-play',
        command: () => this.bookNavigationService.readBook(book, {streaming: true})
      });
    }

    const readableAlternatives = book.alternativeFormats?.filter(f =>
      f.bookType && ['PDF', 'EPUB', 'FB2', 'MOBI', 'AZW3', 'CBX', 'AUDIOBOOK'].includes(f.bookType)
    ) ?? [];
    const uniqueAltTypes = [...new Set(readableAlternatives.map(f => f.bookType))];

    if (uniqueAltTypes.length > 0 && items.length > 0) {
      items.push({separator: true});
    }

    uniqueAltTypes.forEach(formatType => {
      if (formatType === 'EPUB') {
        items.push({
          label: formatType,
          icon: this.getFileIcon(formatType),
          items: [
            {
              label: this.t.translate('metadata.viewer.menuStandardReader'),
              icon: 'pi pi-book',
              command: () => this.bookNavigationService.readBook(book, {bookType: formatType})
            },
            {
              label: this.t.translate('metadata.viewer.menuStreamingReader'),
              icon: 'pi pi-play',
              command: () => this.bookNavigationService.readBook(book, {bookType: formatType, streaming: true})
            }
          ]
        });
        return;
      }

      items.push({
        label: formatType,
        icon: this.getFileIcon(formatType ?? null),
        command: () => this.bookNavigationService.readBook(book, {bookType: formatType})
      });
    });

    return items;
  });
  readonly downloadMenuItems = computed<MenuItem[]>(() => {
    const book = this.currentBook();
    if (!book || (!book.alternativeFormats?.length && !book.supplementaryFiles?.length)) {
      return [];
    }

    const items: MenuItem[] = [];

    if (book.alternativeFormats?.length) {
      book.alternativeFormats.forEach(format => {
        items.push({
          label: `${format.bookType ?? this.t.translate('metadata.viewer.fileLabel', {}, this.activeLang())} · ${this.formatFileSize(format)}`,
          icon: this.getFileIcon(format.bookType ?? null),
          command: () => this.downloadAdditionalFile(book, format.id)
        });
      });
    }

    if (book.alternativeFormats?.length && book.supplementaryFiles?.length) {
      items.push({separator: true});
    }

    if (book.supplementaryFiles?.length) {
      book.supplementaryFiles.forEach(file => {
        const extension = this.getFileExtension(file.filePath);
        items.push({
          label: `${this.truncateFileName(file.fileName, 20)} · ${this.formatFileSize(file)}`,
          icon: this.getFileIcon(extension),
          tooltipOptions: {tooltipLabel: file.fileName, tooltipPosition: 'left'},
          command: () => this.downloadAdditionalFile(book, file.id)
        });
      });
    }

    return items;
  });
  readonly otherItems = computed<MenuItem[]>(() => {
    const book = this.currentBook();
    const user = this.userState();
    const appSettings = this.appSettings();
    if (!book || !user) {
      return [];
    }

    const permissions = user.permissions;
    const items: MenuItem[] = [];

    items.push({
      label: this.t.translate('metadata.viewer.menuShelf'),
      icon: 'pi pi-folder',
      command: () => {
        void this.assignShelf(book).catch(() => undefined);
      }
    });

    if (permissions?.canManageLibrary || permissions?.admin) {
      const isPhysical = book.isPhysical ?? false;
      items.push({
        label: isPhysical
          ? this.t.translate('metadata.viewer.menuUnmarkPhysical')
          : this.t.translate('metadata.viewer.menuMarkPhysical'),
        icon: isPhysical ? 'pi pi-times-circle' : 'pi pi-book',
        command: () => {
          this.bookService.togglePhysicalFlag(book.id, !isPhysical).subscribe();
        }
      });
    }

    if (permissions?.canUpload || permissions?.admin) {
      items.push({
        label: this.t.translate('metadata.viewer.menuUploadFile'),
        icon: 'pi pi-upload',
        command: () => {
          void this.bookDialogHelperService.openAdditionalFileUploaderDialog(book).catch(() => undefined);
        },
      });
    }

    const hasFiles = this.hasAnyFiles(book);
    const kindleCompatibleFile = [book.primaryFile, ...(book.alternativeFormats ?? [])]
      .filter((file): file is BookFile => !!file)
      .find(file => file.bookType === 'EPUB')
      ?? [book.primaryFile, ...(book.alternativeFormats ?? [])]
        .filter((file): file is BookFile => !!file)
        .find(file => file.bookType === 'PDF');

    if (hasFiles && (permissions?.canManageLibrary || permissions?.admin) && appSettings?.diskType === 'LOCAL') {
      items.push({
        label: this.t.translate('metadata.viewer.menuOrganizeFiles'),
        icon: 'pi pi-arrows-h',
        command: () => {
          void this.openFileMoverDialog(book.id).catch(() => undefined);
        },
      });
    }

    if (hasFiles && (permissions?.canEmailBook || permissions?.admin)) {
      items.push({
        label: this.t.translate('metadata.viewer.menuSendBook'),
        icon: 'pi pi-send',
        items: [
          {
            label: this.t.translate('metadata.viewer.menuQuickSend'),
            icon: 'pi pi-bolt',
            command: () => this.quickSend(book)
          },
          {
            label: this.t.translate('metadata.viewer.menuSendToKindle'),
            icon: 'pi pi-tablet',
            disabled: !this.userService.currentUser()?.kindleEmail?.trim() || !kindleCompatibleFile,
            command: () => this.quickSendToKindle(book, kindleCompatibleFile)
          },
          {
            label: this.t.translate('metadata.viewer.menuCustomSend'),
            icon: 'pi pi-cog',
            command: () => {
              void this.bookDialogHelperService.openCustomSendDialog(book).catch(() => undefined);
            }
          }
        ]
      });
    }

    const isSingleFileBook = hasFiles && !book.alternativeFormats?.length;
    const library = this.libraryService.findLibraryById(book.libraryId);
    const isMultiFormatLibrary = !library?.allowedFormats?.length || library.allowedFormats.length > 1;
    if (isSingleFileBook && isMultiFormatLibrary && (permissions?.canManageLibrary || permissions?.admin)) {
      items.push({
        label: this.t.translate('metadata.viewer.menuAttachToAnotherBook'),
        icon: 'pi pi-link',
        command: () => {
          void this.bookDialogHelperService.openBookFileAttacherDialog(book).catch(() => undefined);
        },
      });
    }

    if (permissions?.canDeleteBook || permissions?.admin) {
      const deleteFormatItems: MenuItem[] = [];
      const hasMultipleFormats = (book.alternativeFormats?.length ?? 0) > 0;

      if (book.primaryFile) {
        const extension = this.getFileExtension(book.primaryFile.filePath);
        const isPrimaryOnly = !hasMultipleFormats;
        const truncatedName = this.truncateFileName(book.primaryFile.fileName, 25);
        deleteFormatItems.push({
          label: `${truncatedName} (${this.formatFileSize(book.primaryFile)}) [${this.t.translate('metadata.viewer.primaryFileLabel', {}, this.activeLang())}]`,
          icon: this.getFileIcon(extension),
          tooltipOptions: {tooltipLabel: book.primaryFile.fileName, tooltipPosition: 'left'},
          command: () => this.deleteBookFile(book, book.primaryFile!.id, book.primaryFile!.fileName || 'file', true, isPrimaryOnly)
        });
      }

      if (book.alternativeFormats?.length) {
        book.alternativeFormats.forEach(format => {
          const extension = this.getFileExtension(format.filePath);
          const truncatedName = this.truncateFileName(format.fileName, 25);
          deleteFormatItems.push({
            label: `${truncatedName} (${this.formatFileSize(format)})`,
            icon: this.getFileIcon(extension),
            tooltipOptions: {tooltipLabel: format.fileName, tooltipPosition: 'left'},
            command: () => this.deleteBookFile(book, format.id, format.fileName || 'file', false, false)
          });
        });
      }

      if (deleteFormatItems.length > 0) {
        items.push({
          label: this.t.translate('metadata.viewer.menuDeleteFileFormats'),
          icon: 'pi pi-file',
          items: deleteFormatItems
        });
      }

      if (book.supplementaryFiles?.length) {
        const deleteSupplementaryItems: MenuItem[] = [];
        book.supplementaryFiles.forEach(file => {
          const extension = this.getFileExtension(file.filePath);
          const truncatedName = this.truncateFileName(file.fileName, 25);
          deleteSupplementaryItems.push({
            label: `${truncatedName} (${this.formatFileSize(file)})`,
            icon: this.getFileIcon(extension),
            tooltipOptions: {tooltipLabel: file.fileName, tooltipPosition: 'left'},
            command: () => this.deleteAdditionalFile(book.id, file.id, file.fileName || 'file')
          });
        });

        items.push({
          label: this.t.translate('metadata.viewer.menuDeleteSupplementaryFiles'),
          icon: 'pi pi-paperclip',
          items: deleteSupplementaryItems
        });
      }

      const allFormats: string[] = [];
      if (book.primaryFile?.fileName) {
        allFormats.push(book.primaryFile.fileName);
      }
      book.alternativeFormats?.forEach(f => {
        if (f.fileName) allFormats.push(f.fileName);
      });
      book.supplementaryFiles?.forEach(f => {
        if (f.fileName) allFormats.push(f.fileName);
      });

      const isPhysical = !hasFiles;
      const fileListMessage = allFormats.length > 0
        ? `\n\nThe following files will be permanently deleted:\n• ${allFormats.join('\n• ')}`
        : '';

      const deleteLabel = isPhysical ? this.t.translate('metadata.viewer.menuDeleteBook') : this.t.translate('metadata.viewer.menuDeleteBookAllFiles');
      const deleteMessage = isPhysical
        ? this.t.translate('metadata.viewer.confirm.deleteBookMessage', { title: book.metadata?.title })
        : this.t.translate('metadata.viewer.confirm.deleteBookAllFilesMessage', { title: book.metadata?.title, fileList: fileListMessage });
      const deleteAcceptLabel = isPhysical ? this.t.translate('common.delete') : this.t.translate('metadata.viewer.confirm.deleteEverythingBtn');

      items.push({
        label: deleteLabel,
        icon: 'pi pi-trash',
        command: () => {
          this.confirmationService.confirm({
            message: deleteMessage,
            header: deleteLabel,
            icon: 'pi pi-exclamation-triangle',
            acceptIcon: 'pi pi-trash',
            rejectIcon: 'pi pi-times',
            acceptLabel: deleteAcceptLabel,
            rejectLabel: this.t.translate('common.cancel'),
            acceptButtonStyleClass: 'p-button-danger',
            rejectButtonStyleClass: 'p-button-outlined',
            accept: () => {
              this.bookService.deleteBooks(new Set([book.id])).subscribe({
                next: () => {
                  if (this.metadataCenterViewMode === 'route') {
                    this.router.navigate(['/dashboard']);
                  } else {
                    this.dialogRef?.close();
                  }
                },
              });
            }
          });
        },
      });
    }

    return items;
  });
  @ViewChild('descriptionContent') descriptionContentRef?: ElementRef<HTMLElement>;
  isExpanded = false;
  isOverflowing = false;
  isComicSectionExpanded = true;
  showFilePath = false;
  isAutoFetching = false;
  private metadataCenterViewMode: 'route' | 'dialog' = 'route';
  selectedReadStatus: ReadStatus = ReadStatus.UNREAD;
  isEditingDateFinished = false;
  editDateFinished: Date | null = null;
  showDetachDialog = false;
  detachCopyMetadata = true;
  private detachBookId = 0;
  private detachFileId = 0;
  detachFileName = '';

  readStatusOptions = BOOK_READ_STATUSES.map(status => ({
    value: ReadStatus[status],
    labelKey: BOOK_READ_STATUS_LABEL_KEYS[status],
  }));
  readonly navigationState = this.bookNavigationService.navigationState;
  readonly canNavigatePrevious = this.bookNavigationService.canNavigatePrevious;
  readonly canNavigateNext = this.bookNavigationService.canNavigateNext;
  readonly navigationPosition = computed(() => {
    const position = this.bookNavigationService.currentPosition();
    return position
      ? this.t.translate('metadata.viewer.navigationPosition', { current: position.current, total: position.total })
      : '';
  });

  ngOnInit(): void {
    const user = this.userService.currentUser();
    if (user) {
      this.metadataCenterViewMode = user.userSettings.metadataCenterViewMode ?? 'route';
    }
  }

  ngAfterViewChecked(): void {
    if (!this.isExpanded && this.descriptionContentRef) {
      const el = this.descriptionContentRef.nativeElement;
      this.isOverflowing = el.scrollHeight > el.clientHeight;
    }
  }

  toggleExpand(): void {
    this.isExpanded = !this.isExpanded;
  }

  protected toggleBackCover(): void {
    this.showBackCover = !this.showBackCover;
    this.backCoverFailed = false;
  }

  protected readBook(book: Book, options?: ReadOptions): void {
    this.bookNavigationService.readBook(book, options);
  }

  isInProgressStatus(): boolean {
    return [ReadStatus.READING, ReadStatus.PAUSED, ReadStatus.RE_READING].includes(this.selectedReadStatus);
  }

  getReadButtonLabel(book: Book): string {
    const isAudiobook = book.primaryFile?.bookType === 'AUDIOBOOK';
    if (this.isInProgressStatus()) {
      return isAudiobook ? this.t.translate('metadata.viewer.continueBtn') : this.t.translate('metadata.viewer.continueReadingBtn');
    }
    return isAudiobook ? this.t.translate('metadata.viewer.playBtn') : this.t.translate('metadata.viewer.readBtn');
  }

  getReadButtonIcon(book: Book): string {
    const isAudiobook = book.primaryFile?.bookType === 'AUDIOBOOK';
    return (isAudiobook || this.isInProgressStatus()) ? 'pi pi-play' : 'pi pi-book';
  }

  download(book: Book) {
    this.bookFileService.downloadFile(book);
  }

  downloadAdditionalFile(book: Book, fileId: number) {
    this.bookFileService.downloadAdditionalFile(book, fileId);
  }

  // Event handlers for MetadataTabsComponent
  onDownloadBook(event: DownloadEvent): void {
    this.download(event.book);
  }

  onDownloadFile(event: DownloadAdditionalFileEvent): void {
    this.downloadAdditionalFile(event.book, event.fileId);
  }

  onDownloadAllFiles(event: DownloadAllFilesEvent): void {
    this.bookFileService.downloadAllFiles(event.book);
  }

  onDeleteBookFile(event: DeleteBookFileEvent): void {
    this.deleteBookFile(event.book, event.fileId, event.fileName, event.isPrimary, event.isOnlyFormat);
  }

  onDeleteSupplementaryFile(event: DeleteSupplementaryFileEvent): void {
    this.deleteAdditionalFile(event.bookId, event.fileId, event.fileName);
  }

  onDetachBookFile(event: DetachBookFileEvent): void {
    this.detachBookId = event.book.id;
    this.detachFileId = event.fileId;
    this.detachFileName = event.fileName;
    this.detachCopyMetadata = true;
    this.showDetachDialog = true;
  }

  confirmDetach(): void {
    this.showDetachDialog = false;
    this.bookFileService.detachBookFile(this.detachBookId, this.detachFileId, this.detachCopyMetadata).subscribe();
  }

  deleteAdditionalFile(bookId: number, fileId: number, fileName: string) {
    this.confirmationService.confirm({
      message: this.t.translate('metadata.viewer.confirm.deleteSupplementaryMessage', { fileName }),
      header: this.t.translate('metadata.viewer.confirm.deleteSupplementaryHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptIcon: 'pi pi-trash',
      rejectIcon: 'pi pi-times',
      rejectButtonStyleClass: 'p-button-secondary',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => {
        this.bookFileService.deleteAdditionalFile(bookId, fileId).subscribe({
          next: () => {
            this.messageService.add({
              severity: 'success',
              summary: this.t.translate('metadata.viewer.toast.deleteSupplementarySuccessSummary'),
              detail: this.t.translate('metadata.viewer.toast.deleteSupplementarySuccessDetail', { fileName })
            });
          },
          error: (error) => {
            this.messageService.add({
              severity: 'error',
              summary: this.t.translate('metadata.viewer.toast.deleteSupplementaryErrorSummary'),
              detail: this.t.translate('metadata.viewer.toast.deleteSupplementaryErrorDetail', { error: error.message || 'Unknown error' })
            });
          }
        });
      }
    });
  }

  deleteBookFile(book: Book, fileId: number, fileName: string, isPrimary: boolean, isOnlyFormat: boolean) {
    let message: string;
    let header: string;

    if (isOnlyFormat) {
      message = this.t.translate('metadata.viewer.confirm.deleteOnlyFormatMessage', { fileName });
      header = this.t.translate('metadata.viewer.confirm.deleteOnlyFormatHeader');
    } else if (isPrimary) {
      message = this.t.translate('metadata.viewer.confirm.deletePrimaryFormatMessage', { fileName });
      header = this.t.translate('metadata.viewer.confirm.deletePrimaryFormatHeader');
    } else {
      message = this.t.translate('metadata.viewer.confirm.deleteAltFormatMessage', { fileName });
      header = this.t.translate('metadata.viewer.confirm.deleteAltFormatHeader');
    }

    this.confirmationService.confirm({
      message,
      header,
      icon: 'pi pi-exclamation-triangle',
      acceptIcon: 'pi pi-trash',
      rejectIcon: 'pi pi-times',
      acceptLabel: this.t.translate('metadata.viewer.confirm.deleteFileBtn'),
      rejectLabel: this.t.translate('common.cancel'),
      rejectButtonStyleClass: 'p-button-secondary',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => {
        this.bookFileService.deleteBookFile(book.id, fileId, isPrimary).subscribe({
          next: () => {
            this.messageService.add({
              severity: 'success',
              summary: this.t.translate('metadata.viewer.toast.deleteFormatSuccessSummary'),
              detail: this.t.translate('metadata.viewer.toast.deleteFormatSuccessDetail', { fileName })
            });
          },
          error: (error) => {
            this.messageService.add({
              severity: 'error',
              summary: this.t.translate('metadata.viewer.toast.deleteFormatErrorSummary'),
              detail: this.t.translate('metadata.viewer.toast.deleteFormatErrorDetail', { error: error.message || 'Unknown error' })
            });
          }
        });
      }
    });
  }

  quickRefresh(bookId: number) {
    this.isAutoFetching = true;

    this.taskHelperService.refreshMetadataTask({
      refreshType: MetadataRefreshType.BOOKS,
      bookIds: [bookId],
    }).subscribe();

    setTimeout(() => {
      this.isAutoFetching = false;
    }, 15000);
  }

  quickSend(book: Book) {
    const doSend = () => {
      this.emailService.emailBookQuick(book.id).subscribe({
        next: () => this.messageService.add({
          severity: 'info',
          summary: this.t.translate('metadata.viewer.toast.quickSendSuccessSummary'),
          detail: this.t.translate('metadata.viewer.toast.quickSendSuccessDetail'),
        }),
        error: (err) => this.messageService.add({
          severity: 'error',
          summary: this.t.translate('metadata.viewer.toast.quickSendErrorSummary'),
          detail: err?.error?.message || this.t.translate('metadata.viewer.toast.quickSendErrorDetail'),
        })
      });
    };

    if (book.primaryFile?.fileSizeKb && book.primaryFile.fileSizeKb > 25 * 1024) {
      this.confirmationService.confirm({
        message: this.t.translate('metadata.viewer.confirm.largeFileMessage'),
        header: this.t.translate('metadata.viewer.confirm.largeFileHeader'),
        icon: 'pi pi-exclamation-triangle',
        acceptLabel: this.t.translate('metadata.viewer.confirm.sendAnyway'),
        rejectLabel: this.t.translate('common.cancel'),
        acceptButtonProps: { severity: 'warn' },
        rejectButtonProps: { severity: 'secondary' },
        accept: doSend,
      });
    } else {
      doSend();
    }
  }

  private quickSendToKindle(book: Book, kindleFile?: BookFile) {
    if (!kindleFile) return;
    const doSend = () => {
      this.emailService.emailBookToKindle(book.id).subscribe({
        next: () => this.messageService.add({
          severity: 'info',
          summary: this.t.translate('metadata.viewer.toast.kindleSendSuccessSummary'),
          detail: this.t.translate('metadata.viewer.toast.kindleSendSuccessDetail'),
        }),
        error: (err) => this.messageService.add({
          severity: 'error',
          summary: this.t.translate('metadata.viewer.toast.kindleSendErrorSummary'),
          detail: err?.error?.message || this.t.translate('metadata.viewer.toast.kindleSendErrorDetail'),
        })
      });
    };

    if (kindleFile.fileSizeKb && kindleFile.fileSizeKb > 25 * 1024) {
      this.confirmationService.confirm({
        message: this.t.translate('metadata.viewer.confirm.largeFileMessage'),
        header: this.t.translate('metadata.viewer.confirm.largeFileHeader'),
        icon: 'pi pi-exclamation-triangle',
        acceptLabel: this.t.translate('metadata.viewer.confirm.sendAnyway'),
        rejectLabel: this.t.translate('common.cancel'),
        acceptButtonProps: {severity: 'warn'},
        rejectButtonProps: {severity: 'secondary'},
        accept: doSend,
      });
    } else {
      doSend();
    }
  }

  async assignShelf(book: Book) {
    await this.bookDialogHelperService.openShelfAssignerDialog(book, null);
  }

  updateReadStatus(status: ReadStatus): void {
    if (!status) {
      return;
    }

    const book = this.book;
    if (!book?.id) {
      return;
    }

    this.bookService.updateBookReadStatus(book.id, status).subscribe({
      next: () => {
        this.selectedReadStatus = status;
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('metadata.viewer.toast.readStatusUpdatedSummary'),
          detail: this.t.translate('metadata.viewer.toast.readStatusUpdatedDetail', { status: this.getStatusLabel(status) }),
          life: 2000
        });
      },
      error: (err) => {
        console.error('Failed to update read status:', err);
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('metadata.viewer.toast.readStatusFailedSummary'),
          detail: this.t.translate('metadata.viewer.toast.readStatusFailedDetail'),
          life: 3000
        });
      }
    });
  }

  resetProgress(book: Book, type: ResetProgressType): void {
    this.confirmationService.confirm({
      message: this.t.translate('metadata.viewer.confirm.resetProgressMessage', { title: book.metadata?.title }),
      header: this.t.translate('metadata.viewer.confirm.resetProgressHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: this.t.translate('common.yes'),
      rejectLabel: this.t.translate('common.cancel'),
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => {
        this.bookService.resetProgress(book.id, type).subscribe({
          next: () => {
            this.messageService.add({
              severity: 'success',
              summary: this.t.translate('metadata.viewer.toast.progressResetSummary'),
              detail: this.t.translate('metadata.viewer.toast.progressResetDetail'),
              life: 1500
            });
          },
          error: () => {
            this.messageService.add({
              severity: 'error',
              summary: this.t.translate('metadata.viewer.toast.progressResetFailedSummary'),
              detail: this.t.translate('metadata.viewer.toast.progressResetFailedDetail'),
              life: 1500
            });
          }
        });
      }
    });
  }

  onPersonalRatingChange(book: Book, stars: number): void {
    if (stars === 0) {
      this.resetPersonalRating(book);
      return;
    }
    this.bookService.updatePersonalRating(book.id, stars * 2).subscribe({
      next: () => {
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('metadata.viewer.toast.ratingSavedSummary'),
          detail: this.t.translate('metadata.viewer.toast.ratingSavedDetail')
        });
      },
      error: err => {
        console.error('Failed to update personal rating:', err);
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('metadata.viewer.toast.ratingFailedSummary'),
          detail: this.t.translate('metadata.viewer.toast.ratingFailedDetail')
        });
      }
    });
  }

  resetPersonalRating(book: Book): void {
    this.bookService.resetPersonalRating(book.id).subscribe({
      next: () => {
        this.messageService.add({
          severity: 'info',
          summary: this.t.translate('metadata.viewer.toast.ratingResetSummary'),
          detail: this.t.translate('metadata.viewer.toast.ratingResetDetail')
        });
      },
      error: err => {
        console.error('Failed to reset personal rating:', err);
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('metadata.viewer.toast.ratingResetFailedSummary'),
          detail: this.t.translate('metadata.viewer.toast.ratingResetFailedDetail')
        });
      }
    });
  }

  goToAuthorBooks(author: string): void {
    this.queryClient.query(this.authorQueries.byName(author)).then(
      (authorDetails) => {
        const navigate = () => this.router.navigate(['/author', authorDetails.id]);
        this.navigateAfterDialogClose(() => void navigate());
      },
      () => {
        this.handleMetadataClick('author', author);
      }
    );
  }

  goToCategory(category: string): void {
    this.handleMetadataClick('genre', category);
  }

  goToMood(mood: string): void {
    this.handleMetadataClick('mood', mood);
  }

  goToTag(tag: string): void {
    this.handleMetadataClick('tag', tag);
  }

  goToSeries(seriesName: string): void {
    this.router.navigate(['/series', seriesName]);
  }

  goToPublisher(publisher: string): void {
    this.handleMetadataClick('publisher', publisher);
  }

  goToLibrary(libraryId: number): void {
    this.navigateAfterDialogClose(() => {
      void this.router.navigate(['/library', libraryId, 'books']);
    });
  }

  goToShelf(shelfId: number): void {
    this.navigateAfterDialogClose(() => {
      void this.router.navigate(['/shelf', shelfId, 'books']);
    });
  }

  goToPublishedYear(publishedDate: string): void {
    const year = this.extractYear(publishedDate);
    if (year) {
      this.handleMetadataClick('published_year', year);
    }
  }

  goToLanguage(language: string): void {
    this.handleMetadataClick('language', language);
  }

  goToFileType(filePath: string | undefined): void {
    const fileType = this.getFileExtension(filePath);
    if (fileType) {
      let filterValue = fileType.toUpperCase();
      if (['CBR', 'CBZ', 'CB7', 'CBT'].includes(filterValue)) {
        filterValue = 'CBX';
      }
      if (["MP3", "M4A", "M4B", "OPUS"].includes(filterValue)) {
        filterValue = 'AUDIOBOOK';
      }
      this.handleMetadataClick('file_type', filterValue);
    }
  }

  goToReadStatus(status: ReadStatus): void {
    this.handleMetadataClick('read_status', status);
  }

  goToPageCountRange(pageCount: number): void {
    const range = PAGE_COUNT_RANGES.find(r => pageCount >= r.min && (r.max == null || pageCount < r.max));
    const token = range && formatRangeToken(range);
    if (token) {
      this.handleMetadataClick('page_count', token);
    }
  }

  goToMatchScoreRange(score: number): void {
    const band = findBookMatchScoreBand(score);
    const token = band && formatRangeToken(band);
    if (token) {
      this.handleMetadataClick('match_score', token);
    }
  }

  goToAgeRating(ageRating: number): void {
    this.handleMetadataClick('age_rating', ageRating.toString());
  }

  goToContentRating(contentRating: string): void {
    this.handleMetadataClick('content_rating', contentRating);
  }

  getAgeRatingLabel(ageRating: number): string {
    const labelKey = bookAgeRatingLabelKey(ageRating);
    return labelKey ? this.t.translate(labelKey) : String(ageRating);
  }

  getContentRatingLabel(contentRating: string): string {
    const labelKey = bookContentRatingLabelKey(contentRating);
    return labelKey ? this.t.translate(labelKey) : contentRating;
  }

  private extractYear(dateString: string | null | undefined): string | null {
    if (!dateString) return null;
    const yearMatch = dateString.match(/\d{4}/);
    return yearMatch ? yearMatch[0] : null;
  }

  private navigateToFilteredBooks(filterKey: string, filterValue: string): void {
    this.router.navigate(['/all-books'], {
      queryParams: {
        facet: `${filterKey}:${filterValue}`,
      }
    });
  }

  private handleMetadataClick(filterKey: string, filterValue: string): void {
    this.navigateAfterDialogClose(() => {
      this.navigateToFilteredBooks(filterKey, filterValue);
    });
  }

  isMetadataFullyLocked(metadata: BookMetadata): boolean {
    const lockedKeys = Object.keys(metadata).filter(k => k.endsWith('Locked'));
    return lockedKeys.length > 0 && lockedKeys.every(k => metadata[k] === true);
  }

  formatFileSize(fileInfo: FileInfo | null | undefined): string {
    const sizeKb = fileInfo?.fileSizeKb;
    if (sizeKb == null) return '-';

    const units = ['KB', 'MB', 'GB', 'TB'];
    let size = sizeKb;
    let unitIndex = 0;

    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }

    const decimals = size >= 100 ? 0 : size >= 10 ? 1 : 2;
    return `${size.toFixed(decimals)} ${units[unitIndex]}`;
  }

  truncateFileName(fileName: string | undefined, maxLength: number = 30): string {
    if (!fileName) return '';
    if (fileName.length <= maxLength) return fileName;

    const lastDotIndex = fileName.lastIndexOf('.');
    if (lastDotIndex === -1) {
      // No extension - just truncate
      return fileName.substring(0, maxLength - 3) + '...';
    }

    const extension = fileName.substring(lastDotIndex);
    const nameWithoutExt = fileName.substring(0, lastDotIndex);
    const availableLength = maxLength - extension.length - 3; // 3 for "..."

    if (availableLength <= 0) {
      return '...' + extension;
    }

    return nameWithoutExt.substring(0, availableLength) + '...' + extension;
  }

  getProgressPercent(book: Book): number | null {
    if (book.epubProgress?.percentage != null) {
      return book.epubProgress.percentage;
    }
    if (book.pdfProgress?.percentage != null) {
      return book.pdfProgress.percentage;
    }
    if (book.cbxProgress?.percentage != null) {
      return book.cbxProgress.percentage;
    }
    if (book.audiobookProgress?.percentage != null) {
      return book.audiobookProgress.percentage;
    }
    return null;
  }

  getKoProgressPercent(book: Book): number | null {
    if (book.koreaderProgress?.percentage != null) {
      return book.koreaderProgress.percentage;
    }
    return null;
  }

  getKoboProgressPercent(book: Book): number | null {
    if (book.koboProgress?.percentage != null) {
      return book.koboProgress.percentage;
    }
    return null;
  }

  getProgressCount(book: Book): number {
    let count = 0;
    if (this.getProgressPercent(book) !== null) count++;
    if (this.getKoProgressPercent(book) !== null) count++;
    if (this.getKoboProgressPercent(book) !== null) count++;
    return count;
  }

  getFileExtension(filePath?: string): string | null {
    if (!filePath) return null;
    const parts = filePath.split('.');
    if (parts.length < 2) return null;
    return parts.pop()?.toUpperCase() || null;
  }

  getUniqueAlternativeFormatTypes(book: Book): BookType[] {
    if (!book.alternativeFormats?.length) return [];
    const primaryType = book.primaryFile?.bookType;
    const uniqueTypes = new Set<BookType>();
    for (const format of book.alternativeFormats) {
      if (format.bookType && format.bookType !== primaryType) {
        uniqueTypes.add(format.bookType);
      }
    }
    return [...uniqueTypes];
  }

  getDisplayFormat(bookFile?: BookFile | null): string | null {
    if (bookFile?.extension) {
      return bookFile.extension.toUpperCase();
    }
    return this.getFileExtension(bookFile?.filePath);
  }

  getUniqueAlternativeFormats(book: Book): string[] {
    if (!book.alternativeFormats?.length) return [];
    const primaryFormat = this.getDisplayFormat(book.primaryFile);
    const uniqueFormats = new Set<string>();
    for (const format of book.alternativeFormats) {
      const formatType = this.getDisplayFormat(format);
      if (formatType && formatType !== primaryFormat) {
        uniqueFormats.add(formatType);
      }
    }
    return [...uniqueFormats];
  }

  getFileIcon(fileType: string | null): string {
    if (!fileType) return 'pi pi-file';
    switch (fileType.toLowerCase()) {
      case 'pdf':
        return 'pi pi-file-pdf';
      case 'epub':
      case 'mobi':
      case 'azw3':
        return 'pi pi-book';
      case 'cbz':
      case 'cbr':
      case 'cbx':
        return 'pi pi-image';
      case 'audiobook':
      case 'm4b':
      case 'm4a':
      case 'mp3':
      case 'opus':
        return 'pi pi-headphones';
      default:
        return 'pi pi-file';
    }
  }

  getFileTypeBgColor(fileType: string | null | undefined): string {
    if (!fileType) return 'var(--p-gray-500)';
    const type = fileType.toLowerCase();
    return `var(--book-type-${type}-color, var(--p-gray-500))`;
  }

  getStatusColor(status: string | null | undefined): TagColor {
    const normalized = status?.toUpperCase() ?? '';
    switch (normalized) {
      case 'UNREAD':
        return 'gray';
      case 'PAUSED':
        return 'zinc';
      case 'READING':
        return 'blue';
      case 'RE_READING':
        return 'indigo';
      case 'READ':
        return 'green';
      case 'PARTIALLY_READ':
        return 'yellow';
      case 'ABANDONED':
        return 'red';
      case 'WONT_READ':
        return 'pink';
      default:
        return 'gray';
    }
  }

  getProgressColor(progress: number | null | undefined): TagColor {
    if (progress == null) return 'gray';
    return 'blue';
  }

  getKoProgressColor(progress: number | null | undefined): TagColor {
    if (progress == null) return 'gray';
    return 'amber';
  }

  getKOReaderPercentage(book: Book): number | null {
    const p = book?.koreaderProgress?.percentage;
    return p != null ? Math.round(p * 10) / 10 : null;
  }

  getRatingPercent(rating: number | null | undefined): number {
    if (rating == null) return 0;
    return Math.round((rating / 5) * 100);
  }

  readStatusMenuItems = this.readStatusOptions.map(option => ({
    label: this.t.translate(option.labelKey),
    command: () => this.updateReadStatus(option.value)
  }));

  getStatusLabel(status: ReadStatus): string {
    return this.t.translate(bookReadStatusLabelKey(status) ?? BOOK_READ_STATUS_LABEL_KEYS[CLEAR_BOOK_READ_STATUS]);
  }


  formatDate(dateString: string | undefined): string {
    if (!dateString) return '';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  toggleDateFinishedEdit(book: Book): void {
    if (this.isEditingDateFinished) {
      this.isEditingDateFinished = false;
      this.editDateFinished = null;
    } else {
      this.isEditingDateFinished = true;
      this.editDateFinished = book.dateFinished ? new Date(book.dateFinished) : new Date();
    }
  }

  saveDateFinished(book: Book): void {
    if (!book) return;

    const dateToSave = this.editDateFinished ? this.editDateFinished.toISOString() : null;

    this.bookService.updateDateFinished(book.id, dateToSave).subscribe({
      next: () => {
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('metadata.viewer.toast.dateUpdatedSummary'),
          detail: this.t.translate('metadata.viewer.toast.dateUpdatedDetail'),
          life: 1500
        });
        this.isEditingDateFinished = false;
        this.editDateFinished = null;
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('metadata.viewer.toast.dateUpdateFailedSummary'),
          detail: this.t.translate('metadata.viewer.toast.dateUpdateFailedDetail'),
          life: 3000
        });
      }
    });
  }

  cancelDateFinishedEdit(): void {
    this.isEditingDateFinished = false;
    this.editDateFinished = null;
  }

  async openFileMoverDialog(bookId: number) {
    await this.bookDialogHelperService.openFileMoverDialog(new Set([bookId]));
  }

  protected readonly ResetProgressTypes = ResetProgressTypes;
  protected readonly ReadStatus = ReadStatus;

  navigatePrevious(): void {
    const prevBookId = this.bookNavigationService.previousBookId();
    if (prevBookId) {
      this.navigateToBook(prevBookId);
    }
  }

  navigateNext(): void {
    const nextBookId = this.bookNavigationService.nextBookId();
    if (nextBookId) {
      this.navigateToBook(nextBookId);
    }
  }

  protected navigateToBook(bookId: number): void {
    this.bookNavigationService.updateCurrentBook(bookId);
    if (this.metadataCenterViewMode === 'route') {
      this.router.navigate(['/book', bookId], {
        queryParams: {tab: 'view'}
      });
    } else {
      this.metadataHostService.switchBook(bookId);
    }
  }

  hasDigitalFile(book: Book): boolean {
    return !!book?.primaryFile;
  }

  hasAnyFiles(book: Book): boolean {
    return !!book?.primaryFile || (book?.alternativeFormats?.length ?? 0) > 0;
  }

  isPhysicalBook(book: Book): boolean {
    return !this.hasAnyFiles(book);
  }

  getBookCoverUrl(book: Book): string | null {
    const isAudiobook = book.primaryFile?.bookType === 'AUDIOBOOK';
    return isAudiobook
      ? this.urlHelper.getAudiobookCoverUrl(book.id, book.metadata?.audiobookCoverUpdatedOn)
      : this.urlHelper.getCoverUrl(book.id, book.metadata?.coverUpdatedOn);
  }

  // Comic metadata helpers
  isComicBook(book: Book): boolean {
    return book?.primaryFile?.bookType === 'CBX';
  }

  hasComicMetadata(book: Book): boolean {
    const comic = book?.metadata?.comicMetadata;
    if (!comic) return false;
    return !!(
      comic.issueNumber ||
      comic.volumeName ||
      comic.storyArc ||
      comic.characters?.length ||
      comic.teams?.length ||
      comic.locations?.length ||
      comic.pencillers?.length ||
      comic.inkers?.length ||
      comic.colorists?.length ||
      comic.letterers?.length ||
      comic.coverArtists?.length ||
      comic.editors?.length ||
      comic.manga ||
      comic.blackAndWhite ||
      comic.webLink ||
      comic.notes
    );
  }

  hasAnyCreators(comic: ComicMetadata): boolean {
    return !!(
      comic.pencillers?.length ||
      comic.inkers?.length ||
      comic.colorists?.length ||
      comic.letterers?.length ||
      comic.coverArtists?.length ||
      comic.editors?.length
    );
  }

  formatWebLink(url: string): string {
    if (!url) return '';
    try {
      const parsed = new URL(url);
      const path = parsed.pathname.length > 30
        ? parsed.pathname.substring(0, 30) + '...'
        : parsed.pathname;
      return parsed.hostname + path;
    } catch {
      return url.length > 50 ? url.substring(0, 50) + '...' : url;
    }
  }

  goToCharacter(character: string): void {
    this.handleMetadataClick('comic_character', character);
  }

  goToTeam(team: string): void {
    this.handleMetadataClick('comic_team', team);
  }

  goToLocation(location: string): void {
    this.handleMetadataClick('comic_location', location);
  }

  goToCreator(name: string, role: string): void {
    this.handleMetadataClick('comic_creator', `${name}:${role}`);
  }

  // Audiobook metadata helpers
  isAudiobook(book: Book): boolean {
    return book?.primaryFile?.bookType === 'AUDIOBOOK';
  }

  hasAudiobookMetadata(book: Book): boolean {
    const audio = book?.metadata?.audiobookMetadata;
    if (!audio) return false;
    return !!(
      audio.durationSeconds ||
      audio.bitrate ||
      audio.sampleRate ||
      audio.channels ||
      audio.codec ||
      audio.chapterCount ||
      book.metadata?.narrator ||
      book.metadata?.abridged != null
    );
  }

  formatDuration(seconds: number): string {
    if (!seconds) return '-';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
  }

  formatSampleRate(sampleRate: number): string {
    if (!sampleRate) return '-';
    return `${(sampleRate / 1000).toFixed(1)} kHz`;
  }

  getChannelLabel(channels: number): string {
    switch (channels) {
      case 1:
        return this.t.translate('metadata.viewer.channelMono');
      case 2:
        return this.t.translate('metadata.viewer.channelStereo');
      default:
        return this.t.translate('metadata.viewer.channelMultiple', { count: channels });
    }
  }

  goToNarrator(narrator: string): void {
    this.handleMetadataClick('narrator', narrator);
  }
}
