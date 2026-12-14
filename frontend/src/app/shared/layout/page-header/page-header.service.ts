import {computed, Service, type Signal, signal} from '@angular/core';
import {type QueryParamsHandling} from '@angular/router';
import {type TabItem} from '../../ui/tabs/app-tab-list.component';

export interface PageHeaderBreadcrumb {
  label: string;
  commands?: readonly unknown[];
  queryParamsHandling?: QueryParamsHandling;
}

export interface PageHeader {
  title?: string;
  count?: string;
  breadcrumbs?: readonly PageHeaderBreadcrumb[];
  tabs?: readonly TabItem[];
  selectedTabId?: string;
}

export interface PageHeaderTopbarBackTarget {
  label: string;
  commands: readonly unknown[];
  queryParamsHandling?: QueryParamsHandling;
}

export interface PageHeaderMobileTopbar {
  title?: string;
  backTarget?: PageHeaderTopbarBackTarget;
}

export type PageHeaderHandle = Signal<PageHeader | null>;

const EMPTY: PageHeaderHandle = signal(null);

@Service()
export class PageHeaderService {
  private readonly source = signal<PageHeaderHandle>(EMPTY);
  private readonly leadVisibleSource = signal(true);

  readonly header = computed(() => this.source()());
  readonly leadVisible = this.leadVisibleSource.asReadonly();
  readonly mobileTopbar = computed<PageHeaderMobileTopbar>(() => {
    const header = this.header();
    if (!header) return {};

    const parent = header.breadcrumbs?.at(-1);
    const backTarget = parent?.commands?.length
      ? {
          label: parent.label,
          commands: parent.commands,
          queryParamsHandling: parent.queryParamsHandling,
        }
      : undefined;

    return {title: header.title, backTarget};
  });

  registerRenderedHeader(header: PageHeaderHandle): PageHeaderHandle {
    this.source.set(header);
    this.leadVisibleSource.set(true);
    return header;
  }

  setLeadVisible(visible: boolean): void {
    this.leadVisibleSource.set(visible);
  }

  release(handle: PageHeaderHandle): void {
    if (this.source() === handle) {
      this.source.set(EMPTY);
      this.leadVisibleSource.set(true);
    }
  }
}
