import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { A4_LOGICAL_HEIGHT_PX, A4_LOGICAL_WIDTH_PX } from '../utils/a4Pagination';

export { A4_LOGICAL_HEIGHT_PX, A4_LOGICAL_WIDTH_PX };

export type A4ZoomMode = 'fit' | number;

const ZOOM_STEPS = [0.5, 0.65, 0.75, 0.85, 1, 1.15, 1.25, 1.5] as const;

export interface A4PreviewLayout {
  scale: number;
  isScaled: boolean;
  outerWidthPx: number | null;
  outerHeightPx: number | null;
}

export function computeA4PreviewLayout(
  viewportWidth: number,
  contentHeight: number,
  logicalWidth: number = A4_LOGICAL_WIDTH_PX,
  maxScale: number = 1,
  zoom: A4ZoomMode = 'fit'
): A4PreviewLayout {
  if (logicalWidth <= 0) {
    return {
      scale: 1,
      isScaled: false,
      outerWidthPx: null,
      outerHeightPx: null,
    };
  }
  if (typeof zoom === 'number' && Number.isFinite(zoom)) {
    const scale = Math.min(2, Math.max(0.4, zoom));
    const isScaled = Math.abs(scale - 1) > 1e-6;
    return {
      scale,
      isScaled,
      outerWidthPx: Math.round(logicalWidth * scale),
      outerHeightPx: isScaled && contentHeight > 0 ? Math.round(contentHeight * scale) : null,
    };
  }
  if (viewportWidth <= 0) {
    return {
      scale: 1,
      isScaled: false,
      outerWidthPx: null,
      outerHeightPx: null,
    };
  }
  const scale = Math.min(maxScale, viewportWidth / logicalWidth);
  const isScaled = scale < 1;
  return {
    scale,
    isScaled,
    outerWidthPx: isScaled ? Math.round(logicalWidth * scale) : logicalWidth,
    outerHeightPx: isScaled && contentHeight > 0 ? Math.round(contentHeight * scale) : null,
  };
}

interface ScaledA4PreviewProps {
  children: React.ReactNode;
  logicalWidth?: number;
  maxScale?: number;
  className?: string;
  showZoomControls?: boolean;
}

/**
 * Renders an official A4 document canvas at its fixed logical width (794px / 210mm)
 * and proportionally scales it via CSS transform to fit narrower containers or
 * user-selected zoom levels while syncing outer layout height via ResizeObserver.
 */
export const ScaledA4Preview: React.FC<ScaledA4PreviewProps> = ({
  children,
  logicalWidth = A4_LOGICAL_WIDTH_PX,
  maxScale = 1,
  className = '',
  showZoomControls = true,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [zoom, setZoom] = useState<A4ZoomMode>('fit');

  useEffect(() => {
    const vp = viewportRef.current;
    const ct = contentRef.current;
    if (!vp || !ct) return;

    const measure = () => {
      setViewportWidth(vp.clientWidth);
      setContentHeight(ct.offsetHeight);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const vpObserver = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === 'number' && width > 0) {
        setViewportWidth(width);
      }
    });
    const ctObserver = new ResizeObserver(() => {
      setContentHeight(ct.offsetHeight);
    });

    vpObserver.observe(vp);
    ctObserver.observe(ct);

    return () => {
      vpObserver.disconnect();
      ctObserver.disconnect();
    };
  }, []);

  const layout = computeA4PreviewLayout(viewportWidth, contentHeight, logicalWidth, maxScale, zoom);
  const currentScale = layout.scale;
  const percentLabel = `${Math.round(currentScale * 100)}%`;

  const handleStepZoom = (direction: -1 | 1) => {
    if (direction > 0) {
      const next = ZOOM_STEPS.find((s) => s > currentScale + 0.02);
      setZoom(next ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]);
    } else {
      const prev = [...ZOOM_STEPS].reverse().find((s) => s < currentScale - 0.02);
      setZoom(prev ?? ZOOM_STEPS[0]);
    }
  };

  const overflowsViewport =
    layout.outerWidthPx !== null && viewportWidth > 0 && layout.outerWidthPx > viewportWidth;

  return (
    <div ref={viewportRef} className={`w-full min-w-0 ${className}`}>
      {showZoomControls && (
        <div
          className="kcn-print-hidden mb-2 flex items-center justify-end gap-1"
          role="toolbar"
          aria-label="미리보기 확대/축소"
        >
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-0.5 text-xs">
            <button
              type="button"
              title="축소"
              aria-label="미리보기 축소"
              disabled={currentScale <= ZOOM_STEPS[0] + 0.01}
              onClick={() => handleStepZoom(-1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-bg)] hover:text-[var(--kcn-text)] disabled:opacity-35 cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="min-w-[46px] text-center font-mono text-[11px] tabular-nums text-[var(--kcn-text)]">
              {percentLabel}
            </span>
            <button
              type="button"
              title="확대"
              aria-label="미리보기 확대"
              disabled={currentScale >= ZOOM_STEPS[ZOOM_STEPS.length - 1] - 0.01}
              onClick={() => handleStepZoom(1)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-bg)] hover:text-[var(--kcn-text)] disabled:opacity-35 cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <span className="mx-0.5 h-3.5 w-px bg-[var(--kcn-border)]" aria-hidden="true" />
            <button
              type="button"
              title="화면 맞춤"
              aria-pressed={zoom === 'fit'}
              onClick={() => setZoom('fit')}
              className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                zoom === 'fit'
                  ? 'bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)]'
                  : 'text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-bg)] hover:text-[var(--kcn-text)]'
              }`}
            >
              <Maximize2 className="w-3 h-3" />
              <span>맞춤</span>
            </button>
            <button
              type="button"
              title="100% 원본 크기"
              aria-pressed={zoom === 1}
              onClick={() => setZoom(1)}
              className={`inline-flex h-7 items-center rounded-md px-2 font-mono text-[11px] font-medium cursor-pointer transition-colors ${
                zoom === 1
                  ? 'bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)]'
                  : 'text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-bg)] hover:text-[var(--kcn-text)]'
              }`}
            >
              100%
            </button>
          </div>
        </div>
      )}

      <div className={overflowsViewport ? 'overflow-x-auto pb-2' : ''}>
        <div
          className={`kcn-zoom-reset-print ${overflowsViewport ? '' : 'mx-auto'} overflow-hidden`}
          style={
            layout.isScaled
              ? {
                  width: `${layout.outerWidthPx}px`,
                  ...(layout.outerHeightPx !== null ? { height: `${layout.outerHeightPx}px` } : {}),
                }
              : { width: overflowsViewport ? `${logicalWidth}px` : `min(100%, ${logicalWidth}px)` }
          }
        >
          <div
            ref={contentRef}
            className="kcn-zoom-reset-print"
            style={
              layout.isScaled
                ? {
                    width: `${logicalWidth}px`,
                    transform: `scale(${layout.scale})`,
                    transformOrigin: 'top left',
                  }
                : { width: '100%' }
            }
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
};
