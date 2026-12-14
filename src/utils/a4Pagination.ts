export const A4_LOGICAL_WIDTH_PX = 794;
export const A4_LOGICAL_HEIGHT_PX = 1123;

export interface A4PageMetrics {
  printableHeightPx: number;
  estimatedPages: number;
  pageBreakOffsetsPx: number[];
}

export function computeA4PageMetrics(
  totalHeightPx: number,
  nonPrintableHeightPx: number = 0,
  a4HeightPx: number = A4_LOGICAL_HEIGHT_PX
): A4PageMetrics {
  if (
    !Number.isFinite(totalHeightPx) ||
    totalHeightPx <= 0 ||
    !Number.isFinite(a4HeightPx) ||
    a4HeightPx <= 0
  ) {
    return {
      printableHeightPx: 0,
      estimatedPages: 1,
      pageBreakOffsetsPx: [],
    };
  }

  const safeNonPrintable =
    Number.isFinite(nonPrintableHeightPx) && nonPrintableHeightPx > 0
      ? nonPrintableHeightPx
      : 0;
  const printableHeightPx = Math.max(0, Math.round(totalHeightPx - safeNonPrintable));
  // 1px tolerance avoids spurious 2-page flips from subpixel rounding at exact A4 height.
  const effectivePrintableHeight =
    printableHeightPx > a4HeightPx + 1
      ? printableHeightPx
      : Math.min(printableHeightPx, a4HeightPx);
  const estimatedPages = Math.max(1, Math.ceil(effectivePrintableHeight / a4HeightPx));

  const pageBreakOffsetsPx: number[] = [];
  for (let page = 1; page < estimatedPages; page += 1) {
    pageBreakOffsetsPx.push(Math.round(page * a4HeightPx + safeNonPrintable));
  }

  return {
    printableHeightPx,
    estimatedPages,
    pageBreakOffsetsPx,
  };
}

export function formatPageCountLabel(
  template: string,
  estimatedPages: number
): string {
  return template.replace('{pages}', String(estimatedPages));
}

export function formatPageBreakGuideLabel(
  template: string,
  endPage: number,
  startPage: number
): string {
  return template
    .replace('{end}', String(endPage))
    .replace('{start}', String(startPage));
}
