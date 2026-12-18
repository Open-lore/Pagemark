import {HttpErrorResponse} from '@angular/common/http';
import {Component, computed, effect, inject, signal, WritableSignal} from '@angular/core';
import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {FormsModule} from '@angular/forms';
import {Button} from '@openng/optimus-ui/button';
import {Select} from '@openng/optimus-ui/select';
import {Textarea} from '@openng/optimus-ui/textarea';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {ProgressBar} from '@openng/optimus-ui/progressbar';
import {FileUpload, FileSelectEvent} from '@openng/optimus-ui/fileupload';
import {QueryClient} from '@tanstack/angular-query';
import {BookService} from '../../service/book.service';
import {LibraryService} from '../../service/library.service';
import {Library} from '../../model/library.model';
import {BookMetadata, CreatePhysicalBookRequest} from '../../model/book.model';
import {MetadataSourceQueryService} from '../../../metadata/sources/metadata-source-query.service';
import {TranslocoDirective} from '@jsverse/transloco';
import {Tabs, TabList, Tab, TabPanels, TabPanel} from '@openng/optimus-ui/tabs';

const MAX_ISBN_COUNT = 500;
const MAX_FILE_SIZE_BYTES = 1_048_576; // 1 MB
const DELAY_BETWEEN_REQUESTS_MS = 300;
const RETRY_DELAY_MS = 2000;

export type IsbnEntryStatus = 'pending' | 'looking-up' | 'created' | 'created-no-metadata' | 'already-exists' | 'failed';

export interface IsbnEntry {
  isbn: string;
  status: IsbnEntryStatus;
  title?: string;
  error?: string;
}

export interface SkippedEntry {
  value: string;
  reason: string;
}

type ImportPhase = 'upload' | 'processing' | 'summary';

@Component({
  selector: 'app-bulk-isbn-import-dialog',
  standalone: true,
  templateUrl: './bulk-isbn-import-dialog.component.html',
  imports: [
    FormsModule,
    Button,
    Select,
    Textarea,
    Tooltip,
    ProgressBar,
    FileUpload,
    TranslocoDirective,
    Tabs,
    TabList,
    Tab,
    TabPanels,
    TabPanel,
  ],
  styleUrl: './bulk-isbn-import-dialog.component.scss',
})
export class BulkIsbnImportDialogComponent {
  private readonly dynamicDialogRef = inject(DynamicDialogRef);
  private readonly dialogConfig = inject(DynamicDialogConfig);
  private readonly bookService = inject(BookService);
  private readonly queryClient = inject(QueryClient);
  private readonly sources = inject(MetadataSourceQueryService);
  private readonly libraryService = inject(LibraryService);

  selectedLibraryId: number | null = null;

  readonly phase: WritableSignal<ImportPhase> = signal('upload');
  pasteText = '';
  readonly entries: WritableSignal<IsbnEntry[]> = signal([]);
  readonly skipped: WritableSignal<SkippedEntry[]> = signal([]);
  readonly duplicatesRemoved = signal(0);
  showSkipped = false;

  readonly processedCount = signal(0);
  readonly createdCount = signal(0);
  readonly noMetadataCount = signal(0);
  readonly alreadyExistsCount = signal(0);
  readonly failedCount = signal(0);
  cancelled = false;

  readonly parseError = signal('');
  readonly maxIsbnCount = MAX_ISBN_COUNT;

  constructor() {
    effect(() => {
      const libraries = this.libraries;
      if (libraries.length === 0) {
        return;
      }

      if (this.dialogConfig.data?.libraryId) {
        this.selectedLibraryId = this.dialogConfig.data.libraryId;
        return;
      }

      if (this.selectedLibraryId == null && libraries[0].id !== undefined) {
        this.selectedLibraryId = libraries[0].id;
      }
    });
  }

  get libraries(): Library[] {
    return this.libraryService.libraries();
  }

  onFileSelect(event: FileSelectEvent): void {
    const file = event.files?.[0];
    if (!file) return;

    if (file.size > MAX_FILE_SIZE_BYTES) {
      this.parseError.set('fileTooLarge');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = reader.result as string;
      this.parseContent(content, file.name);
    };
    reader.readAsText(file, 'UTF-8');
  }

  parsePastedText(): void {
    if (!this.pasteText.trim()) return;
    this.parseContent(this.pasteText, 'paste');
  }

  clearParsed(): void {
    this.entries.set([]);
    this.skipped.set([]);
    this.duplicatesRemoved.set(0);
    this.parseError.set('');
    this.pasteText = '';
  }

  canStartImport(): boolean {
    return this.phase() === 'upload' && this.entries().length > 0 && !!this.selectedLibraryId;
  }

  async startImport(): Promise<void> {
    if (!this.canStartImport()) return;

    this.phase.set('processing');
    this.processedCount.set(0);
    this.createdCount.set(0);
    this.noMetadataCount.set(0);
    this.alreadyExistsCount.set(0);
    this.failedCount.set(0);
    this.cancelled = false;

    const updateEntry = (index: number, value: Partial<IsbnEntry>) => {
      this.entries.update((e) => {
        e[index] = {
          ...e[index],
          ...value
        }

        return [...e];
      });
    };

    for (let i = 0; i < this.entries().length; i++) {
      if (this.cancelled) break;

      if (i > 0) {
        await this.delay(DELAY_BETWEEN_REQUESTS_MS);
      }

      if (this.cancelled) break;

      const { isbn } = this.entries()[i];

      updateEntry(i, { status: 'looking-up' })

      try {
        const metadata = await this.lookupIsbn(isbn);
        if (this.cancelled) break;

        const request: CreatePhysicalBookRequest = {
          libraryId: this.selectedLibraryId!,
          isbn: isbn,
          title: metadata?.title || undefined,
          authors: metadata?.authors?.length ? [...metadata.authors] : undefined,
          description: metadata?.description || undefined,
          publisher: metadata?.publisher || undefined,
          publishedDate: metadata?.publishedDate || undefined,
          language: metadata?.language || undefined,
          pageCount: metadata?.pageCount ?? undefined,
          categories: metadata?.categories?.length ? [...metadata.categories] : undefined,
          thumbnailUrl: metadata?.thumbnailUrl || undefined,
        };

        await this.createBook(request);

        if (metadata !== null) {
          updateEntry(i, { status: 'created', title: metadata.title })
          this.createdCount.update(v => v + 1);
        } else {
          updateEntry(i, { status: 'created-no-metadata' })
          this.noMetadataCount.update(v => v + 1);
        }
      } catch (err: unknown) {
        if (err instanceof HttpErrorResponse && err.status === 409) {
          updateEntry(i, { status: 'already-exists' })
          this.alreadyExistsCount.update(v => v + 1);
        } else {
          updateEntry(i, { status: 'failed', error: err instanceof Error ? err.message : 'Unknown error' })
          this.failedCount.update(v => v + 1);
        }
      }

      this.processedCount.update(v => v + 1);
    }

    this.phase.set('summary');
  }

  cancelImport(): void {
    this.cancelled = true;
  }

  close(): void {
    this.dynamicDialogRef.close();
  }

  readonly progressPercent = computed(
    () => this.entries().length > 0 ? Math.round((this.processedCount() / this.entries().length) * 100) : 0
  );

  get selectedLibraryName(): string {
    return this.libraries.find(l => l.id === this.selectedLibraryId)?.name ?? '';
  }

  private parseContent(content: string, source: string): void {
    this.parseError.set('');
    this.skipped.set([]);
    this.duplicatesRemoved.set(0);

    // Strip BOM
    const cleaned = content.replace(/^\uFEFF/, '');
    const lines = cleaned.split(/\r?\n|\r/);

    let isbns: string[];
    const extension = source.split('.').pop()?.toLowerCase();

    if (extension === 'csv' || extension === 'tsv') {
      isbns = this.parseCsvLines(lines, extension === 'tsv' ? '\t' : undefined);
    } else if (source === 'paste') {
      // Pasted text: split by newlines, commas, semicolons, or spaces
      const tokens = cleaned.split(/[\n\r,;\s]+/);
      isbns = tokens.map(t => t.trim()).filter(t => t.length > 0);
    } else {
      // Plain text: one per line
      isbns = lines.map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('#'));
    }

    const validEntries: IsbnEntry[] = [];
    const seen = new Set<string>();

    for (const raw of isbns) {
      const normalized = this.normalizeIsbn(raw);

      if (!this.isValidIsbn(normalized)) {
        this.skipped.update(s => [...s, {value: raw, reason: 'invalid'}]);
        continue;
      }

      if (seen.has(normalized)) {
        this.duplicatesRemoved.update(v => v + 1);
        continue;
      }

      seen.add(normalized);
      validEntries.push({isbn: normalized, status: 'pending'});
    }

    if (validEntries.length > MAX_ISBN_COUNT) {
      this.parseError.set('tooMany');
      this.entries.set(validEntries.slice(0, MAX_ISBN_COUNT));
    } else {
      this.entries.set(validEntries);
    }

    if (this.entries().length === 0 && this.skipped().length === 0) {
      this.parseError.set('empty');
    }
  }

  private parseCsvLines(lines: string[], delimiter?: string): string[] {
    if (lines.length === 0) return [];

    // Auto-detect delimiter if not provided
    if (!delimiter) {
      const firstLine = lines[0];
      if (firstLine.includes('\t')) delimiter = '\t';
      else if (firstLine.includes(';')) delimiter = ';';
      else delimiter = ',';
    }

    const headerFields = lines[0].split(delimiter).map(f => f.trim().replace(/^["']|["']$/g, '').toLowerCase());
    let isbnColIndex = headerFields.findIndex(h => h === 'isbn' || h === 'isbn13' || h === 'isbn10');

    let startLine: number;
    if (isbnColIndex >= 0) {
      startLine = 1; // skip header
    } else {
      isbnColIndex = 0; // assume first column
      startLine = 0;
    }

    const result: string[] = [];
    for (let i = startLine; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const fields = line.split(delimiter);
      if (fields.length > isbnColIndex) {
        const value = fields[isbnColIndex].trim().replace(/^["']|["']$/g, '');
        if (value) result.push(value);
      }
    }
    return result;
  }

  private normalizeIsbn(raw: string): string {
    // Strip hyphens, spaces, surrounding whitespace; preserve trailing X
    return raw.trim().replace(/[-\s]/g, '').toUpperCase();
  }

  private isValidIsbn(isbn: string): boolean {
    if (/^\d{10}$/.test(isbn) || /^\d{9}X$/.test(isbn)) return true;
    if (/^\d{13}$/.test(isbn) && (isbn.startsWith('978') || isbn.startsWith('979'))) return true;
    return false;
  }

  private async lookupIsbn(isbn: string): Promise<BookMetadata | null> {
    try {
      return await this.queryClient.query(this.sources.isbnLookup(isbn));
    } catch (err: unknown) {
      if (!(err instanceof HttpErrorResponse) || err.status !== 429) {
        return null;
      }
    }

    await this.delay(RETRY_DELAY_MS);
    try {
      return await this.queryClient.query(this.sources.isbnLookup(isbn));
    } catch {
      return null;
    }
  }

  private createBook(request: CreatePhysicalBookRequest): Promise<void> {
    return new Promise((resolve, reject) => {
      this.bookService.createPhysicalBook(request).subscribe({
        next: () => resolve(),
        error: err => reject(err),
      });
    });
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
