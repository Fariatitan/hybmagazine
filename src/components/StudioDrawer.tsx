import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  FileUp,
  Play,
  Pause,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { PdfDocumentHandle } from '../lib/pdfEngine';
import type {
  DrawerTab,
  LibraryDocument,
  OutlineItem,
  PageBookmark,
  ReaderSettings,
  ReadingEnvironment,
  SearchResult,
} from '../types/reader';

interface StudioDrawerProps {
  activeTab: DrawerTab;
  onClose: () => void;
  pdfHandle: PdfDocumentHandle | null;
  currentPage: number;
  onJumpToPage: (page: number) => void;
  outline: OutlineItem[];
  bookmarks: PageBookmark[];
  onToggleBookmark: (page: number) => void;
  onUpdateBookmarkNote: (page: number, note: string) => void;
  library: LibraryDocument[];
  activeDocId: string;
  onSelectDocument: (doc: LibraryDocument) => void;
  onUploadFile: (file: File) => void;
  settings: ReaderSettings;
  onUpdateSettings: (partial: Partial<ReaderSettings>) => void;
  isAutoPlaying: boolean;
  onToggleAutoPlay: () => void;
}

interface ThumbnailTileProps {
  pageNumber: number;
  pdfHandle: PdfDocumentHandle;
  isActive: boolean;
  isBookmarked: boolean;
  isLight: boolean;
  onClick: () => void;
}

function ThumbnailTile({
  pageNumber,
  pdfHandle,
  isActive,
  isBookmarked,
  isLight,
  onClick,
}: ThumbnailTileProps) {
  const tileRef = useRef<HTMLButtonElement | null>(null);
  const [thumbUrl, setThumbUrl] = useState<string>('');

  useEffect(() => {
    const el = tileRef.current;
    if (!el) return;
    let active = true;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void pdfHandle.renderThumbnail(pageNumber).then((url) => {
            if (active && url) setThumbUrl(url);
          });
        }
      },
      { rootMargin: '180px' }
    );
    observer.observe(el);

    return () => {
      active = false;
      observer.disconnect();
    };
  }, [pdfHandle, pageNumber]);

  const aspect = pdfHandle.aspectRatio || 0.7;

  return (
    <button
      ref={tileRef}
      type="button"
      onClick={onClick}
      className={`group relative flex flex-col items-center gap-2 p-2 rounded-md text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B62] cursor-pointer ${
        isActive
          ? isLight
            ? 'bg-stone-300/70'
            : 'bg-white/[0.08]'
          : isLight
            ? 'hover:bg-stone-200/70'
            : 'hover:bg-white/[0.04]'
      }`}
    >
      <div
        className={`relative w-full overflow-hidden rounded-[2px] border transition-all ${
          isActive
            ? 'border-[#C89B62] shadow-md'
            : isLight
              ? 'border-stone-300/80 group-hover:border-stone-400'
              : 'border-white/10 group-hover:border-white/25'
        }`}
        style={{
          aspectRatio: `${aspect}`,
          backgroundColor: isLight ? '#E7E2D8' : '#1E1D1B',
        }}
      >
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={`Miniatura da página ${pageNumber}`}
            className="w-full h-full object-cover block"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <span className="font-mono text-[11px] opacity-40 tabular-nums">
              {String(pageNumber).padStart(2, '0')}
            </span>
          </div>
        )}
        {isBookmarked && (
          <div
            aria-label="Página marcada"
            className="folio-ribbon absolute top-0 right-2 w-2.5 h-5 bg-[#A33B2E] shadow-sm"
          />
        )}
      </div>
      <span
        className={`font-mono text-[11px] tabular-nums ${
          isActive
            ? 'text-[#C89B62] font-medium'
            : isLight
              ? 'text-stone-600'
              : 'text-stone-400'
        }`}
      >
        {pageNumber === 1 ? 'Capa · 01' : String(pageNumber).padStart(2, '0')}
      </span>
    </button>
  );
}

const TAB_TITLES: Record<Exclude<DrawerTab, null>, string> = {
  thumbnails: 'Índice Visual',
  bookmarks: 'Marcadores e Notas',
  search: 'Buscar no Documento',
  library: 'Biblioteca de Leitura',
  settings: 'Estúdio e Ambiente',
};

const ENVIRONMENTS: Array<{
  id: ReadingEnvironment;
  label: string;
  desc: string;
  swatch: string;
}> = [
  {
    id: 'atelier',
    label: 'Ateliê Escuro',
    desc: 'Fundo grafite arquival, ideal para revistas visuais',
    swatch: '#131211',
  },
  {
    id: 'gallery',
    label: 'Galeria Clara',
    desc: 'Alabastro editorial para leitura diurna',
    swatch: '#F4F1EA',
  },
  {
    id: 'lamp',
    label: 'Luz de Abajur',
    desc: 'Mesa em nogueira com foco suave âmbar',
    swatch: '#201812',
  },
];

const FLIP_SPEEDS = [
  { value: 520, label: 'Ágil' },
  { value: 820, label: 'Natural' },
  { value: 1180, label: 'Editorial' },
];

const AUTOPLAY_INTERVALS = [4, 6, 10, 15];

function formatBytes(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function StudioDrawer({
  activeTab,
  onClose,
  pdfHandle,
  currentPage,
  onJumpToPage,
  outline,
  bookmarks,
  onToggleBookmark,
  onUpdateBookmarkNote,
  library,
  activeDocId,
  onSelectDocument,
  onUploadFile,
  settings,
  onUpdateSettings,
  isAutoPlaying,
  onToggleAutoPlay,
}: StudioDrawerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [hasExtractableText, setHasExtractableText] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Reset search state when document changes
  useEffect(() => {
    setSearchQuery('');
    setSearchResults([]);
    setHasSearched(false);
    setHasExtractableText(true);
  }, [activeDocId]);

  if (!activeTab) return null;

  const isLight = settings.environment === 'gallery';
  const surfaceClass = isLight
    ? 'bg-[#F6F3EC] text-stone-900 border-stone-300/80'
    : settings.environment === 'lamp'
      ? 'bg-[#1A1410]/96 text-stone-100 border-amber-100/10'
      : 'bg-[#171615]/96 text-stone-100 border-white/10';
  const mutedText = isLight ? 'text-stone-500' : 'text-stone-400';
  const hairline = isLight ? 'border-stone-300/70' : 'border-white/10';
  const subtleBg = isLight ? 'bg-stone-200/60' : 'bg-white/[0.04]';

  const bookmarkedSet = new Set(bookmarks.map((b) => b.pageNumber));
  const isCurrentBookmarked = bookmarkedSet.has(currentPage);

  const handleRunSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdfHandle || !searchQuery.trim()) return;
    setSearching(true);
    setHasSearched(true);
    const { results, hasAnyText } = await pdfHandle.search(searchQuery);
    setSearchResults(results);
    setHasExtractableText(hasAnyText);
    setSearching(false);
  };

  return (
    <>
      {/* Subtle click-away backdrop on smaller screens */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 z-30 bg-black/35 lg:bg-black/15 backdrop-blur-[1px] transition-opacity"
      />

      <aside
        aria-label={TAB_TITLES[activeTab]}
        className={`fixed top-0 right-0 bottom-0 z-40 w-full max-w-[368px] border-l shadow-2xl flex flex-col backdrop-blur-md transition-transform duration-200 ${surfaceClass}`}
      >
        {/* Drawer Header */}
        <div
          className={`flex items-center justify-between px-6 py-4 border-b ${hairline} shrink-0`}
        >
          <h2 className="font-serif text-2xl font-medium tracking-tight">
            {TAB_TITLES[activeTab]}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel"
            className={`w-9 h-9 rounded-md flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B62] ${
              isLight
                ? 'text-stone-600 hover:bg-stone-200 hover:text-stone-950'
                : 'text-stone-400 hover:bg-white/10 hover:text-stone-100'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto folio-scroll p-6">
          {/* THUMBNAILS & OUTLINE */}
          {activeTab === 'thumbnails' && pdfHandle && (
            <div className="space-y-6">
              {outline.length > 0 && (
                <div className={`pb-5 border-b ${hairline}`}>
                  <p className={`text-xs font-medium mb-3 ${mutedText}`}>
                    Sumário da publicação
                  </p>
                  <ul className="space-y-1">
                    {outline.map((item, index) => (
                      <li key={`${item.title}-${index}`}>
                        <button
                          type="button"
                          onClick={() => {
                            onJumpToPage(item.pageNumber);
                            onClose();
                          }}
                          style={{ paddingLeft: `${Math.min(item.level, 3) * 12 + 8}px` }}
                          className={`w-full flex items-center justify-between gap-3 py-1.5 pr-2 rounded text-sm text-left transition-colors cursor-pointer ${
                            isLight
                              ? 'hover:bg-stone-200/70 text-stone-800'
                              : 'hover:bg-white/[0.06] text-stone-200'
                          }`}
                        >
                          <span className="truncate">{item.title}</span>
                          <span className={`font-mono text-xs tabular-nums shrink-0 ${mutedText}`}>
                            {String(item.pageNumber).padStart(2, '0')}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-3">
                  <p className={`text-xs ${mutedText}`}>
                    Todas as páginas · {pdfHandle.numPages} folhas
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {Array.from({ length: pdfHandle.numPages }, (_, idx) => {
                    const pageNum = idx + 1;
                    return (
                      <ThumbnailTile
                        key={pageNum}
                        pageNumber={pageNum}
                        pdfHandle={pdfHandle}
                        isActive={currentPage === pageNum}
                        isBookmarked={bookmarkedSet.has(pageNum)}
                        isLight={isLight}
                        onClick={() => {
                          onJumpToPage(pageNum);
                          onClose();
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* BOOKMARKS & NOTES */}
          {activeTab === 'bookmarks' && (
            <div className="space-y-6">
              <div className={`p-4 rounded-md border ${hairline} ${subtleBg}`}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">
                      Página atual ·{' '}
                      <span className="font-mono tabular-nums">
                        {String(currentPage).padStart(2, '0')}
                      </span>
                    </p>
                    <p className={`text-xs mt-0.5 ${mutedText}`}>
                      {isCurrentBookmarked
                        ? 'Fita de marcação colocada nesta folha'
                        : 'Coloque uma fita para retomar ou anotar'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleBookmark(currentPage)}
                    className={`px-3.5 py-2 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isCurrentBookmarked
                        ? 'bg-[#A33B2E] text-white hover:bg-[#8E3227]'
                        : isLight
                          ? 'bg-stone-900 text-stone-50 hover:bg-stone-800'
                          : 'bg-[#C89B62] text-stone-950 hover:bg-[#D5AA73]'
                    }`}
                  >
                    {isCurrentBookmarked ? 'Remover fita' : 'Marcar folha'}
                  </button>
                </div>
              </div>

              {bookmarks.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <Bookmark className={`w-6 h-6 mx-auto opacity-40 ${mutedText}`} />
                  <p className="text-sm font-medium">Nenhum marcador salvo</p>
                  <p className={`text-xs max-w-[240px] mx-auto leading-relaxed ${mutedText}`}>
                    Use o botão acima ou pressione a tecla B durante a leitura para colocar uma
                    fita marcadora e registrar observações.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {[...bookmarks]
                    .sort((a, b) => a.pageNumber - b.pageNumber)
                    .map((bm) => (
                      <div
                        key={bm.pageNumber}
                        className={`p-4 rounded-md border ${hairline} space-y-3`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onJumpToPage(bm.pageNumber);
                              onClose();
                            }}
                            className="flex items-center gap-2 text-sm font-medium hover:text-[#C89B62] transition-colors cursor-pointer"
                          >
                            <span className="folio-ribbon inline-block w-2.5 h-4 bg-[#A33B2E]" />
                            <span>
                              Página{' '}
                              <span className="font-mono tabular-nums">
                                {String(bm.pageNumber).padStart(2, '0')}
                              </span>
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleBookmark(bm.pageNumber)}
                            aria-label={`Remover marcador da página ${bm.pageNumber}`}
                            className={`p-1.5 rounded transition-colors cursor-pointer ${
                              isLight
                                ? 'text-stone-400 hover:text-red-700 hover:bg-stone-200'
                                : 'text-stone-500 hover:text-red-400 hover:bg-white/5'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <textarea
                          value={bm.note}
                          onChange={(e) =>
                            onUpdateBookmarkNote(bm.pageNumber, e.target.value)
                          }
                          rows={2}
                          placeholder="Adicionar anotação de margem..."
                          className={`w-full rounded px-3 py-2 text-xs leading-relaxed resize-none border focus:outline-none focus:border-[#C89B62] ${
                            isLight
                              ? 'bg-white border-stone-300 text-stone-800 placeholder:text-stone-400'
                              : 'bg-black/25 border-white/10 text-stone-200 placeholder:text-stone-500'
                          }`}
                        />
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* FULL-TEXT SEARCH */}
          {activeTab === 'search' && (
            <div className="space-y-5">
              <form onSubmit={handleRunSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search
                    className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${mutedText}`}
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar palavra ou frase..."
                    className={`w-full pl-9 pr-3 py-2 text-sm rounded-md border focus:outline-none focus:border-[#C89B62] ${
                      isLight
                        ? 'bg-white border-stone-300 text-stone-900 placeholder:text-stone-400'
                        : 'bg-black/30 border-white/15 text-stone-100 placeholder:text-stone-500'
                    }`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching || !searchQuery.trim()}
                  className={`px-4 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-40 ${
                    isLight
                      ? 'bg-stone-900 text-stone-50 hover:bg-stone-800'
                      : 'bg-[#C89B62] text-stone-950 hover:bg-[#D5AA73]'
                  }`}
                >
                  {searching ? 'Buscando...' : 'Buscar'}
                </button>
              </form>

              {!hasSearched && (
                <p className={`text-xs leading-relaxed ${mutedText}`}>
                  Pesquise termos em qualquer documento PDF que possua camada de texto
                  incorporada.
                </p>
              )}

              {hasSearched && !searching && !hasExtractableText && (
                <div className={`p-4 rounded-md border ${hairline} ${subtleBg} space-y-1.5`}>
                  <p className="text-sm font-medium">Publicação visual sem camada de texto</p>
                  <p className={`text-xs leading-relaxed ${mutedText}`}>
                    Este PDF foi exportado como páginas em imagem (comum em revistas de arte e
                    fotografia). Use o Índice Visual ou a Lupa Editorial para navegar pelos
                    detalhes.
                  </p>
                </div>
              )}

              {hasSearched && !searching && hasExtractableText && searchResults.length === 0 && (
                <p className={`text-sm py-6 text-center ${mutedText}`}>
                  Nenhuma ocorrência encontrada para “{searchQuery}”.
                </p>
              )}

              {searchResults.length > 0 && (
                <div className="space-y-3">
                  <p className={`text-xs ${mutedText}`}>
                    {searchResults.length}{' '}
                    {searchResults.length === 1
                      ? 'página encontrada'
                      : 'páginas encontradas'}
                  </p>
                  {searchResults.map((res) => (
                    <button
                      key={res.pageNumber}
                      type="button"
                      onClick={() => {
                        onJumpToPage(res.pageNumber);
                        onClose();
                      }}
                      className={`w-full text-left p-3.5 rounded-md border ${hairline} transition-colors cursor-pointer ${
                        isLight
                          ? 'hover:bg-stone-200/70'
                          : 'hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-mono text-xs text-[#C89B62] tabular-nums">
                          Página {String(res.pageNumber).padStart(2, '0')}
                        </span>
                        <span className={`text-[11px] tabular-nums ${mutedText}`}>
                          {res.matchCount}{' '}
                          {res.matchCount === 1 ? 'ocorrência' : 'ocorrências'}
                        </span>
                      </div>
                      <p className={`text-xs leading-relaxed line-clamp-3 ${mutedText}`}>
                        {res.snippet}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* LIBRARY */}
          {activeTab === 'library' && (
            <div className="space-y-6">
              <div
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                }}
                className={`p-5 rounded-md border border-dashed text-center space-y-2 transition-colors cursor-pointer ${
                  isLight
                    ? 'border-stone-400 hover:border-stone-700 hover:bg-stone-200/50'
                    : 'border-white/20 hover:border-[#C89B62]/70 hover:bg-white/[0.03]'
                }`}
              >
                <FileUp className={`w-5 h-5 mx-auto ${mutedText}`} />
                <p className="text-sm font-medium">Carregar novo PDF</p>
                <p className={`text-xs ${mutedText}`}>
                  Clique para escolher ou arraste um arquivo PDF para a mesa de leitura
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      onUploadFile(file);
                      e.target.value = '';
                      onClose();
                    }
                  }}
                />
              </div>

              <div className="space-y-2.5">
                <p className={`text-xs ${mutedText}`}>
                  Publicações disponíveis · {library.length}
                </p>
                {library.map((doc) => {
                  const active = doc.id === activeDocId;
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => {
                        onSelectDocument(doc);
                        onClose();
                      }}
                      className={`w-full flex items-center gap-3.5 p-3 rounded-md border text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-[#C89B62] bg-[#C89B62]/10'
                          : `${hairline} ${
                              isLight ? 'hover:bg-stone-200/70' : 'hover:bg-white/[0.04]'
                            }`
                      }`}
                    >
                      <div
                        className={`w-11 h-16 rounded-[2px] overflow-hidden shrink-0 flex items-center justify-center border ${hairline} ${subtleBg}`}
                      >
                        {doc.coverThumbUrl ? (
                          <img
                            src={doc.coverThumbUrl}
                            alt={doc.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <BookOpen className={`w-4 h-4 opacity-50 ${mutedText}`} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{doc.title}</p>
                        <p className={`text-xs truncate mt-0.5 ${mutedText}`}>
                          {[
                            doc.sourceType === 'builtin' ? 'Edição pré-carregada' : 'Arquivo local',
                            doc.pageCount ? `${doc.pageCount} págs.` : null,
                            formatBytes(doc.fileSize) || null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* STUDIO & READING ENVIRONMENT SETTINGS */}
          {activeTab === 'settings' && (
            <div className="space-y-7">
              {/* Reading Environments */}
              <section className="space-y-3">
                <h3 className={`text-xs font-medium ${mutedText}`}>Ambiente da mesa</h3>
                <div className="space-y-2">
                  {ENVIRONMENTS.map((env) => {
                    const selected = settings.environment === env.id;
                    return (
                      <button
                        key={env.id}
                        type="button"
                        onClick={() => onUpdateSettings({ environment: env.id })}
                        className={`w-full flex items-center gap-3.5 p-3 rounded-md border text-left transition-colors cursor-pointer ${
                          selected
                            ? 'border-[#C89B62] bg-[#C89B62]/10'
                            : `${hairline} ${
                                isLight ? 'hover:bg-stone-200/70' : 'hover:bg-white/[0.04]'
                              }`
                        }`}
                      >
                        <span
                          className="w-7 h-7 rounded-full shrink-0 border border-white/20 shadow-inner"
                          style={{ backgroundColor: env.swatch }}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{env.label}</p>
                          <p className={`text-xs ${mutedText}`}>{env.desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Paper Realism Toggles */}
              <section className={`pt-5 border-t ${hairline} space-y-4`}>
                <h3 className={`text-xs font-medium ${mutedText}`}>Física e textura do papel</h3>

                {[
                  {
                    label: 'Som ao virar a folha',
                    desc: 'Acústica sutil de papel em movimento',
                    checked: settings.soundEnabled,
                    onChange: (v: boolean) => onUpdateSettings({ soundEnabled: v }),
                  },
                  {
                    label: 'Granulação de papel',
                    desc: 'Textura sutil de fibra sobre as páginas',
                    checked: settings.paperTexture,
                    onChange: (v: boolean) => onUpdateSettings({ paperTexture: v }),
                  },
                  {
                    label: 'Luz quente de leitura',
                    desc: 'Reduz o brilho azul em leituras noturnas',
                    checked: settings.warmFilter,
                    onChange: (v: boolean) => onUpdateSettings({ warmFilter: v }),
                  },
                  {
                    label: 'Capa destacada ao abrir',
                    desc: 'Exibe a capa fechada antes das páginas duplas',
                    checked: settings.showCover,
                    onChange: (v: boolean) => onUpdateSettings({ showCover: v }),
                  },
                ].map((item) => (
                  <label
                    key={item.label}
                    className="flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-medium">{item.label}</p>
                      <p className={`text-xs ${mutedText}`}>{item.desc}</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={item.checked}
                      onClick={() => item.onChange(!item.checked)}
                      className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
                        item.checked
                          ? 'bg-[#C89B62]'
                          : isLight
                            ? 'bg-stone-300'
                            : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white shadow transition-transform duration-150 ${
                          item.checked ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </label>
                ))}

                {/* Flip Speed */}
                <div className="pt-2 space-y-2">
                  <p className="text-sm font-medium">Ritmo de virada da folha</p>
                  <div className={`grid grid-cols-3 gap-1 p-1 rounded-md ${subtleBg}`}>
                    {FLIP_SPEEDS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onUpdateSettings({ flipSpeed: opt.value })}
                        className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                          settings.flipSpeed === opt.value
                            ? isLight
                              ? 'bg-white text-stone-950 shadow-sm'
                              : 'bg-[#C89B62] text-stone-950'
                            : mutedText
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* Auto-flip presentation mode */}
              <section className={`pt-5 border-t ${hairline} space-y-3`}>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-medium">Folheio automático</h3>
                    <p className={`text-xs ${mutedText}`}>
                      Ideal para apresentação de revistas e portfólios
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleAutoPlay}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isAutoPlaying
                        ? 'bg-[#A33B2E] text-white'
                        : isLight
                          ? 'bg-stone-900 text-white'
                          : 'bg-[#C89B62] text-stone-950'
                    }`}
                  >
                    {isAutoPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" /> Pausar
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" /> Iniciar
                      </>
                    )}
                  </button>
                </div>

                <div className={`grid grid-cols-4 gap-1 p-1 rounded-md ${subtleBg}`}>
                  {AUTOPLAY_INTERVALS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onUpdateSettings({ autoPlayInterval: sec })}
                      className={`py-1.5 font-mono text-xs tabular-nums rounded transition-colors cursor-pointer ${
                        settings.autoPlayInterval === sec
                          ? isLight
                            ? 'bg-white text-stone-950 shadow-sm'
                            : 'bg-[#C89B62] text-stone-950'
                          : mutedText
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </section>

              {/* Keyboard Shortcuts */}
              <section className={`pt-5 border-t ${hairline} space-y-2.5`}>
                <h3 className={`text-xs font-medium ${mutedText}`}>Atalhos de teclado</h3>
                <dl className="grid grid-cols-2 gap-y-2 gap-x-4 text-xs">
                  {[
                    ['← / →', 'Virar página'],
                    ['Espaço', 'Próxima página'],
                    ['L', 'Lupa editorial'],
                    ['B', 'Marcar folha'],
                    ['+ / -', 'Ajustar zoom'],
                    ['H', 'Modo foco'],
                    ['F', 'Tela cheia'],
                    ['Home / End', 'Capa / Final'],
                  ].map(([key, label]) => (
                    <div key={key} className="flex items-center justify-between gap-2">
                      <dt className={mutedText}>{label}</dt>
                      <dd className="font-mono text-[11px] opacity-85">{key}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
