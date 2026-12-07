import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Eye, FileUp } from 'lucide-react';
import { FlipbookStage, type FlipbookStageHandle } from './components/FlipbookStage';
import { StudioDrawer } from './components/StudioDrawer';
import { BottomBar } from './components/BottomBar';
import { PdfDocumentHandle } from './lib/pdfEngine';
import { paperSound } from './lib/paperSound';
import {
  createDocumentId,
  DEFAULT_HYB_DOCUMENT,
  formatDocumentTitle,
  loadDocState,
  loadSettings,
  saveDocState,
  saveSettings,
} from './lib/storage';
import type {
  DrawerTab,
  LibraryDocument,
  OutlineItem,
  PageBookmark,
  ReaderSettings,
  SpreadMode,
} from './types/reader';

export default function App() {
  const [library, setLibrary] = useState<LibraryDocument[]>([DEFAULT_HYB_DOCUMENT]);
  const [activeDoc, setActiveDoc] = useState<LibraryDocument>(DEFAULT_HYB_DOCUMENT);
  const [pdfHandle, setPdfHandle] = useState<PdfDocumentHandle | null>(null);
  const [loadProgress, setLoadProgress] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState<number>(1);
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [bookmarks, setBookmarks] = useState<PageBookmark[]>([]);

  const [settings, setSettings] = useState<ReaderSettings>(() => loadSettings());
  const [spreadMode, setSpreadMode] = useState<SpreadMode>('double');
  const [zoom, setZoom] = useState<number>(1);
  const [loupeActive, setLoupeActive] = useState<boolean>(false);
  const [activeDrawer, setActiveDrawer] = useState<DrawerTab>(null);
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false);
  const [immersionMode, setImmersionMode] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [showCornerHint, setShowCornerHint] = useState<boolean>(true);

  const stageRef = useRef<FlipbookStageHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activePdfRef = useRef<PdfDocumentHandle | null>(null);

  // Persist reader settings
  const updateSettings = useCallback((partial: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      saveSettings(next);
      return next;
    });
  }, []);

  // Load the active PDF document
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setLoadProgress(0);
    setZoom(1);
    setLoupeActive(false);
    setIsAutoPlaying(false);
    setOutline([]);

    const savedState = loadDocState(activeDoc.id);
    setBookmarks(savedState.bookmarks);

    const load = async () => {
      try {
        let handle: PdfDocumentHandle;
        if (activeDoc.sourceType === 'local' && activeDoc.fileData) {
          handle = await PdfDocumentHandle.loadFromBuffer(activeDoc.fileData, (p) => {
            if (!cancelled && p.total > 0) {
              setLoadProgress(Math.min(100, Math.round((p.loaded / p.total) * 100)));
            }
          });
        } else if (activeDoc.url) {
          handle = await PdfDocumentHandle.loadFromUrl(activeDoc.url, (p) => {
            if (!cancelled && p.total > 0) {
              setLoadProgress(Math.min(100, Math.round((p.loaded / p.total) * 100)));
            }
          });
        } else {
          throw new Error('Fonte do documento indisponível.');
        }

        if (cancelled) {
          handle.destroy();
          return;
        }

        if (activePdfRef.current) {
          activePdfRef.current.destroy();
        }
        activePdfRef.current = handle;

        const restoredPage = Math.max(1, Math.min(handle.numPages, savedState.lastPage));
        setCurrentPage(restoredPage);
        setPdfHandle(handle);
        setLoading(false);

        // Extract cover thumbnail & outline asynchronously
        void handle.renderThumbnail(1).then((thumb) => {
          if (cancelled) return;
          setLibrary((prev) =>
            prev.map((d) =>
              d.id === activeDoc.id
                ? {
                    ...d,
                    pageCount: handle.numPages,
                    coverThumbUrl: thumb || d.coverThumbUrl,
                  }
                : d
            )
          );
        });

        void handle.getOutline().then((items) => {
          if (!cancelled) setOutline(items);
        });
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof Error
            ? `Não foi possível abrir o PDF: ${err.message}`
            : 'Não foi possível carregar este arquivo PDF.'
        );
        setLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [activeDoc]);

  // Cleanup PDF handle on full unmount
  useEffect(() => {
    return () => {
      if (activePdfRef.current) {
        activePdfRef.current.destroy();
      }
    };
  }, []);

  // Save page progress & bookmarks per document
  useEffect(() => {
    if (!pdfHandle) return;
    saveDocState(activeDoc.id, { lastPage: currentPage, bookmarks });
  }, [activeDoc.id, currentPage, bookmarks, pdfHandle]);

  // Handle page changes from FlipbookStage
  const handlePageChange = useCallback((pageNum: number) => {
    setCurrentPage(pageNum);
    setShowCornerHint(false);
  }, []);

  // Toggle silk bookmark ribbon on a page
  const handleToggleBookmark = useCallback(
    (pageNumber: number) => {
      if (settings.soundEnabled) {
        paperSound.playRibbonToggle();
      }
      setBookmarks((prev) => {
        const exists = prev.some((b) => b.pageNumber === pageNumber);
        if (exists) {
          return prev.filter((b) => b.pageNumber !== pageNumber);
        }
        return [...prev, { pageNumber, note: '', createdAt: Date.now() }];
      });
    },
    [settings.soundEnabled]
  );

  const handleUpdateBookmarkNote = useCallback((pageNumber: number, note: string) => {
    setBookmarks((prev) =>
      prev.map((b) => (b.pageNumber === pageNumber ? { ...b, note } : b))
    );
  }, []);

  // Open a local PDF file (via button or drag & drop)
  const handleOpenFile = useCallback(async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setLoadError('Por favor, selecione um arquivo no formato PDF (.pdf).');
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const id = createDocumentId(file.name, file.size);
      const newDoc: LibraryDocument = {
        id,
        title: formatDocumentTitle(file.name),
        sourceType: 'local',
        fileData: buffer,
        fileName: file.name,
        fileSize: file.size,
        addedAt: Date.now(),
      };
      setLibrary((prev) => {
        const existingIdx = prev.findIndex((item) => item.id === id);
        if (existingIdx >= 0) {
          const updated = [...prev];
          updated[existingIdx] = { ...updated[existingIdx], fileData: buffer };
          return updated;
        }
        return [newDoc, ...prev];
      });
      setActiveDoc(newDoc);
      setActiveDrawer(null);
    } catch {
      setLoadError('Não foi possível ler o arquivo selecionado.');
    }
  }, []);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  // Auto-play presentation interval
  useEffect(() => {
    if (!isAutoPlaying || !pdfHandle) return;
    const timer = window.setInterval(() => {
      if (currentPage >= pdfHandle.numPages) {
        setIsAutoPlaying(false);
        return;
      }
      stageRef.current?.flipNext();
    }, settings.autoPlayInterval * 1000);
    return () => window.clearInterval(timer);
  }, [isAutoPlaying, pdfHandle, currentPage, settings.autoPlayInterval]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        stageRef.current?.flipNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stageRef.current?.flipPrev();
      } else if (e.key === 'Home') {
        e.preventDefault();
        stageRef.current?.goToPage(1, false);
      } else if (e.key === 'End' && pdfHandle) {
        e.preventDefault();
        stageRef.current?.goToPage(pdfHandle.numPages, false);
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        handleToggleBookmark(currentPage);
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        setLoupeActive((v) => {
          const next = !v;
          if (next) setZoom(1);
          return next;
        });
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        setImmersionMode((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        handleToggleFullscreen();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setLoupeActive(false);
        setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))));
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom(1);
      } else if (e.key === 'Escape') {
        if (loupeActive) setLoupeActive(false);
        else if (activeDrawer) setActiveDrawer(null);
        else if (immersionMode) setImmersionMode(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    pdfHandle,
    currentPage,
    handleToggleBookmark,
    handleToggleFullscreen,
    loupeActive,
    activeDrawer,
    immersionMode,
  ]);

  // Global window drag & drop PDF
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleOpenFile(file);
    }
  };

  const bookmarkedPagesSet = useMemo(
    () => new Set(bookmarks.map((b) => b.pageNumber)),
    [bookmarks]
  );

  const isLight = settings.environment === 'gallery';

  const deskBackgroundStyle: React.CSSProperties =
    settings.environment === 'gallery'
      ? {
          backgroundColor: '#ECE8DF',
          backgroundImage:
            'radial-gradient(ellipse 75% 65% at 50% 45%, #F8F5EE 0%, #E7E1D5 100%)',
        }
      : settings.environment === 'lamp'
        ? {
            backgroundColor: '#16110D',
            backgroundImage:
              'radial-gradient(ellipse 68% 62% at 50% 38%, rgba(214, 158, 86, 0.16) 0%, rgba(36, 26, 18, 0.65) 52%, #120D0A 100%)',
          }
        : {
            backgroundColor: '#11100F',
            backgroundImage:
              'radial-gradient(ellipse 70% 60% at 50% 44%, #1E1C1A 0%, #100F0E 100%)',
          };

  const topBarClass = isLight
    ? 'bg-[#F4F1EA]/90 border-stone-300/80 text-stone-900'
    : settings.environment === 'lamp'
      ? 'bg-[#18120E]/90 border-amber-100/10 text-stone-100'
      : 'bg-[#141312]/90 border-white/10 text-stone-100';

  const mutedText = isLight ? 'text-stone-500' : 'text-stone-400';

  const navItems: Array<{ id: Exclude<DrawerTab, null>; label: string }> = [
    { id: 'thumbnails', label: 'Páginas' },
    { id: 'bookmarks', label: 'Marcadores' },
    { id: 'search', label: 'Busca' },
    { id: 'library', label: 'Biblioteca' },
    { id: 'settings', label: 'Ambiente' },
  ];

  const isCurrentBookmarked = bookmarkedPagesSet.has(currentPage);

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={deskBackgroundStyle}
      className={`h-screen w-screen flex flex-col overflow-hidden relative transition-colors duration-300 ${
        isLight ? 'text-stone-900' : 'text-stone-100'
      }`}
    >
      {/* Hidden file input for "Abrir PDF" primary action */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleOpenFile(file);
            e.target.value = '';
          }
        }}
      />

      {/* Top Bar — Strict 3-zone single-row contract */}
      {!immersionMode && (
        <header
          className={`shrink-0 flex items-center justify-between gap-8 px-5 lg:px-8 h-14 border-b backdrop-blur-md z-20 ${topBarClass}`}
        >
          {/* Zone 1: Single-element editorial wordmark */}
          <button
            type="button"
            onClick={() => stageRef.current?.goToPage(1, true)}
            className="font-serif text-2xl font-semibold tracking-tight whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B62] rounded"
          >
            Fólio
          </button>

          {/* Zone 2: 5 concise single-line text navigation triggers */}
          <nav
            aria-label="Ferramentas de leitura"
            className="flex items-center gap-4 sm:gap-6 text-xs sm:text-sm font-medium overflow-x-auto no-scrollbar"
          >
            {navItems.map((item) => {
              const active = activeDrawer === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    setActiveDrawer((prev) => (prev === item.id ? null : item.id))
                  }
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B62] rounded ${
                    active
                      ? 'text-[#C89B62]'
                      : isLight
                        ? 'text-stone-600 hover:text-stone-950'
                        : 'text-stone-400 hover:text-stone-100'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute left-0 right-0 -bottom-0.5 h-[1.5px] bg-[#C89B62]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary CTA */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`px-4 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B62] ${
                isLight
                  ? 'bg-stone-900 text-stone-50 hover:bg-stone-800'
                  : 'bg-[#C89B62] text-stone-950 hover:bg-[#D5AA73]'
              }`}
            >
              Abrir PDF
            </button>
          </div>
        </header>
      )}

      {/* Quiet contextual editorial sub-line with publication title & quick ribbon bookmark */}
      {!immersionMode && (
        <div className="shrink-0 flex items-center justify-between gap-4 px-5 lg:px-8 pt-2.5 pb-0.5 z-10">
          <div className="flex items-center gap-2 text-xs min-w-0">
            <span className="font-serif text-base font-medium truncate">
              {activeDoc.title}
            </span>
            {pdfHandle && (
              <>
                <span aria-hidden="true" className={mutedText}>
                  ·
                </span>
                <span className={`whitespace-nowrap shrink-0 tabular-nums ${mutedText}`}>
                  {pdfHandle.numPages} páginas
                </span>
              </>
            )}
            {loupeActive && (
              <>
                <span aria-hidden="true" className={mutedText}>
                  ·
                </span>
                <span className="text-[#C89B62] whitespace-nowrap shrink-0">
                  Lupa ativa (Esc para sair)
                </span>
              </>
            )}
          </div>

          {pdfHandle && (
            <button
              type="button"
              onClick={() => handleToggleBookmark(currentPage)}
              title="Colocar ou remover fita marcadora nesta página (B)"
              className={`flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B62] rounded px-2 py-1 ${
                isCurrentBookmarked
                  ? 'text-[#C89B62]'
                  : `${mutedText} hover:text-current`
              }`}
            >
              <Bookmark
                className="w-3.5 h-3.5"
                fill={isCurrentBookmarked ? 'currentColor' : 'none'}
              />
              <span className="hidden sm:inline">
                {isCurrentBookmarked ? 'Folha marcada' : 'Marcar folha'}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Immersion mode minimal exit button */}
      {immersionMode && (
        <button
          type="button"
          onClick={() => setImmersionMode(false)}
          title="Mostrar controles (H)"
          className={`fixed top-4 right-5 z-30 flex items-center gap-2 px-3 py-1.5 rounded-md text-xs border backdrop-blur-md transition-opacity opacity-50 hover:opacity-100 cursor-pointer ${
            isLight
              ? 'bg-[#F4F1EA]/85 border-stone-300 text-stone-800'
              : 'bg-black/55 border-white/15 text-stone-200'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Sair do modo foco</span>
        </button>
      )}

      {/* Main Physical Book Desk Stage */}
      <main className="relative flex-1 min-h-0 flex flex-col">
        {loading && (
          <div className="flex-1 flex flex-col items-center justify-center gap-5 px-6 text-center">
            <p className="font-serif text-3xl font-medium tracking-tight">
              {activeDoc.title}
            </p>
            <div className="w-56 h-[2px] bg-current/15 overflow-hidden rounded-full">
              <div
                className="h-full bg-[#C89B62] transition-all duration-200"
                style={{ width: `${Math.max(12, loadProgress)}%` }}
              />
            </div>
            <p className={`text-xs font-mono tabular-nums ${mutedText}`}>
              Preparando páginas físicas
              {loadProgress > 0 ? ` · ${loadProgress}%` : '...'}
            </p>
          </div>
        )}

        {!loading && loadError && (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 px-6 text-center max-w-md mx-auto">
            <p className="font-serif text-2xl font-medium">
              Não foi possível abrir esta publicação
            </p>
            <p className={`text-sm leading-relaxed ${mutedText}`}>{loadError}</p>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 text-xs font-medium rounded-md bg-[#C89B62] text-stone-950 hover:bg-[#D5AA73] transition-colors cursor-pointer"
              >
                Escolher outro PDF
              </button>
              {activeDoc.id !== DEFAULT_HYB_DOCUMENT.id && (
                <button
                  type="button"
                  onClick={() => setActiveDoc(DEFAULT_HYB_DOCUMENT)}
                  className={`px-4 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    isLight
                      ? 'border-stone-400 text-stone-800 hover:bg-stone-200'
                      : 'border-white/20 text-stone-200 hover:bg-white/10'
                  }`}
                >
                  Voltar à Revista HYB
                </button>
              )}
            </div>
          </div>
        )}

        {!loading && !loadError && pdfHandle && (
          <>
            <FlipbookStage
              ref={stageRef}
              pdfHandle={pdfHandle}
              docId={activeDoc.id}
              currentPage={currentPage}
              onPageChange={handlePageChange}
              spreadMode={spreadMode}
              showCover={settings.showCover}
              flipSpeed={settings.flipSpeed}
              soundEnabled={settings.soundEnabled}
              paperTexture={settings.paperTexture}
              warmFilter={settings.warmFilter}
              environment={settings.environment}
              zoom={zoom}
              onZoomChange={(z) => {
                if (z > 1) setLoupeActive(false);
                setZoom(z);
              }}
              loupeActive={loupeActive}
              bookmarkedPages={bookmarkedPagesSet}
              immersionMode={immersionMode}
            />

            {/* Gentle first-interaction gesture cue (auto-dismisses after first flip) */}
            {showCornerHint && !immersionMode && (
              <div
                aria-live="polite"
                className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-10 text-center px-4"
              >
                <p className={`text-xs whitespace-nowrap ${mutedText}`}>
                  Arraste os cantos da folha, clique nas bordas ou use as setas do teclado
                </p>
              </div>
            )}
          </>
        )}
      </main>

      {/* Bottom Scrubber & Workspace Tools */}
      {!immersionMode && pdfHandle && !loading && (
        <BottomBar
          currentPage={currentPage}
          numPages={pdfHandle.numPages}
          spreadMode={spreadMode}
          showCover={settings.showCover}
          onToggleSpreadMode={() =>
            setSpreadMode((m) => (m === 'double' ? 'single' : 'double'))
          }
          onJumpToPage={(page) => stageRef.current?.goToPage(page, true)}
          zoom={zoom}
          onZoomChange={(z) => {
            if (z > 1) setLoupeActive(false);
            setZoom(z);
          }}
          loupeActive={loupeActive}
          onToggleLoupe={() =>
            setLoupeActive((v) => {
              const next = !v;
              if (next) setZoom(1);
              return next;
            })
          }
          soundEnabled={settings.soundEnabled}
          onToggleSound={() =>
            updateSettings({ soundEnabled: !settings.soundEnabled })
          }
          isAutoPlaying={isAutoPlaying}
          onToggleAutoPlay={() => setIsAutoPlaying((v) => !v)}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          onEnterImmersion={() => setImmersionMode(true)}
          environment={settings.environment}
        />
      )}

      {/* Slide-over Editorial Studio Drawer */}
      <StudioDrawer
        activeTab={activeDrawer}
        onClose={() => setActiveDrawer(null)}
        pdfHandle={pdfHandle}
        currentPage={currentPage}
        onJumpToPage={(page) => stageRef.current?.goToPage(page, true)}
        outline={outline}
        bookmarks={bookmarks}
        onToggleBookmark={handleToggleBookmark}
        onUpdateBookmarkNote={handleUpdateBookmarkNote}
        library={library}
        activeDocId={activeDoc.id}
        onSelectDocument={(doc) => setActiveDoc(doc)}
        onUploadFile={(file) => void handleOpenFile(file)}
        settings={settings}
        onUpdateSettings={updateSettings}
        isAutoPlaying={isAutoPlaying}
        onToggleAutoPlay={() => setIsAutoPlaying((v) => !v)}
      />

      {/* Full-window PDF Drag & Drop Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6 pointer-events-none">
          <div className="border border-dashed border-[#C89B62] rounded-lg px-12 py-10 text-center space-y-3 bg-[#151413]/90">
            <FileUp className="w-8 h-8 text-[#C89B62] mx-auto" />
            <p className="font-serif text-2xl text-stone-100">
              Solte seu arquivo PDF na mesa de leitura
            </p>
            <p className="text-xs text-stone-400">
              O documento será aberto imediatamente com simulação física de páginas
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
