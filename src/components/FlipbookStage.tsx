import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { PageFlip } from 'page-flip/dist/js/page-flip.module.js';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PdfDocumentHandle } from '../lib/pdfEngine';
import { paperSound } from '../lib/paperSound';
import type { ReadingEnvironment, SpreadMode } from '../types/reader';

export interface FlipbookStageHandle {
  flipNext: () => void;
  flipPrev: () => void;
  goToPage: (pageNumber: number, animate?: boolean) => void;
}

interface FlipbookStageProps {
  pdfHandle: PdfDocumentHandle;
  docId: string;
  currentPage: number; // 1-indexed
  onPageChange: (pageNumber: number) => void;
  spreadMode: SpreadMode;
  showCover: boolean;
  flipSpeed: number;
  soundEnabled: boolean;
  paperTexture: boolean;
  warmFilter: boolean;
  environment: ReadingEnvironment;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  loupeActive: boolean;
  bookmarkedPages: Set<number>;
  immersionMode: boolean;
}

interface BookDimensions {
  pageWidth: number;
  pageHeight: number;
  isDouble: boolean;
}

interface LoupeState {
  visible: boolean;
  clientX: number;
  clientY: number;
  pageNumber: number;
  relX: number; // 0..1 within page
  relY: number; // 0..1 within page
  imageUrl: string;
}

export const FlipbookStage = forwardRef<FlipbookStageHandle, FlipbookStageProps>(
  function FlipbookStage(
    {
      pdfHandle,
      docId,
      currentPage,
      onPageChange,
      spreadMode,
      showCover,
      flipSpeed,
      soundEnabled,
      paperTexture,
      warmFilter,
      environment,
      zoom,
      onZoomChange,
      loupeActive,
      bookmarkedPages,
      immersionMode,
    },
    ref
  ) {
    const stageRef = useRef<HTMLDivElement | null>(null);
    const bookHostRef = useRef<HTMLDivElement | null>(null);
    const flipRef = useRef<PageFlip | null>(null);
    const pageElementsRef = useRef<Map<number, HTMLImageElement>>(new Map());
    const currentPageRef = useRef<number>(currentPage);
    const soundEnabledRef = useRef<boolean>(soundEnabled);
    const showCoverRef = useRef<boolean>(showCover);

    const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
      width: 0,
      height: 0,
    });
    const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [isPanning, setIsPanning] = useState(false);
    const panStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(
      null
    );
    const [loupe, setLoupe] = useState<LoupeState>({
      visible: false,
      clientX: 0,
      clientY: 0,
      pageNumber: 1,
      relX: 0.5,
      relY: 0.5,
      imageUrl: '',
    });
    const [isFlipping, setIsFlipping] = useState(false);

    currentPageRef.current = currentPage;
    soundEnabledRef.current = soundEnabled;
    showCoverRef.current = showCover;

    // Reset pan whenever zoom returns to 1
    useEffect(() => {
      if (zoom <= 1.01) {
        setPan({ x: 0, y: 0 });
      }
    }, [zoom]);

    // Observe available stage dimensions
    useEffect(() => {
      const el = stageRef.current;
      if (!el) return;
      const update = () => {
        const rect = el.getBoundingClientRect();
        setStageSize((prev) => {
          if (
            Math.abs(prev.width - rect.width) < 8 &&
            Math.abs(prev.height - rect.height) < 8
          ) {
            return prev;
          }
          return { width: rect.width, height: rect.height };
        });
      };
      update();
      const observer = new ResizeObserver(update);
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    // Calculate optimal crisp pixel dimensions for one page preserving exact PDF aspect ratio
    const dimensions = useMemo<BookDimensions | null>(() => {
      if (stageSize.width < 120 || stageSize.height < 120) return null;
      const ratio = pdfHandle.aspectRatio || 0.707;
      const isDouble = spreadMode === 'double' && stageSize.width >= 720;

      const horizMargin = stageSize.width >= 1024 ? (immersionMode ? 96 : 136) : 48;
      const vertMargin = immersionMode ? 36 : 56;

      const availW = Math.max(220, stageSize.width - horizMargin);
      const availH = Math.max(260, stageSize.height - vertMargin);

      const maxPageW = isDouble ? availW / 2 : availW;
      const maxPageH = availH;

      let pageW = maxPageW;
      let pageH = pageW / ratio;

      if (pageH > maxPageH) {
        pageH = maxPageH;
        pageW = pageH * ratio;
      }

      // Quantize to 4px steps to prevent unnecessary re-instantiations on tiny viewport jitters
      const finalW = Math.max(180, Math.floor(pageW / 4) * 4);
      const finalH = Math.max(240, Math.floor(pageH / 4) * 4);

      return {
        pageWidth: finalW,
        pageHeight: finalH,
        isDouble,
      };
    }, [stageSize.width, stageSize.height, pdfHandle.aspectRatio, spreadMode, immersionMode]);

    // Render pages around the current spread progressively
    const ensurePagesRendered = useCallback(
      (centerPage: number, quality: 'standard' | 'high' = 'standard') => {
        const total = pdfHandle.numPages;
        const order: number[] = [];
        const add = (p: number) => {
          if (p >= 1 && p <= total && !order.includes(p)) {
            order.push(p);
          }
        };

        // Visible spread first
        add(centerPage);
        add(centerPage + 1);
        add(centerPage - 1);
        // Immediate neighbors for smooth dragging
        add(centerPage + 2);
        add(centerPage + 3);
        add(centerPage - 2);
        add(centerPage - 3);
        add(centerPage + 4);
        add(centerPage + 5);

        order.forEach((pageNum, idx) => {
          const targetQuality = quality === 'high' && idx <= 2 ? 'high' : 'standard';
          void pdfHandle.renderPage(pageNum, targetQuality).then((url) => {
            if (!url) return;
            const img = pageElementsRef.current.get(pageNum);
            if (img && img.src !== url) {
              img.src = url;
              img.style.opacity = '1';
              const loader = img.parentElement?.querySelector('.folio-page-loader') as HTMLElement | null;
              if (loader) {
                loader.style.opacity = '0';
              }
            }
          });
        });
      },
      [pdfHandle]
    );

    // Mount / rebuild StPageFlip instance when document, layout, or dimensions change
    useEffect(() => {
      const host = bookHostRef.current;
      if (!host || !dimensions) return;

      host.innerHTML = '';
      pageElementsRef.current.clear();

      const mountW = dimensions.isDouble ? dimensions.pageWidth * 2 : dimensions.pageWidth;
      const mountH = dimensions.pageHeight;

      const mountEl = document.createElement('div');
      mountEl.className = 'folio-flip-mount';
      mountEl.style.width = `${mountW}px`;
      mountEl.style.height = `${mountH}px`;
      host.appendChild(mountEl);

      const totalPages = pdfHandle.numPages;
      const items: HTMLElement[] = [];

      for (let i = 1; i <= totalPages; i++) {
        const pageDiv = document.createElement('div');
        pageDiv.className = `folio-page ${environment === 'gallery' ? 'folio-page-light' : ''}`;
        pageDiv.dataset.pageNumber = String(i);

        // Give cover subtle harder feel only when showCover is true (handled by PageFlip),
        // interior pages always soft flexible paper
        pageDiv.dataset.density = 'soft';

        const loader = document.createElement('div');
        loader.className =
          'folio-page-loader absolute inset-0 flex flex-col items-center justify-center gap-2 transition-opacity duration-300 pointer-events-none';
        loader.innerHTML = `<span style="font-family: 'IBM Plex Mono', monospace; font-size: 11px; letter-spacing: 0.14em; opacity: 0.45; color: ${
          environment === 'gallery' ? '#44403C' : '#D6D1C7'
        };">${String(i).padStart(2, '0')}</span>`;

        const img = document.createElement('img');
        img.alt = `Página ${i}`;
        img.draggable = false;
        img.className =
          'w-full h-full object-contain block select-none pointer-events-none transition-opacity duration-300';
        img.style.opacity = '0';

        const cachedUrl = pdfHandle.getCachedPageUrl(i);
        if (cachedUrl) {
          img.src = cachedUrl;
          img.style.opacity = '1';
          loader.style.opacity = '0';
        }

        const grain = document.createElement('div');
        grain.className =
          'folio-grain-layer folio-paper-grain absolute inset-0 pointer-events-none transition-opacity duration-300';
        grain.style.mixBlendMode = 'soft-light';
        grain.style.opacity = paperTexture ? '0.28' : '0';

        pageDiv.appendChild(loader);
        pageDiv.appendChild(img);
        pageDiv.appendChild(grain);
        pageElementsRef.current.set(i, img);
        items.push(pageDiv);
      }

      const startIndex = Math.max(0, Math.min(totalPages - 1, currentPageRef.current - 1));

      const pageFlip = new PageFlip(mountEl, {
        width: dimensions.pageWidth,
        height: dimensions.pageHeight,
        size: 'fixed',
        minWidth: dimensions.pageWidth,
        maxWidth: dimensions.pageWidth,
        minHeight: dimensions.pageHeight,
        maxHeight: dimensions.pageHeight,
        startPage: startIndex,
        drawShadow: true,
        maxShadowOpacity: environment === 'gallery' ? 0.45 : 0.68,
        flippingTime: flipSpeed,
        usePortrait: !dimensions.isDouble,
        autoSize: false,
        showCover: dimensions.isDouble ? showCover : false,
        mobileScrollSupport: false,
        clickEventForward: false,
        useMouseEvents: true,
        swipeDistance: 28,
        showPageCorners: true,
        disableFlipByClick: false,
      });

      pageFlip.on('flip', (e) => {
        const nextPage = (typeof e.data === 'number' ? e.data : 0) + 1;
        if (soundEnabledRef.current) {
          const isCoverTurn =
            showCoverRef.current && (nextPage <= 2 || nextPage >= totalPages);
          paperSound.playPageFlip(isCoverTurn ? 'cover' : 'soft');
        }
        onPageChange(nextPage);
        ensurePagesRendered(nextPage, 'standard');
      });

      pageFlip.on('changeState', (e) => {
        setIsFlipping(e.data === 'flipping' || e.data === 'user_fold');
      });

      pageFlip.loadFromHTML(items);
      flipRef.current = pageFlip;

      // Render visible spread + neighbors right away
      ensurePagesRendered(startIndex + 1, 'standard');

      // Gently pre-render remaining pages in background when idle
      let cancelled = false;
      const prewarm = async () => {
        for (let p = 1; p <= Math.min(totalPages, 24); p++) {
          if (cancelled) return;
          if (!pdfHandle.getCachedPageUrl(p)) {
            await new Promise((r) => setTimeout(r, 90));
            if (cancelled) return;
            const url = await pdfHandle.renderPage(p, 'standard');
            if (url && !cancelled) {
              const img = pageElementsRef.current.get(p);
              if (img && img.src !== url) {
                img.src = url;
                img.style.opacity = '1';
                const loader = img.parentElement?.querySelector(
                  '.folio-page-loader'
                ) as HTMLElement | null;
                if (loader) loader.style.opacity = '0';
              }
            }
          }
        }
      };
      const prewarmTimer = window.setTimeout(() => {
        void prewarm();
      }, 650);

      return () => {
        cancelled = true;
        window.clearTimeout(prewarmTimer);
        try {
          pageFlip.destroy();
        } catch {
          // ignore if already removed
        }
        flipRef.current = null;
        pageElementsRef.current.clear();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
      pdfHandle,
      docId,
      dimensions?.pageWidth,
      dimensions?.pageHeight,
      dimensions?.isDouble,
      showCover,
      flipSpeed,
    ]);

    // Update paper texture opacity & page backdrop live without rebuilding PageFlip
    useEffect(() => {
      const host = bookHostRef.current;
      if (!host) return;
      const layers = host.querySelectorAll<HTMLElement>('.folio-grain-layer');
      layers.forEach((layer) => {
        layer.style.opacity = paperTexture ? '0.28' : '0';
      });
      const pages = host.querySelectorAll<HTMLElement>('.folio-page');
      pages.forEach((pg) => {
        if (environment === 'gallery') {
          pg.classList.add('folio-page-light');
        } else {
          pg.classList.remove('folio-page-light');
        }
      });
    }, [paperTexture, environment]);

    // Upgrade visible spread to high-DPI when user zooms in or activates loupe
    useEffect(() => {
      if (zoom > 1.15 || loupeActive) {
        ensurePagesRendered(currentPage, 'high');
      }
    }, [zoom, loupeActive, currentPage, ensurePagesRendered]);

    // Expose imperative navigation methods to App toolbar, scrubber, keyboard, and drawers
    useImperativeHandle(
      ref,
      () => ({
        flipNext: () => {
          const pf = flipRef.current;
          if (!pf) return;
          pf.flipNext('bottom');
        },
        flipPrev: () => {
          const pf = flipRef.current;
          if (!pf) return;
          pf.flipPrev('bottom');
        },
        goToPage: (pageNumber: number, animate = true) => {
          const pf = flipRef.current;
          if (!pf) return;
          const clamped = Math.max(1, Math.min(pdfHandle.numPages, pageNumber));
          const targetIdx = clamped - 1;
          const currentIdx = pf.getCurrentPageIndex();
          if (targetIdx === currentIdx) return;
          ensurePagesRendered(clamped, 'standard');
          if (animate && Math.abs(targetIdx - currentIdx) <= 4) {
            pf.flip(targetIdx, 'bottom');
          } else {
            pf.turnToPage(targetIdx);
            if (soundEnabledRef.current) {
              paperSound.playPageFlip('soft');
            }
          }
        },
      }),
      [pdfHandle.numPages, ensurePagesRendered]
    );

    // Determine visible pages on left & right sides of the spread
    const visiblePages = useMemo(() => {
      const total = pdfHandle.numPages;
      if (!dimensions?.isDouble) {
        return {
          left: null as number | null,
          right: currentPage,
          isFrontCoverClosed: false,
          isBackCoverClosed: false,
        };
      }
      if (showCover) {
        if (currentPage === 1) {
          return {
            left: null,
            right: 1,
            isFrontCoverClosed: true,
            isBackCoverClosed: false,
          };
        }
        // Even pages sit on left, odd pages on right (e.g. [2, 3], [4, 5], ..., [20])
        const leftPage = currentPage % 2 === 0 ? currentPage : Math.max(2, currentPage - 1);
        const rightPage = leftPage + 1 <= total ? leftPage + 1 : null;
        return {
          left: leftPage,
          right: rightPage,
          isFrontCoverClosed: false,
          isBackCoverClosed: rightPage === null,
        };
      } else {
        const leftPage = currentPage % 2 === 1 ? currentPage : Math.max(1, currentPage - 1);
        const rightPage = leftPage + 1 <= total ? leftPage + 1 : null;
        return {
          left: leftPage,
          right: rightPage,
          isFrontCoverClosed: false,
          isBackCoverClosed: false,
        };
      }
    }, [currentPage, pdfHandle.numPages, dimensions?.isDouble, showCover]);

    // Smooth center shift when cover or back cover is closed in double-page mode
    const coverShiftX = useMemo(() => {
      if (!dimensions || !dimensions.isDouble) return 0;
      if (visiblePages.isFrontCoverClosed) return -dimensions.pageWidth / 2;
      if (visiblePages.isBackCoverClosed) return dimensions.pageWidth / 2;
      return 0;
    }, [dimensions, visiblePages.isFrontCoverClosed, visiblePages.isBackCoverClosed]);

    // Calculate physical paper-stack thickness on left and right outer edges
    const progress =
      pdfHandle.numPages > 1 ? (currentPage - 1) / (pdfHandle.numPages - 1) : 0;
    const leftStackPx =
      dimensions?.isDouble && !visiblePages.isFrontCoverClosed
        ? Math.max(2, Math.round(progress * 11))
        : 0;
    const rightStackPx =
      dimensions?.isDouble && !visiblePages.isBackCoverClosed
        ? Math.max(2, Math.round((1 - progress) * 11))
        : !dimensions?.isDouble && currentPage < pdfHandle.numPages
          ? Math.max(2, Math.round((1 - progress) * 8))
          : 0;

    // Ctrl/Cmd + Wheel smooth zoom
    const handleWheel = useCallback(
      (e: React.WheelEvent<HTMLDivElement>) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.15 : -0.15;
          const next = Math.min(2.5, Math.max(1, Number((zoom + delta).toFixed(2))));
          onZoomChange(next);
        }
      },
      [zoom, onZoomChange]
    );

    // Drag-to-pan when zoomed in
    const handlePanStart = (e: React.PointerEvent<HTMLDivElement>) => {
      if (zoom <= 1.01) return;
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setIsPanning(true);
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        originX: pan.x,
        originY: pan.y,
      };
    };

    const handlePanMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isPanning || !panStartRef.current) return;
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      const limitX = ((dimensions?.pageWidth || 400) * (dimensions?.isDouble ? 1.2 : 0.7)) * (zoom - 1);
      const limitY = ((dimensions?.pageHeight || 600) * 0.7) * (zoom - 1);
      setPan({
        x: Math.max(-limitX, Math.min(limitX, panStartRef.current.originX + dx)),
        y: Math.max(-limitY, Math.min(limitY, panStartRef.current.originY + dy)),
      });
    };

    const handlePanEnd = () => {
      setIsPanning(false);
      panStartRef.current = null;
    };

    // Editorial Magnifying Loupe tracking
    const handleLoupeMove = (e: React.MouseEvent<HTMLDivElement>) => {
      if (!loupeActive || !dimensions) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const xInBook = e.clientX - rect.left;
      const yInBook = e.clientY - rect.top;
      const relY = Math.max(0, Math.min(1, yInBook / rect.height));

      let targetPage: number | null = null;
      let relX = 0.5;

      if (dimensions.isDouble) {
        const half = rect.width / 2;
        if (xInBook < half) {
          targetPage = visiblePages.left;
          relX = Math.max(0, Math.min(1, xInBook / half));
        } else {
          targetPage = visiblePages.right;
          relX = Math.max(0, Math.min(1, (xInBook - half) / half));
        }
      } else {
        targetPage = visiblePages.right;
        relX = Math.max(0, Math.min(1, xInBook / rect.width));
      }

      if (!targetPage) {
        setLoupe((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      const url = pdfHandle.getCachedPageUrl(targetPage) || '';
      setLoupe({
        visible: Boolean(url),
        clientX: e.clientX,
        clientY: e.clientY,
        pageNumber: targetPage,
        relX,
        relY,
        imageUrl: url,
      });
    };

    const handleLoupeLeave = () => {
      setLoupe((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    };

    const canGoPrev = currentPage > 1;
    const canGoNext = dimensions?.isDouble
      ? visiblePages.right !== null && visiblePages.right < pdfHandle.numPages
      : currentPage < pdfHandle.numPages;

    const totalBookWidth = dimensions
      ? dimensions.isDouble
        ? dimensions.pageWidth * 2
        : dimensions.pageWidth
      : 0;
    const totalBookHeight = dimensions ? dimensions.pageHeight : 0;

    const leftBookmarked =
      visiblePages.left !== null && bookmarkedPages.has(visiblePages.left);
    const rightBookmarked =
      visiblePages.right !== null && bookmarkedPages.has(visiblePages.right);

    const arrowBtnClass =
      environment === 'gallery'
        ? 'text-stone-700 hover:text-stone-950 bg-stone-200/70 hover:bg-stone-300/80 border-stone-300/70'
        : 'text-stone-300 hover:text-stone-50 bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.08]';

    return (
      <div
        ref={stageRef}
        onWheel={handleWheel}
        className="relative flex-1 w-full h-full flex items-center justify-center overflow-hidden select-none"
      >
        {/* Subtle side page-turn buttons */}
        {!immersionMode && (
          <>
            <button
              type="button"
              onClick={() => flipRef.current?.flipPrev('bottom')}
              disabled={!canGoPrev}
              aria-label="Página anterior"
              title="Página anterior (←)"
              className={`hidden sm:flex items-center justify-center w-11 h-11 rounded-full border backdrop-blur-sm transition-all duration-200 z-20 absolute left-4 lg:left-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B62] ${arrowBtnClass} ${
                canGoPrev
                  ? 'opacity-85 hover:opacity-100 cursor-pointer'
                  : 'opacity-20 pointer-events-none'
              }`}
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => flipRef.current?.flipNext('bottom')}
              disabled={!canGoNext}
              aria-label="Próxima página"
              title="Próxima página (→)"
              className={`hidden sm:flex items-center justify-center w-11 h-11 rounded-full border backdrop-blur-sm transition-all duration-200 z-20 absolute right-4 lg:right-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B62] ${arrowBtnClass} ${
                canGoNext
                  ? 'opacity-85 hover:opacity-100 cursor-pointer'
                  : 'opacity-20 pointer-events-none'
              }`}
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}

        {/* Zoom & Pan Transform Wrapper */}
        {dimensions && (
          <div
            className="relative flex items-center justify-center will-change-transform"
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transition: isPanning
                ? 'none'
                : 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            {/* Cover Centering Wrapper */}
            <div
              className="relative will-change-transform"
              style={{
                width: `${totalBookWidth}px`,
                height: `${totalBookHeight}px`,
                transform: `translate3d(${coverShiftX}px, 0, 0)`,
                transition: 'transform 520ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              {/* Soft grounded desk contact shadow under the open physical book */}
              <div
                aria-hidden="true"
                className="absolute pointer-events-none transition-all duration-500"
                style={{
                  top: '14px',
                  bottom: '-18px',
                  left: visiblePages.isFrontCoverClosed
                    ? `${dimensions.pageWidth + 4}px`
                    : '6px',
                  right: visiblePages.isBackCoverClosed
                    ? `${dimensions.pageWidth + 4}px`
                    : '6px',
                  background:
                    environment === 'gallery'
                      ? 'radial-gradient(ellipse at center, rgba(28, 25, 23, 0.34) 0%, rgba(28, 25, 23, 0.14) 58%, rgba(28, 25, 23, 0) 80%)'
                      : 'radial-gradient(ellipse at center, rgba(0, 0, 0, 0.78) 0%, rgba(0, 0, 0, 0.36) 56%, rgba(0, 0, 0, 0) 80%)',
                  filter: 'blur(16px)',
                }}
              />

              {/* Left physical stacked pages thickness */}
              {leftStackPx > 0 && (
                <div
                  aria-hidden="true"
                  className="folio-page-stack-left absolute top-[3px] bottom-[3px] pointer-events-none transition-all duration-300 rounded-l-[2px]"
                  style={{
                    left: `-${leftStackPx}px`,
                    width: `${leftStackPx}px`,
                    opacity: isFlipping ? 0.8 : 0.95,
                  }}
                />
              )}

              {/* Right physical stacked pages thickness */}
              {rightStackPx > 0 && (
                <div
                  aria-hidden="true"
                  className="folio-page-stack-right absolute top-[3px] bottom-[3px] pointer-events-none transition-all duration-300 rounded-r-[2px]"
                  style={{
                    right: `-${rightStackPx}px`,
                    width: `${rightStackPx}px`,
                    opacity: isFlipping ? 0.8 : 0.95,
                  }}
                />
              )}

              {/* Physical silk ribbon bookmarks emerging from top edge of bookmarked pages */}
              {leftBookmarked && dimensions.isDouble && (
                <div
                  aria-label={`Página ${visiblePages.left} marcada`}
                  className="folio-ribbon absolute -top-2.5 z-30 w-4 h-12 bg-[#A33B2E] shadow-md pointer-events-none transition-transform duration-300"
                  style={{ left: `${dimensions.pageWidth * 0.24}px` }}
                />
              )}
              {rightBookmarked && (
                <div
                  aria-label={`Página ${visiblePages.right} marcada`}
                  className="folio-ribbon absolute -top-2.5 z-30 w-4 h-12 bg-[#A33B2E] shadow-md pointer-events-none transition-transform duration-300"
                  style={{
                    left: dimensions.isDouble
                      ? `${dimensions.pageWidth + dimensions.pageWidth * 0.74}px`
                      : `${dimensions.pageWidth * 0.82}px`,
                  }}
                />
              )}

              {/* StPageFlip imperatively managed book host */}
              <div
                ref={bookHostRef}
                className="relative w-full h-full"
                style={{
                  filter: warmFilter
                    ? 'sepia(0.24) brightness(0.95) contrast(0.98)'
                    : 'none',
                  transition: 'filter 240ms ease',
                }}
              />

              {/* Subtle central spine gutter crease highlight in open double-page spread */}
              {dimensions.isDouble &&
                !visiblePages.isFrontCoverClosed &&
                !visiblePages.isBackCoverClosed && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-9 z-20"
                    style={{
                      background:
                        'linear-gradient(to right, rgba(0,0,0,0) 0%, rgba(0,0,0,0.22) 38%, rgba(0,0,0,0.44) 50%, rgba(0,0,0,0.2) 62%, rgba(0,0,0,0) 100%)',
                    }}
                  />
                )}

              {/* Zoom pan capture overlay (prevents accidental page flips while panning zoomed view) */}
              {zoom > 1.01 && (
                <div
                  onPointerDown={handlePanStart}
                  onPointerMove={handlePanMove}
                  onPointerUp={handlePanEnd}
                  onPointerCancel={handlePanEnd}
                  onDoubleClick={() => onZoomChange(1)}
                  title="Arraste para mover · Duplo clique para redefinir zoom"
                  className={`absolute inset-0 z-30 ${
                    isPanning ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                />
              )}

              {/* Optical Magnifying Loupe capture overlay */}
              {loupeActive && zoom <= 1.01 && (
                <div
                  onMouseMove={handleLoupeMove}
                  onMouseLeave={handleLoupeLeave}
                  className="absolute inset-0 z-30 cursor-crosshair"
                />
              )}
            </div>
          </div>
        )}

        {/* Floating Optical Magnifying Loupe Lens */}
        {loupeActive && loupe.visible && loupe.imageUrl && dimensions && (
          <div
            aria-hidden="true"
            className="fixed pointer-events-none z-50 rounded-full overflow-hidden border-2 border-[#C89B62]/80 shadow-[0_18px_45px_rgba(0,0,0,0.65)]"
            style={{
              width: '210px',
              height: '210px',
              left: `${loupe.clientX - 105}px`,
              top: `${loupe.clientY - 105}px`,
              backgroundColor: environment === 'gallery' ? '#F7F4EE' : '#161514',
              backgroundImage: `url(${loupe.imageUrl})`,
              backgroundRepeat: 'no-repeat',
              backgroundSize: `${dimensions.pageWidth * 2.35}px ${dimensions.pageHeight * 2.35}px`,
              backgroundPosition: `${-(loupe.relX * dimensions.pageWidth * 2.35 - 105)}px ${-(
                loupe.relY * dimensions.pageHeight * 2.35 -
                105
              )}px`,
            }}
          >
            <div className="absolute inset-0 rounded-full shadow-[inset_0_0_24px_rgba(0,0,0,0.35)]" />
          </div>
        )}
      </div>
    );
  }
);
