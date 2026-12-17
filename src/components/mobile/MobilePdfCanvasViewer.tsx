import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export interface MobilePdfCanvasViewerProps {
  docId: string;
  fullNumber: string;
}

/**
 * Visor PDF ligero basado en pdfjs-dist (<canvas>) alimentado por el proxy same-origin
 * `/api/billing/documents/:id/pdf` para evitar bloqueos de WebView o CSP en Android.
 */
export const MobilePdfCanvasViewer: React.FC<MobilePdfCanvasViewerProps> = ({
  docId,
  fullNumber
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: { destroy: () => Promise<void> } | null = null;

    const renderPdf = async () => {
      setLoading(true);
      setError(null);
      setPageCount(0);

      const container = containerRef.current;
      if (container) {
        container.innerHTML = '';
      }

      try {
        const resp = await fetch(`/api/billing/documents/${encodeURIComponent(docId)}/pdf`, {
          credentials: 'include',
          headers: { 'X-Requested-With': 'GastroERP' }
        });

        if (!resp.ok) {
          let errMsg = `No se pudo cargar el PDF (${resp.status}).`;
          try {
            const errJson = (await resp.json()) as { error?: string };
            if (errJson?.error) errMsg = errJson.error;
          } catch {
            // ignorar cuerpo no JSON
          }
          throw new Error(errMsg);
        }

        const buffer = await resp.arrayBuffer();
        if (cancelled) return;

        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.js');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/legacy/build/pdf.worker.min.js',
          import.meta.url
        ).toString();

        const task = pdfjs.getDocument({ data: new Uint8Array(buffer) });
        loadingTask = task;
        const pdfDoc = await task.promise;

        if (cancelled) {
          await task.destroy();
          return;
        }

        setPageCount(pdfDoc.numPages);
        const targetEl = containerRef.current;
        if (!targetEl) return;

        const availableWidth = Math.max(260, targetEl.clientWidth - 16);
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
          if (cancelled) break;
          const page = await pdfDoc.getPage(pageNum);
          const baseViewport = page.getViewport({ scale: 1 });
          const cssScale = availableWidth / baseViewport.width;
          const renderViewport = page.getViewport({ scale: cssScale * dpr });

          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(renderViewport.width);
          canvas.height = Math.floor(renderViewport.height);
          canvas.style.width = `${Math.floor(baseViewport.width * cssScale)}px`;
          canvas.style.height = `${Math.floor(baseViewport.height * cssScale)}px`;
          canvas.className = 'rounded-xl shadow-md bg-white border border-slate-300 block mx-auto';
          canvas.setAttribute('aria-label', `${fullNumber} página ${pageNum}`);

          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          targetEl.appendChild(canvas);
          await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;
        }
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || 'Error al renderizar el PDF oficial.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void renderPdf();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [docId, fullNumber]);

  return (
    <div className="relative flex-1 min-h-0 overflow-y-auto bg-slate-200 p-2 print:bg-white print:p-0 print:overflow-visible">
      {loading && (
        <div className="flex flex-col items-center justify-center py-12 gap-2 text-slate-600">
          <RefreshCw className="w-6 h-6 animate-spin text-orange-500" />
          <span className="text-xs font-bold">Cargando PDF oficial...</span>
        </div>
      )}

      {error && !loading && (
        <div className="m-2 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-black">No se pudo mostrar el PDF</div>
            <div className="mt-1">{error}</div>
          </div>
        </div>
      )}

      <div ref={containerRef} className="gastro-print-area space-y-3" />

      {!loading && !error && pageCount > 0 && (
        <div className="text-center text-[10px] font-mono text-slate-500 pt-2 pb-1">
          {pageCount} página{pageCount > 1 ? 's' : ''}
        </div>
      )}
    </div>
  );
};
