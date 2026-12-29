import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { TranslationDict } from '../i18n/translations';
import type {
  CurrencyCode,
  DocumentDesign,
  InvoiceBillToSnapshot,
  InvoiceLineItem,
  InvoiceStatus,
  Locale,
} from '../types';
import { normalizeLayoutPreset } from '../utils/designAssets';
import { CURRENCY_META, formatCurrencyAmount } from '../utils/finance';
import {
  DocBackgroundLayers,
  DocFooterSection,
  DocKopSuratHeader,
  DocKrOfficialHeader,
  DocLetterhead,
  DocSealStamp,
  getOfficialDocFontClass,
  useOfficialDocFont,
} from './OfficialDocChrome';

interface InvoicePaperProps {
  t: TranslationDict;
  locale: Locale;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  currency: CurrencyCode;
  status: InvoiceStatus;
  billTo: InvoiceBillToSnapshot;
  lineItems: InvoiceLineItem[];
  subtotalAmount: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  totalAmount: number;
  paymentInstructions: string;
  notes: string;
  design: DocumentDesign;
  verificationToken?: string | null;
  paidAt?: string | null;
}

const STATUS_BADGE_STYLES: Record<InvoiceStatus, string> = {
  draft: 'border-neutral-400 bg-neutral-100 text-neutral-700',
  issued: 'border-blue-600 bg-blue-50 text-blue-800',
  paid: 'border-emerald-600 bg-emerald-50 text-emerald-800',
  overdue: 'border-red-600 bg-red-50 text-red-800',
  void: 'border-neutral-400 bg-neutral-100 text-neutral-500 line-through',
};

export const InvoicePaper: React.FC<InvoicePaperProps> = ({
  t,
  locale,
  invoiceNumber,
  issueDate,
  dueDate,
  currency,
  status,
  billTo,
  lineItems,
  subtotalAmount,
  discountAmount,
  taxRate,
  taxAmount,
  totalAmount,
  paymentInstructions,
  notes,
  design,
  verificationToken,
  paidAt,
}) => {
  useOfficialDocFont(design.fontStyle);

  const inv = t.invoices;
  const fontClass = getOfficialDocFontClass(design.fontStyle);
  const resolvedPreset = normalizeLayoutPreset(design.layoutPreset);
  const sealUnlocked = status === 'issued' || status === 'paid';
  const headerDesign: DocumentDesign = {
    ...design,
    showApprovalBox: false,
  };

  const statusLabel =
    status === 'draft'
      ? inv.statusDraft
      : status === 'issued'
        ? inv.statusIssued
        : status === 'paid'
          ? inv.statusPaid
          : status === 'overdue'
            ? inv.statusOverdue
            : inv.statusVoid;

  const qrValue = verificationToken
    ? `KCN-INVOICE|${invoiceNumber}|${currency}|${totalAmount}|${issueDate}|${verificationToken}`
    : '';

  return (
    <article
      className={`kcn-printable-doc kcn-a4-page relative flex flex-col overflow-hidden rounded-md border border-[var(--kcn-paper-border)] bg-[var(--kcn-paper-bg)] text-[var(--kcn-paper-text)] ${fontClass} ${
        design.density === 'compact' ? 'p-8 text-[13px]' : 'p-11 text-[14px]'
      }`}
    >
      <DocBackgroundLayers design={design} />

      <div className="relative z-10 flex flex-1 flex-col gap-6">
        {/* Existing Official Document Header */}
        {resolvedPreset === 'kr-official' ? (
          <DocKrOfficialHeader design={headerDesign} paper={t.paper} />
        ) : resolvedPreset === 'id-dinas' ? (
          <DocKopSuratHeader design={headerDesign} paper={t.paper} />
        ) : (
          <DocLetterhead
            design={headerDesign}
            docNumber={invoiceNumber}
            securityLevel="internal"
            approvalSteps={[]}
            paper={t.paper}
          />
        )}

        {/* Global Standard Invoice Title & Metadata */}
        <section className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-neutral-900 pb-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-extrabold tracking-widest text-neutral-950">
                {inv.paperTitle}
              </h1>
              <span
                className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${STATUS_BADGE_STYLES[status]}`}
              >
                {statusLabel}
              </span>
            </div>
            {paidAt && status === 'paid' && (
              <p className="text-xs font-mono text-emerald-700">
                PAID · {paidAt.slice(0, 10)}
              </p>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-x-5 gap-y-1 text-xs">
            <dt className="font-semibold text-neutral-600">{inv.invoiceMetaNo}</dt>
            <dd className="font-mono font-bold tabular-nums text-neutral-950 text-right">
              {invoiceNumber}
            </dd>
            <dt className="font-semibold text-neutral-600">{inv.invoiceMetaIssue}</dt>
            <dd className="font-mono tabular-nums text-neutral-900 text-right">{issueDate}</dd>
            <dt className="font-semibold text-neutral-600">{inv.invoiceMetaDue}</dt>
            <dd className="font-mono tabular-nums text-neutral-900 text-right">{dueDate}</dd>
            <dt className="font-semibold text-neutral-600">{inv.invoiceMetaCurrency}</dt>
            <dd className="font-mono font-semibold text-neutral-900 text-right">
              {CURRENCY_META[currency].label}
            </dd>
          </dl>
        </section>

        {/* Bill From & Bill To */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs leading-relaxed">
          <div className="rounded border border-neutral-200 bg-neutral-50/70 p-3.5 space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-widest text-neutral-500">
              {inv.billFrom}
            </div>
            <div className="text-sm font-bold text-neutral-950">
              {design.organizationTitle}
            </div>
            {design.organizationSubtitle && (
              <div className="text-neutral-700">{design.organizationSubtitle}</div>
            )}
            {design.addressLine && <div className="text-neutral-600">{design.addressLine}</div>}
            {design.contactLine && <div className="text-neutral-600">{design.contactLine}</div>}
          </div>

          <div className="rounded border border-neutral-200 bg-neutral-50/70 p-3.5 space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-widest text-neutral-500">
              {inv.billTo}
            </div>
            <div className="text-sm font-bold text-neutral-950">
              {billTo.fullName || '—'}
              {billTo.title ? ` · ${billTo.title}` : ''}
            </div>
            {billTo.organization && <div className="text-neutral-800">{billTo.organization}</div>}
            {billTo.email && <div className="font-mono text-neutral-600">{billTo.email}</div>}
            {billTo.phone && <div className="font-mono text-neutral-600">{billTo.phone}</div>}
          </div>
        </section>

        {/* Line Items Table */}
        <section>
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-y-2 border-neutral-900 bg-neutral-100 text-neutral-800">
                <th className="py-2.5 px-2.5 text-center w-10 font-bold">{inv.colNo}</th>
                <th className="py-2.5 px-2.5 text-left font-bold">{inv.colItemDesc}</th>
                <th className="py-2.5 px-2.5 text-right w-16 font-bold">{inv.colQty}</th>
                <th className="py-2.5 px-2.5 text-right w-32 font-bold">{inv.colUnitPrice}</th>
                <th className="py-2.5 px-2.5 text-right w-36 font-bold">{inv.colAmount}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {lineItems.map((item, idx) => (
                <tr key={item.id || idx}>
                  <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-neutral-500">
                    {idx + 1}
                  </td>
                  <td className="py-2.5 px-2.5 text-neutral-900">{item.description}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-neutral-800">
                    {item.quantity}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-neutral-800">
                    {formatCurrencyAmount(item.unitPrice, currency, locale)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-neutral-950">
                    {formatCurrencyAmount(item.amount, currency, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Totals Summary */}
        <section className="flex justify-end">
          <div className="w-full max-w-xs space-y-1.5 text-xs">
            <div className="flex justify-between py-1 text-neutral-700">
              <span>{inv.subtotalLabel}</span>
              <span className="font-mono tabular-nums">
                {formatCurrencyAmount(subtotalAmount, currency, locale)}
              </span>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between py-1 text-neutral-700">
                <span>{inv.discountLabel}</span>
                <span className="font-mono tabular-nums text-red-700">
                  -{formatCurrencyAmount(discountAmount, currency, locale)}
                </span>
              </div>
            )}
            {taxRate > 0 && (
              <div className="flex justify-between py-1 text-neutral-700">
                <span>
                  {inv.taxAmountLabel} ({taxRate}%)
                </span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyAmount(taxAmount, currency, locale)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t-2 border-neutral-900 pt-2 text-sm font-extrabold text-neutral-950">
              <span>{inv.totalDueLabel}</span>
              <span className="font-mono tabular-nums">
                {formatCurrencyAmount(totalAmount, currency, locale)}
              </span>
            </div>
          </div>
        </section>

        {/* Payment Instructions, Notes & Official Seal */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_auto] items-end pt-2">
          <div className="space-y-3 text-xs">
            {paymentInstructions && (
              <div className="rounded border border-neutral-200 bg-neutral-50/80 p-3">
                <div className="font-bold text-neutral-800 mb-1">
                  {inv.paymentInstructionsLabel}
                </div>
                <p className="whitespace-pre-line text-neutral-700 leading-relaxed">
                  {paymentInstructions}
                </p>
              </div>
            )}
            {notes && (
              <div className="text-neutral-600">
                <div className="font-semibold text-neutral-800 mb-0.5">{inv.notesLabel}</div>
                <p className="whitespace-pre-line leading-relaxed">{notes}</p>
              </div>
            )}
          </div>

          <div className="flex flex-col items-end gap-3">
            {design.showSeal && (
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-xs font-bold text-neutral-900">
                    {design.organizationTitle}
                  </div>
                  {design.representativeName && (
                    <div className="text-[11px] text-neutral-600">
                      {design.representativeTitle ? `${design.representativeTitle} ` : ''}
                      {design.representativeName}
                    </div>
                  )}
                </div>
                <DocSealStamp design={design} sealUnlocked={sealUnlocked} paper={t.paper} />
              </div>
            )}

            {qrValue && sealUnlocked && (
              <div className="flex items-center gap-2 rounded border border-neutral-200 bg-white p-1.5">
                <QRCodeSVG value={qrValue} size={48} level="M" bgColor="#ffffff" fgColor="#171717" />
                <div className="text-[10px] font-mono text-neutral-600 leading-tight">
                  <div className="font-bold text-neutral-900">{invoiceNumber}</div>
                  <div>{issueDate}</div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Spacer + Existing Official Document Footer */}
        <div className="mt-auto pt-4">
          <DocFooterSection design={design} paper={t.paper} />
        </div>
      </div>
    </article>
  );
};
