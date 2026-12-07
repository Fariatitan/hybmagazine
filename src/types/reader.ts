export type ReadingEnvironment = 'atelier' | 'gallery' | 'lamp';

export type SpreadMode = 'double' | 'single';

export type DrawerTab = 'thumbnails' | 'bookmarks' | 'search' | 'library' | 'settings' | null;

export interface OutlineItem {
  title: string;
  pageNumber: number; // 1-indexed
  level: number;
}

export interface SearchResult {
  pageNumber: number; // 1-indexed
  snippet: string;
  matchCount: number;
}

export interface PageBookmark {
  pageNumber: number; // 1-indexed
  note: string;
  createdAt: number;
}

export interface LibraryDocument {
  id: string;
  title: string;
  subtitle?: string;
  sourceType: 'builtin' | 'local';
  url?: string;
  fileData?: ArrayBuffer;
  fileName: string;
  fileSize?: number;
  pageCount?: number;
  coverThumbUrl?: string;
  addedAt: number;
}

export interface ReaderSettings {
  environment: ReadingEnvironment;
  soundEnabled: boolean;
  paperTexture: boolean;
  warmFilter: boolean;
  showCover: boolean;
  flipSpeed: number; // ms (550 fast, 850 natural, 1150 cinematic)
  autoPlayInterval: number; // seconds
}

export interface StoredDocState {
  lastPage: number; // 1-indexed
  bookmarks: PageBookmark[];
}
