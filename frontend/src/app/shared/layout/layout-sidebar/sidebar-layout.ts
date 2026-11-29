import { isKoboShelf, type ShelfSystemKey } from '../../../features/book/model/shelf.model';
import { SidebarLeaf, SidebarSection } from '../navigation/nav-item.model';

export const SIDEBAR_GROUP_SORTS = ['nameAsc', 'nameDesc', 'creationAsc', 'creationDesc', 'manual'] as const;

export type SidebarGroupSort = (typeof SIDEBAR_GROUP_SORTS)[number];

interface SidebarGroupLayout {
  sort?: SidebarGroupSort | null;
  order: string[];
  hidden: string[];
}

export type SidebarLayout = Partial<Record<string, SidebarGroupLayout>>;

export interface SidebarNavLeaf extends SidebarLeaf {
  hidden: boolean;
}

export interface SidebarNavSection extends Omit<SidebarSection, 'items'> {
  items: SidebarNavLeaf[];
  more: SidebarNavLeaf[];
  sort: SidebarGroupSort;
}

interface SortableSidebarItem {
  readonly id: string;
  readonly label: string;
  readonly pinned?: boolean;
}

function orderSectionItems<T extends SortableSidebarItem>(items: readonly T[], savedOrder: readonly string[]): T[] {
  const remaining = new Map(items.map((item) => [item.id, item]));
  const ordered: T[] = [];
  for (const id of savedOrder) {
    const item = remaining.get(id);
    if (item) {
      ordered.push(item);
      remaining.delete(id);
    }
  }
  return [...ordered, ...remaining.values()];
}

function sortSectionItems<T extends SortableSidebarItem>(
  items: readonly T[],
  sort: SidebarGroupSort,
  savedOrder: readonly string[],
): T[] {
  if (sort === 'manual') {
    return orderSectionItems(items, savedOrder);
  }
  const rest = items.filter((item) => !item.pinned);
  if (sort === 'nameAsc' || sort === 'nameDesc') {
    rest.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }
  if (sort === 'nameDesc' || sort === 'creationDesc') {
    rest.reverse();
  }
  return [...items.filter((item) => item.pinned), ...rest];
}

export function orderShelvesBySidebarLayout<
  T extends { id?: number | null; name: string; icon?: string | null; systemKey?: ShelfSystemKey | null },
>(
  shelves: readonly T[],
  layout: SidebarLayout | undefined,
): T[] {
  const group = layout?.['shelf'];
  const sort = group?.sort ?? 'creationAsc';
  const wrapped = [...shelves]
    .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
    .map((shelf) => ({
      id: `shelf:${shelf.id}`,
      label: shelf.name,
      pinned: isKoboShelf(shelf),
      shelf,
    }));
  return sortSectionItems(wrapped, sort, group?.order ?? []).map((entry) => entry.shelf);
}

export function arrangeSidebarSections(
  sections: readonly SidebarSection[],
  layout: SidebarLayout,
  editing: boolean,
): SidebarNavSection[] {
  return sections
    .map((section): SidebarNavSection => {
      const group = layout[section.id];
      const sort = group?.sort ?? 'creationAsc';
      const hiddenIds = new Set(group?.hidden);
      const items = sortSectionItems(section.items, sort, group?.order ?? [])
        .map((item) => ({ ...item, hidden: hiddenIds.has(item.id) }));
      return {
        ...section,
        sort,
        create: editing ? undefined : section.create,
        items: editing ? items : items.filter((item) => !item.hidden),
        more: editing || section.label === undefined ? [] : items.filter((item) => item.hidden),
      };
    })
    .filter((section) => section.items.length > 0 || section.more.length > 0 || section.create !== undefined);
}

function withGroup(
  layout: SidebarLayout,
  groupId: string,
  change: (group: SidebarGroupLayout) => SidebarGroupLayout,
): SidebarLayout {
  return { ...layout, [groupId]: change(layout[groupId] ?? { order: [], hidden: [] }) };
}

export function setSidebarGroupSort(
  layout: SidebarLayout,
  groupId: string,
  sort: SidebarGroupSort,
  shownOrder: string[],
): SidebarLayout {
  return withGroup(layout, groupId, (group) => ({
    ...group,
    sort,
    order: sort === 'manual' ? shownOrder : [],
  }));
}

export function toggleSidebarItemHidden(
  layout: SidebarLayout,
  groupId: string,
  itemId: string,
): SidebarLayout {
  return withGroup(layout, groupId, (group) => ({
    ...group,
    hidden: group.hidden.includes(itemId)
      ? group.hidden.filter((id) => id !== itemId)
      : [...group.hidden, itemId],
  }));
}
