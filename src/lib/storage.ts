import type { LibraryDocument, ReaderSettings, StoredDocState } from '../types/reader';

const SETTINGS_KEY = 'folio_reader_settings_v1';
const DOC_STATE_PREFIX = 'folio_doc_state_v1_';

export const DEFAULT_HYB_DOCUMENT: LibraryDocument = {
  id: 'builtin-revista-hyb-002',
  title: 'Revista HYB — Edição 002',
  subtitle: 'Late Night Tales · Memórias Visuais',
  sourceType: 'builtin',
  url: `${import.meta.env.BASE_URL}assets/aistudio/REVISTA_HYB_EDICAO_002_LATE_NIGHT_TALES_3afcab99.pdf`,
  fileName: 'REVISTA_HYB_EDICAO_002_LATE_NIGHT_TALES.pdf',
  addedAt: 0,
};

export const DEFAULT_SETTINGS: ReaderSettings = {
  environment: 'atelier',
  soundEnabled: true,
  paperTexture: true,
  warmFilter: false,
  showCover: true,
  flipSpeed: 820,
  autoPlayInterval: 6,
};

export function loadSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ReaderSettings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadDocState(docId: string): StoredDocState {
  try {
    const raw = localStorage.getItem(`${DOC_STATE_PREFIX}${docId}`);
    if (!raw) return { lastPage: 1, bookmarks: [] };
    const parsed = JSON.parse(raw) as Partial<StoredDocState>;
    return {
      lastPage: typeof parsed.lastPage === 'number' && parsed.lastPage >= 1 ? parsed.lastPage : 1,
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
    };
  } catch {
    return { lastPage: 1, bookmarks: [] };
  }
}

export function saveDocState(docId: string, state: StoredDocState): void {
  try {
    localStorage.setItem(`${DOC_STATE_PREFIX}${docId}`, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function createDocumentId(fileName: string, fileSize: number): string {
  const clean = fileName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48);
  return `local-${clean}-${fileSize}`;
}

export function formatDocumentTitle(fileName: string): string {
  return fileName
    .replace(/\.pdf$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
