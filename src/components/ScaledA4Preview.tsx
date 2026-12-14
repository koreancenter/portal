import React, { useEffect, useRef, useState } from 'react';
import { A4_LOGICAL_HEIGHT_PX, A4_LOGICAL_WIDTH_PX } from '../utils/a4Pagination';

export { A4_LOGICAL_HEIGHT_PX, A4_LOGICAL_WIDTH_PX };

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
  maxScale: number = 1
): A4PreviewLayout {
  if (viewportWidth <= 0 || logicalWidth <= 0) {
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
}

/**
 * Renders an official A4 document canvas at its fixed logical width (794px / 210mm)
 * and proportionally scales it down via CSS transform to fit narrower containers
 * while syncing outer layout height via ResizeObserver.
 */
export const ScaledA4Preview: React.FC<ScaledA4PreviewProps> = ({
  children,
  logicalWidth = A4_LOGICAL_WIDTH_PX,
  maxScale = 1,
  className = '',
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);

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

  const layout = computeA4PreviewLayout(viewportWidth, contentHeight, logicalWidth, maxScale);

  return (
    <div ref={viewportRef} className={`w-full min-w-0 ${className}`}>
      <div
        className="kcn-zoom-reset-print mx-auto overflow-hidden"
        style={
          layout.isScaled
            ? {
                width: `${layout.outerWidthPx}px`,
                ...(layout.outerHeightPx !== null ? { height: `${layout.outerHeightPx}px` } : {}),
              }
            : { width: `min(100%, ${logicalWidth}px)` }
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
  );
};
