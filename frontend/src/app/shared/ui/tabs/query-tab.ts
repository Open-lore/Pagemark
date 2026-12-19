import { computed, inject, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';

export interface QueryTab<T extends string> {
  readonly active: Signal<T>;
  select(tabId: string): void;
}

export function injectQueryTab<T extends string>(tabIds: () => readonly T[], fallback: T): QueryTab<T> {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const queryParamMap = toSignal(route.queryParamMap, { initialValue: route.snapshot.queryParamMap });

  return {
    active: computed(() => {
      const ids = tabIds();
      const requested = queryParamMap().get('tab');
      return ids.find((id) => id === requested) ?? ids.at(0) ?? fallback;
    }),
    select: (tabId) => {
      void router.navigate([], {
        relativeTo: route,
        queryParams: { tab: tabId },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    },
  };
}
