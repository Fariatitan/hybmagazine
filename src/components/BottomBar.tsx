import React, { useState } from 'react';
import {
  BookOpen,
  EyeOff,
  FileText,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SearchCode,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ReadingEnvironment, SpreadMode } from '../types/reader';

interface BottomBarProps {
  currentPage: number;
  numPages: number;
  spreadMode: SpreadMode;
  showCover: boolean;
  onToggleSpreadMode: () => void;
  onJumpToPage: (page: number) => void;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  loupeActive: boolean;
  onToggleLoupe: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  isAutoPlaying: boolean;
  onToggleAutoPlay: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onEnterImmersion: () => void;
  environment: ReadingEnvironment;
}

export function BottomBar({
  currentPage,
  numPages,
  spreadMode,
  showCover,
  onToggleSpreadMode,
  onJumpToPage,
  zoom,
  onZoomChange,
  loupeActive,
  onToggleLoupe,
  soundEnabled,
  onToggleSound,
  isAutoPlaying,
  onToggleAutoPlay,
  isFullscreen,
  onToggleFullscreen,
  onEnterImmersion,
  environment,
}: BottomBarProps) {
  const [editingPage, setEditingPage] = useState(false);
  const [pageInput, setPageInput] = useState('');

  const isLight = environment === 'gallery';

  // Compute human-readable spread label
  const spreadLabel = (() => {
    if (numPages <= 0) return '00 / 00';
    const totalStr = String(numPages).padStart(2, '0');
    if (spreadMode === 'single') {
      return `${String(currentPage).padStart(2, '0')} / ${totalStr}`;
    }
    if (showCover) {
      if (currentPage === 1) return `Capa · 01 / ${totalStr}`;
      const left = currentPage % 2 === 0 ? currentPage : Math.max(2, currentPage - 1);
      const right = left + 1 <= numPages ? left + 1 : null;
      if (!right) return `Contracapa · ${String(left).padStart(2, '0')} / ${totalStr}`;
      return `${String(left).padStart(2, '0')}–${String(right).padStart(2, '0')} / ${totalStr}`;
    }
    const left = currentPage % 2 === 1 ? currentPage : Math.max(1, currentPage - 1);
    const right = left + 1 <= numPages ? left + 1 : null;
    return right
      ? `${String(left).padStart(2, '0')}–${String(right).padStart(2, '0')} / ${totalStr}`
      : `${String(left).padStart(2, '0')} / ${totalStr}`;
  })();

  const startEditingPage = () => {
    setPageInput(String(currentPage));
    setEditingPage(true);
  };

  const commitPageEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= numPages) {
      onJumpToPage(parsed);
    }
    setEditingPage(false);
  };

  const barBg = isLight
    ? 'bg-[#F4F1EA]/90 border-stone-300/80 text-stone-800'
    : environment === 'lamp'
      ? 'bg-[#18120E]/90 border-amber-100/10 text-stone-200'
      : 'bg-[#141312]/90 border-white/10 text-stone-200';

  const iconBtn = (active = false) =>
    `w-9 h-9 rounded-md flex items-center justify-center transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B62] ${
      active
        ? 'text-[#C89B62] bg-[#C89B62]/15'
        : isLight
          ? 'text-stone-600 hover:text-stone-950 hover:bg-stone-200/80'
          : 'text-stone-400 hover:text-stone-100 hover:bg-white/[0.08]'
    }`;

  return (
    <footer
      className={`shrink-0 border-t backdrop-blur-md px-4 lg:px-8 py-2.5 flex items-center justify-between gap-4 z-20 ${barBg}`}
    >
      {/* Left: Page Counter & Scrubber */}
      <div className="flex items-center gap-4 flex-1 min-w-0 max-w-xl">
        {editingPage ? (
          <form onSubmit={commitPageEdit} className="flex items-center gap-1.5 shrink-0">
            <input
              type="number"
              min={1}
              max={numPages}
              autoFocus
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => setEditingPage(false)}
              aria-label="Ir para página"
              className={`w-14 px-2 py-1 font-mono text-xs tabular-nums rounded border focus:outline-none focus:border-[#C89B62] ${
                isLight
                  ? 'bg-white border-stone-400 text-stone-900'
                  : 'bg-black/40 border-white/20 text-stone-100'
              }`}
            />
            <span className="font-mono text-xs opacity-60 tabular-nums">
              / {String(numPages).padStart(2, '0')}
            </span>
          </form>
        ) : (
          <button
            type="button"
            onClick={startEditingPage}
            title="Clique para ir direto a uma página"
            className="font-mono text-xs tabular-nums whitespace-nowrap shrink-0 hover:text-[#C89B62] transition-colors cursor-pointer"
          >
            {spreadLabel}
          </button>
        )}

        <div className="flex-1 flex items-center min-w-[80px]">
          <input
            type="range"
            min={1}
            max={Math.max(1, numPages)}
            value={currentPage}
            onChange={(e) => onJumpToPage(Number(e.target.value))}
            aria-label="Navegar pelas páginas"
            className="w-full h-1 rounded-full appearance-none cursor-pointer accent-[#C89B62] bg-current/15"
          />
        </div>
      </div>

      {/* Right: Functional Reading Tools */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {/* Spread Mode Toggle */}
        <button
          type="button"
          onClick={onToggleSpreadMode}
          title={
            spreadMode === 'double'
              ? 'Alternar para página única'
              : 'Alternar para páginas duplas'
          }
          aria-label="Alternar modo de exibição"
          className={`hidden md:flex ${iconBtn(false)}`}
        >
          {spreadMode === 'double' ? (
            <BookOpen className="w-4 h-4" />
          ) : (
            <FileText className="w-4 h-4" />
          )}
        </button>

        {/* Zoom Controls */}
        <div className="hidden sm:flex items-center gap-0.5">
          <button
            type="button"
            onClick={() =>
              onZoomChange(Math.max(1, Number((zoom - 0.25).toFixed(2))))
            }
            disabled={zoom <= 1}
            title="Reduzir zoom (-)"
            aria-label="Reduzir zoom"
            className={`${iconBtn(false)} disabled:opacity-30 disabled:pointer-events-none`}
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onZoomChange(1)}
            title="Redefinir zoom (0)"
            className="px-1.5 font-mono text-[11px] tabular-nums opacity-75 hover:opacity-100 transition-opacity cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() =>
              onZoomChange(Math.min(2.5, Number((zoom + 0.25).toFixed(2))))
            }
            disabled={zoom >= 2.5}
            title="Aumentar zoom (+)"
            aria-label="Aumentar zoom"
            className={`${iconBtn(false)} disabled:opacity-30 disabled:pointer-events-none`}
          >
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>

        {/* Optical Magnifying Loupe */}
        <button
          type="button"
          onClick={onToggleLoupe}
          title="Lupa editorial (L)"
          aria-label="Alternar lupa editorial"
          aria-pressed={loupeActive}
          className={`hidden sm:flex ${iconBtn(loupeActive)}`}
        >
          <SearchCode className="w-4 h-4" />
        </button>

        {/* Paper Sound Foley */}
        <button
          type="button"
          onClick={onToggleSound}
          title={soundEnabled ? 'Silenciar som de papel' : 'Ativar som de papel'}
          aria-label="Alternar som das folhas"
          aria-pressed={soundEnabled}
          className={iconBtn(soundEnabled)}
        >
          {soundEnabled ? (
            <Volume2 className="w-4 h-4" />
          ) : (
            <VolumeX className="w-4 h-4" />
          )}
        </button>

        {/* Auto-flip slideshow */}
        <button
          type="button"
          onClick={onToggleAutoPlay}
          title={isAutoPlaying ? 'Pausar folheio automático' : 'Iniciar folheio automático'}
          aria-label="Alternar folheio automático"
          aria-pressed={isAutoPlaying}
          className={iconBtn(isAutoPlaying)}
        >
          {isAutoPlaying ? (
            <Pause className="w-4 h-4" />
          ) : (
            <Play className="w-4 h-4" />
          )}
        </button>

        {/* Distraction-free Immersion Mode */}
        <button
          type="button"
          onClick={onEnterImmersion}
          title="Modo foco sem distrações (H)"
          aria-label="Entrar no modo foco"
          className={`hidden md:flex ${iconBtn(false)}`}
        >
          <EyeOff className="w-4 h-4" />
        </button>

        {/* Fullscreen */}
        <button
          type="button"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Sair da tela cheia (F)' : 'Tela cheia (F)'}
          aria-label="Alternar tela cheia"
          className={iconBtn(isFullscreen)}
        >
          {isFullscreen ? (
            <Minimize2 className="w-4 h-4" />
          ) : (
            <Maximize2 className="w-4 h-4" />
          )}
        </button>
      </div>
    </footer>
  );
}
