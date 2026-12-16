import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {Router} from '@angular/router';
import {TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {ConfirmationService} from '@openng/optimus-ui/api';
import {
  LucideBookOpen,
  LucidePlay,
  LucideSquareArrowUpRightExit,
  type LucideIconData,
} from '@lucide/angular';
import {injectMutation, injectQuery} from '@tanstack/angular-query';
import {API_CONFIG} from '../../../../core/config/api-config';

import {AppMenuComponent, type ContextMenuRequest} from '../../../../shared/ui/menu/app-menu.component';
import {AppMenuCheckboxComponent} from '../../../../shared/ui/menu/app-menu-checkbox.component';
import {AppMenuItemComponent} from '../../../../shared/ui/menu/app-menu-item.component';
import {AppMenuRadioGroupComponent} from '../../../../shared/ui/menu/app-menu-radio-group.component';
import {AppMenuRadioComponent} from '../../../../shared/ui/menu/app-menu-radio.component';
import {AppMenuSeparatorComponent} from '../../../../shared/ui/menu/app-menu-separator.component';
import {
  ShelfMembershipMenuComponent,
  type ShelfMembershipItem,
} from '../../../../shared/components/shelf-menu/shelf-membership-menu.component';
import {UserService} from '../../../settings/user-management/user.service';
import {MetadataSourceCommandService} from '../../../metadata/sources/metadata-source-command.service';
import {BookCommandService} from '../../data/book-command.service';
import {ShelfCommandService} from '../../../shelf/data/shelf-command.service';
import {
  injectPendingBookShelfMembership,
  overlayShelfIds,
} from '../../data/book-command-pending-state';
import {type BookProgressSource} from '../../data/book-command.models';
import {
  bookActionPermissions,
  bookCoverTargets,
  bookProgressPercentage,
  bookReadAction,
  type BookReadAction,
} from '../../data/book-actions';
import {
  BOOK_READ_STATUS_LABEL_KEYS,
  BOOK_READ_STATUS_TARGETS,
  CLEAR_BOOK_READ_STATUS,
  type BookReadStatusTarget,
} from '../../data/book-values';
import {
  type BookDetail,
  type BookFileResponse,
  type BookSummary,
  type BookReadStatus,
} from '../../data/book-response.models';
import {ShelfQueryService} from '../../../shelf/data/shelf-query.service';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {legacyBookCachePatches, withLegacyBookCache} from '../../service/book-command-legacy-adapter';
import {BookDialogHelperService} from '../../service/book-dialog-helper.service';
import {FileDownloadService} from '../../../../shared/service/file-download.service';
import {BookNavigationService, isPeekableBookType} from '../../service/book-navigation.service';
import {
  bookFileLabelParts,
  type BookFileLabelParts,
} from './book-menu-file-label';

const LARGE_EMAIL_FILE_KB = 25 * 1024;
const BOOKS_API_URL = `${API_CONFIG.BASE_URL}/api/v1/books`;
const BOOK_MENU_READ_ACTION_LABEL_KEYS: Readonly<Record<BookReadAction, string>> = {
  read: 'book.readAction.read.long',
  continueReading: 'book.readAction.continueReading.long',
  play: 'book.readAction.play.long',
  continueListening: 'book.readAction.continueListening.long',
};

@Component({
  selector: 'app-book-menu',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {class: 'contents'},
  imports: [
    NgTemplateOutlet,
    TranslocoPipe,
    AppMenuComponent,
    AppMenuCheckboxComponent,
    AppMenuItemComponent,
    AppMenuRadioGroupComponent,
    AppMenuRadioComponent,
    AppMenuSeparatorComponent,
    ShelfMembershipMenuComponent,
  ],
  templateUrl: './book-menu.component.html',
})
export class BookMenuComponent {
  private readonly userService = inject(UserService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly fileDownload = inject(FileDownloadService);
  private readonly bookNavigation = inject(BookNavigationService);
  private readonly dialogHelper = inject(BookDialogHelperService);
  private readonly metadataSourceCommands = inject(MetadataSourceCommandService);
  private readonly bookCommands = inject(BookCommandService);
  private readonly shelfCommands = inject(ShelfCommandService);
  private readonly shelfQuery = inject(ShelfQueryService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  readonly books = input<readonly BookSummary[]>([]);
  readonly openInNewTab = input(false, {transform: booleanAttribute});

  readonly deleted = output<readonly number[]>();

  private readonly rootMenu = viewChild.required(AppMenuComponent);
  private readonly bookSnapshot = signal<BookSummary | null>(null);
  private readonly fileSnapshot = signal<BookFileResponse | undefined>(undefined);
  private readonly openMenuBookId = signal<number | null>(null);
  readonly openBookId = this.openMenuBookId.asReadonly();

  private readonly shelvesQuery = injectQuery(() => this.shelfQuery.shelves());
  private readonly pendingShelfMembership = injectPendingBookShelfMembership();

  private readonly shelfMembershipMutation = injectMutation(() => {
    const options = withLegacyBookCache(
      this.shelfCommands.updateMembership(), legacyBookCachePatches.shelfMembership);
    return {
      ...options,
      onSuccess: async (data, variables, onMutateResult, context) => {
        await options.onSuccess?.(data, variables, onMutateResult, context);
        this.updateShelfSnapshot(data);
      },
    } satisfies typeof options;
  });
  private readonly readStatusMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setReadStatus(), legacyBookCachePatches.readStatus));
  private readonly refreshMetadataMutation = injectMutation(() => this.metadataSourceCommands.refreshMetadata());
  private readonly deleteBooksMutation = injectMutation(() => {
    const options = withLegacyBookCache(
      this.bookCommands.deleteBooks(), legacyBookCachePatches.deleteBooks);
    return {
      ...options,
      onSuccess: async (data, variables, onMutateResult, context) => {
        await options.onSuccess?.(data, variables, onMutateResult, context);
        this.deleted.emit(data.removedBookIds);
      },
    } satisfies typeof options;
  });
  private readonly deleteAdditionalFileMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.deleteAdditionalFile(), legacyBookCachePatches.deleteAdditionalFile));
  private readonly quickSendMutation = injectMutation(() => this.bookCommands.quickSend());
  private readonly metadataLocksMutation = injectMutation(() => {
    const options = withLegacyBookCache(
      this.bookCommands.setAllMetadataLocks(), legacyBookCachePatches.metadataAllLocks);
    return {
      ...options,
      onError: async (error, variables, onMutateResult, context) => {
        await options.onError?.(error, variables, onMutateResult, context);
        this.metadataLocked.set(this.book()?.metadata?.allMetadataLocked ?? false);
      },
    } satisfies typeof options;
  });
  private readonly resetProgressMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.resetProgress(), legacyBookCachePatches.resetProgress));
  private readonly regenerateCoverMutation = injectMutation(() => this.bookCommands.regenerateCover());
  private readonly generateCoverMutation = injectMutation(() => this.bookCommands.generateCover());

  protected readonly readStatusTargets = BOOK_READ_STATUS_TARGETS;
  protected readonly clearReadStatus = CLEAR_BOOK_READ_STATUS;
  protected readonly clearReadStatusLabelKey = BOOK_READ_STATUS_LABEL_KEYS[CLEAR_BOOK_READ_STATUS];

  protected readonly book = computed<BookSummary | null>(() => {
    const snapshot = this.bookSnapshot();
    if (!snapshot) {
      return null;
    }
    return this.books().find(book => book.id === snapshot.id) ?? snapshot;
  });
  protected readonly actionPermissions = computed(() =>
    bookActionPermissions(this.userService.currentUser()?.permissions));
  protected readonly shelves = computed<ShelfMembershipItem[]>(() => {
    const book = this.book();
    if (!book) {
      return [];
    }
    const onShelfIds = overlayShelfIds(book, this.pendingShelfMembership().get(book.id));
    const currentUserId = this.userService.currentUser()?.id;
    return (this.shelvesQuery.data() ?? [])
      .filter(shelf => shelf.userId === currentUserId)
      .map(shelf => ({id: shelf.id, name: shelf.name, checked: onShelfIds.has(shelf.id)}));
  });
  private readonly shownFile = computed(() => this.fileSnapshot() ?? this.book()?.primaryFile);
  protected readonly readable = computed(() => this.shownFile() != null);
  private readonly readAction = computed(() => {
    const book = this.book();
    return book ? bookReadAction(book, this.shownFile()) : null;
  });
  protected readonly peekable = computed(() => {
    const bookType = this.shownFile()?.bookType;
    return isPeekableBookType(bookType);
  });
  protected readonly readLabelKey = computed(() => {
    const action = this.readAction();
    return action ? BOOK_MENU_READ_ACTION_LABEL_KEYS[action] : null;
  });
  protected readonly readProgress = computed(() => {
    const book = this.book();
    const action = this.readAction();
    if (!book || (action !== 'continueReading' && action !== 'continueListening')) {
      return '';
    }
    return `${Math.max(1, Math.round(bookProgressPercentage(book, this.shownFile()) ?? 0))}%`;
  });
  protected readonly readIcon = computed<LucideIconData | undefined>(() => {
    switch (this.readAction()) {
      case 'read':
        return LucideBookOpen.icon;
      case 'play':
        return LucidePlay.icon;
      case 'continueReading':
      case 'continueListening':
      case null:
        return undefined;
    }
  });
  protected readonly newTabIcon: LucideIconData = LucideSquareArrowUpRightExit.icon;
  protected readonly digital = computed(() => {
    const book = this.book();
    return book != null
      && (book.primaryFile != null || (book.alternativeFormats ?? []).length > 0);
  });
  protected readonly quickSendAvailable = computed(() => this.book()?.primaryFile != null);
  protected readonly additionalFiles = computed(() => {
    const book = this.book();
    return book
      ? [...(book.alternativeFormats ?? []), ...(book.supplementaryFiles ?? [])]
      : [];
  });
  protected readonly canOrganizeFile = computed(() =>
    this.actionPermissions().canOrganizeFiles
      && this.appSettingsService.appSettings()?.diskType === 'LOCAL');
  protected readonly hasMetadataActions = computed(() => {
    const permissions = this.actionPermissions();
    return permissions.canEditMetadata || permissions.canLockUnlockMetadata;
  });
  protected readonly metadataLocked = linkedSignal(
    () => this.book()?.metadata?.allMetadataLocked ?? false,
  );
  protected readonly metadataLockPending = computed(() => this.metadataLocksMutation.isPending());

  openFor(book: BookSummary, request: ContextMenuRequest, file?: BookFileResponse): void {
    if (!request.contextmenu && this.openMenuBookId() === book.id) {
      this.rootMenu().close();
      return;
    }
    this.bookSnapshot.set(book);
    this.fileSnapshot.set(file);
    this.openMenuBookId.set(book.id);
    this.rootMenu().openFrom(request);
  }

  close(): void {
    this.rootMenu().close();
  }

  protected statusLabelKey(status: BookReadStatusTarget): string {
    return BOOK_READ_STATUS_LABEL_KEYS[status];
  }

  protected fileLabelParts(file: BookFileResponse): BookFileLabelParts {
    return bookFileLabelParts(file);
  }

  protected clearOpenBook(): void {
    this.openMenuBookId.set(null);
  }

  protected onRead(): void {
    this.bookNavigation.readBook(this.book()!, {bookType: this.shownFile()?.bookType});
  }

  protected onReadIncognito(): void {
    const book = this.book();
    if (!book) return;
    this.bookNavigation.readBook(book, {bookType: this.shownFile()?.bookType, peek: true});
  }

  protected onToggleShelf(shelfId: number, checked: boolean): void {
    this.shelfMembershipMutation.mutate({
      bookIds: [this.book()!.id],
      assignShelfIds: checked ? [shelfId] : [],
      unassignShelfIds: checked ? [] : [shelfId],
    });
  }

  protected onRemoveFromAllShelves(): void {
    const shelfIds = this.shelves().filter(shelf => shelf.checked).map(shelf => shelf.id);
    if (shelfIds.length === 0) {
      return;
    }
    this.shelfMembershipMutation.mutate({
      bookIds: [this.book()!.id],
      assignShelfIds: [],
      unassignShelfIds: shelfIds,
    });
  }

  protected onCreateShelf(): void {
    void this.dialogHelper.openShelfCreatorDialog();
  }

  protected onSetReadStatus(status: BookReadStatus): void {
    this.readStatusMutation.mutate({bookIds: [this.book()!.id], status});
  }

  protected onResetProgress(source: BookProgressSource): void {
    this.resetProgressMutation.mutate({bookIds: [this.book()!.id], source});
  }

  protected onOrganizeFile(): void {
    void this.dialogHelper.openFileMoverDialog(new Set([this.book()!.id]));
  }

  protected onSearchMetadata(): void {
    this.router.navigate(['/book', this.book()!.id], {queryParams: {tab: 'match'}});
  }

  protected onFetchMetadata(): void {
    this.refreshMetadataMutation.mutate({refreshType: 'BOOKS', bookIds: [this.book()!.id]});
  }

  protected onFetchMetadataWithOptions(): void {
    void this.dialogHelper.openMetadataRefreshDialog(new Set([this.book()!.id]));
  }

  protected onEditMetadata(): void {
    this.router.navigate(['/book', this.book()!.id], {queryParams: {tab: 'edit'}});
  }

  protected onChangeCovers(kind: 'regenerate' | 'generate'): void {
    const book = this.book()!;
    const mutation = kind === 'regenerate' ? this.regenerateCoverMutation : this.generateCoverMutation;
    for (const target of bookCoverTargets(book, kind)) {
      mutation.mutate({bookId: book.id, target});
    }
  }

  protected onMetadataLockChange(locked: boolean): void {
    this.metadataLocksMutation.mutate({bookIds: [this.book()!.id], locked});
  }

  protected onDownload(): void {
    const book = this.book()!;
    this.fileDownload.downloadFile(
      `${BOOKS_API_URL}/${book.id}/download`,
      book.primaryFile?.fileName ?? 'book',
    );
  }

  protected onDownloadFile(file: BookFileResponse): void {
    this.fileDownload.downloadFile(
      `${BOOKS_API_URL}/${this.book()!.id}/files/${file.id}/download`,
      file.fileName ?? 'file',
    );
  }

  protected onQuickSend(): void {
    const book = this.book()!;
    if ((book.primaryFile?.fileSizeKb ?? 0) <= LARGE_EMAIL_FILE_KB) {
      this.quickSend(book.id);
      return;
    }
    this.confirmationService.confirm({
      message: this.transloco.translate('book.menu.confirm.largeFileMessage'),
      header: this.transloco.translate('book.menu.confirm.largeFileHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: this.transloco.translate('book.menu.confirm.sendAnyway'),
      rejectLabel: this.transloco.translate('common.cancel'),
      acceptButtonProps: {severity: 'warn'},
      rejectButtonProps: {severity: 'secondary'},
      accept: () => this.quickSend(book.id),
    });
  }

  protected onCustomSend(): void {
    void this.dialogHelper.openCustomSendDialog(this.book()!);
  }

  protected onDeleteRequested(): void {
    const book = this.book()!;
    this.confirmationService.confirm({
      message: this.transloco.translate('book.menu.confirm.deleteBookMessage', {title: book.metadata?.title}),
      header: this.transloco.translate('book.menu.confirm.deleteBookHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptIcon: 'pi pi-trash',
      rejectIcon: 'pi pi-times',
      acceptLabel: this.transloco.translate('common.delete'),
      rejectLabel: this.transloco.translate('common.cancel'),
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-outlined',
      accept: () => this.deleteBooksMutation.mutate({bookIds: [book.id]}),
    });
  }

  protected onDeleteFileRequested(file: BookFileResponse): void {
    const book = this.book()!;
    const fileName = file.fileName ?? '';
    this.confirmationService.confirm({
      message: this.transloco.translate('book.menu.confirm.deleteFileMessage', {fileName}),
      header: this.transloco.translate('book.menu.confirm.deleteFileHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptIcon: 'pi pi-trash',
      rejectIcon: 'pi pi-times',
      acceptLabel: this.transloco.translate('common.delete'),
      rejectLabel: this.transloco.translate('common.cancel'),
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-outlined',
      accept: () => this.deleteAdditionalFileMutation.mutate({bookId: book.id, fileId: file.id}),
    });
  }

  private quickSend(bookId: number): void {
    this.quickSendMutation.mutate({bookId});
  }

  private updateShelfSnapshot(books: readonly BookDetail[]): void {
    const snapshot = this.bookSnapshot();
    const updated = books.find(book => book.id === snapshot?.id);
    if (snapshot && updated) {
      this.bookSnapshot.set({...snapshot, shelves: updated.shelves});
    }
  }
}
