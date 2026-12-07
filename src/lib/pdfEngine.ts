import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { OutlineItem, SearchResult } from '../types/reader';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfLoadProgress {
  loaded: number;
  total: number;
}

export class PdfDocumentHandle {
  private doc: pdfjsLib.PDFDocumentProxy;
  public readonly numPages: number;
  public readonly pageWidth: number;
  public readonly pageHeight: number;
  public readonly aspectRatio: number;
  public readonly metaTitle: string | null;

  private pageUrlCache = new Map<string, string>();
  private inflightRenders = new Map<string, Promise<string>>();
  private thumbUrlCache = new Map<number, string>();
  private inflightThumbs = new Map<number, Promise<string>>();
  private textCache = new Map<number, string>();
  private outlineCache: OutlineItem[] | null = null;
  private destroyed = false;

  private constructor(
    doc: pdfjsLib.PDFDocumentProxy,
    pageWidth: number,
    pageHeight: number,
    metaTitle: string | null
  ) {
    this.doc = doc;
    this.numPages = doc.numPages;
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    this.aspectRatio = pageWidth / pageHeight;
    this.metaTitle = metaTitle;
  }

  public static async loadFromUrl(
    url: string,
    onProgress?: (p: PdfLoadProgress) => void
  ): Promise<PdfDocumentHandle> {
    const loadingTask = pdfjsLib.getDocument({
      url,
      cMapPacked: true,
      useSystemFonts: true,
    });
    if (onProgress) {
      loadingTask.onProgress = (data: { loaded: number; total: number }) => {
        onProgress({ loaded: data.loaded, total: data.total || 0 });
      };
    }
    const doc = await loadingTask.promise;
    return PdfDocumentHandle.initHandle(doc);
  }

  public static async loadFromBuffer(
    data: ArrayBuffer,
    onProgress?: (p: PdfLoadProgress) => void
  ): Promise<PdfDocumentHandle> {
    // Copy slice so PDF.js worker transferring the buffer doesn't detach caller's copy
    const copied = data.slice(0);
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(copied),
      cMapPacked: true,
      useSystemFonts: true,
    });
    if (onProgress) {
      loadingTask.onProgress = (p: { loaded: number; total: number }) => {
        onProgress({ loaded: p.loaded, total: p.total || 0 });
      };
    }
    const doc = await loadingTask.promise;
    return PdfDocumentHandle.initHandle(doc);
  }

  private static async initHandle(
    doc: pdfjsLib.PDFDocumentProxy
  ): Promise<PdfDocumentHandle> {
    const firstPage = await doc.getPage(1);
    const viewport = firstPage.getViewport({ scale: 1 });
    let metaTitle: string | null = null;
    try {
      const meta = await doc.getMetadata();
      const info = meta?.info as Record<string, unknown> | undefined;
      if (info && typeof info.Title === 'string' && info.Title.trim().length > 0) {
        metaTitle = info.Title.trim();
      }
    } catch {
      // Ignore metadata errors
    }
    return new PdfDocumentHandle(doc, viewport.width, viewport.height, metaTitle);
  }

  public async renderPage(pageNumber: number, quality: 'standard' | 'high' = 'standard'): Promise<string> {
    if (this.destroyed || pageNumber < 1 || pageNumber > this.numPages) {
      return '';
    }
    const key = `${pageNumber}:${quality}`;
    const cached = this.pageUrlCache.get(key);
    if (cached) return cached;

    const existing = this.inflightRenders.get(key);
    if (existing) return existing;

    const promise = (async () => {
      try {
        const page = await this.doc.getPage(pageNumber);
        if (this.destroyed) return '';
        const baseViewport = page.getViewport({ scale: 1 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const maxSide = quality === 'high' ? 2100 : Math.round(1180 * Math.max(1, dpr * 0.72));
        const longestSide = Math.max(baseViewport.width, baseViewport.height);
        const scale = Math.min(3, Math.max(0.8, maxSide / longestSide));
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return '';

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvasContext: ctx,
          viewport,
          canvas,
        }).promise;

        if (this.destroyed) return '';

        const url = await new Promise<string>((resolve) => {
          canvas.toBlob(
            (blob) => {
              if (!blob || this.destroyed) {
                resolve('');
                return;
              }
              resolve(URL.createObjectURL(blob));
            },
            'image/jpeg',
            quality === 'high' ? 0.93 : 0.88
          );
        });

        canvas.width = 0;
        canvas.height = 0;

        if (url && !this.destroyed) {
          this.pageUrlCache.set(key, url);
        }
        return url;
      } catch {
        return '';
      } finally {
        this.inflightRenders.delete(key);
      }
    })();

    this.inflightRenders.set(key, promise);
    return promise;
  }

  public getCachedPageUrl(pageNumber: number): string | null {
    return (
      this.pageUrlCache.get(`${pageNumber}:high`) ||
      this.pageUrlCache.get(`${pageNumber}:standard`) ||
      null
    );
  }

  public async renderThumbnail(pageNumber: number): Promise<string> {
    if (this.destroyed || pageNumber < 1 || pageNumber > this.numPages) {
      return '';
    }
    const cached = this.thumbUrlCache.get(pageNumber);
    if (cached) return cached;

    const inflight = this.inflightThumbs.get(pageNumber);
    if (inflight) return inflight;

    const promise = (async () => {
      try {
        const page = await this.doc.getPage(pageNumber);
        if (this.destroyed) return '';
        const baseViewport = page.getViewport({ scale: 1 });
        const targetWidth = 220;
        const scale = Math.min(1.2, targetWidth / baseViewport.width);
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return '';

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvasContext: ctx,
          viewport,
          canvas,
        }).promise;

        if (this.destroyed) return '';

        const url = await new Promise<string>((resolve) => {
          canvas.toBlob(
            (blob) => {
              if (!blob || this.destroyed) {
                resolve('');
                return;
              }
              resolve(URL.createObjectURL(blob));
            },
            'image/jpeg',
            0.78
          );
        });

        canvas.width = 0;
        canvas.height = 0;

        if (url && !this.destroyed) {
          this.thumbUrlCache.set(pageNumber, url);
        }
        return url;
      } catch {
        return '';
      } finally {
        this.inflightThumbs.delete(pageNumber);
      }
    })();

    this.inflightThumbs.set(pageNumber, promise);
    return promise;
  }

  public async getOutline(): Promise<OutlineItem[]> {
    if (this.outlineCache) return this.outlineCache;
    if (this.destroyed) return [];
    try {
      const rawOutline = await this.doc.getOutline();
      if (!rawOutline || rawOutline.length === 0) {
        this.outlineCache = [];
        return [];
      }
      const items: OutlineItem[] = [];
      const walk = async (
        nodes: Array<{ title: string; dest: unknown; items?: Array<{ title: string; dest: unknown; items?: unknown[] }> }>,
        level: number
      ) => {
        for (const node of nodes) {
          let pageNumber = 1;
          try {
            let dest = node.dest;
            if (typeof dest === 'string') {
              dest = await this.doc.getDestination(dest);
            }
            if (Array.isArray(dest) && dest[0]) {
              const ref = dest[0];
              const idx = await this.doc.getPageIndex(ref);
              pageNumber = idx + 1;
            }
          } catch {
            // Keep default
          }
          if (node.title && node.title.trim()) {
            items.push({
              title: node.title.trim(),
              pageNumber,
              level,
            });
          }
          if (Array.isArray(node.items) && node.items.length > 0) {
            await walk(
              node.items as Array<{ title: string; dest: unknown; items?: Array<{ title: string; dest: unknown; items?: unknown[] }> }>,
              level + 1
            );
          }
        }
      };
      await walk(
        rawOutline as Array<{ title: string; dest: unknown; items?: Array<{ title: string; dest: unknown; items?: unknown[] }> }>,
        0
      );
      this.outlineCache = items;
      return items;
    } catch {
      this.outlineCache = [];
      return [];
    }
  }

  private async getPageText(pageNumber: number): Promise<string> {
    if (this.textCache.has(pageNumber)) {
      return this.textCache.get(pageNumber)!;
    }
    if (this.destroyed) return '';
    try {
      const page = await this.doc.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      this.textCache.set(pageNumber, text);
      return text;
    } catch {
      this.textCache.set(pageNumber, '');
      return '';
    }
  }

  public async search(query: string): Promise<{
    results: SearchResult[];
    hasAnyText: boolean;
  }> {
    const clean = query.trim().toLowerCase();
    if (!clean || this.destroyed) {
      return { results: [], hasAnyText: true };
    }

    const results: SearchResult[] = [];
    let totalChars = 0;

    for (let p = 1; p <= this.numPages; p++) {
      if (this.destroyed) break;
      const text = await this.getPageText(p);
      totalChars += text.length;
      if (!text) continue;
      const lower = text.toLowerCase();
      let idx = lower.indexOf(clean);
      if (idx === -1) continue;

      let count = 0;
      let searchPos = 0;
      while (searchPos < lower.length) {
        const found = lower.indexOf(clean, searchPos);
        if (found === -1) break;
        count++;
        searchPos = found + clean.length;
      }

      const start = Math.max(0, idx - 46);
      const end = Math.min(text.length, idx + clean.length + 68);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < text.length ? '…' : '';
      const snippet = `${prefix}${text.slice(start, end).trim()}${suffix}`;

      results.push({
        pageNumber: p,
        snippet,
        matchCount: count,
      });
    }

    return {
      results,
      hasAnyText: totalChars > 12,
    };
  }

  public destroy(): void {
    this.destroyed = true;
    for (const url of this.pageUrlCache.values()) {
      URL.revokeObjectURL(url);
    }
    for (const url of this.thumbUrlCache.values()) {
      URL.revokeObjectURL(url);
    }
    this.pageUrlCache.clear();
    this.thumbUrlCache.clear();
    this.textCache.clear();
    this.inflightRenders.clear();
    this.inflightThumbs.clear();
    try {
      void this.doc.cleanup();
      const disposable = this.doc as unknown as { destroy?: () => Promise<void> };
      if (typeof disposable.destroy === 'function') {
        void disposable.destroy();
      }
    } catch {
      // ignore
    }
  }
}
