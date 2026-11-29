import { IconType } from '../../icons/icon-selection';
import type {BookBrowseScope} from '../../../features/book/browse/book-browse-scope';
import type {LibraryShelfMenuTarget} from './library-shelf-menu-target.model';

export interface NavItem {
  id: string;
  label: string;
  icon?: string;
  iconType?: IconType;
  routerLink?: string[];
  queryParams?: Record<string, string>;
  action?: () => void;
}

/** A clickable row inside a sidebar section. */
export interface SidebarLeaf extends NavItem {
  menuTarget?: LibraryShelfMenuTarget;
  bookScope?: BookBrowseScope | null;
  bookCount?: number;
  unhealthy?: boolean;
  pinned?: boolean;
}

/** A heading that groups leaves in the sidebar. */
export interface SidebarSection {
  id: string;
  label?: string;
  create?: NavItem;
  items: SidebarLeaf[];
}
