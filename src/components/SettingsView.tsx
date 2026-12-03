import React from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { DocumentTemplate, PrivacyAuditEntry } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  t: TranslationDict;
  canCompose?: boolean;
  isAdmin?: boolean;
  templates: DocumentTemplate[];
  auditLogs: PrivacyAuditEntry[];
  lastSyncedAt?: string;
  onUseTemplate: (tpl: DocumentTemplate) => void;
  onDeleteTemplate: (id: string) => Promise<void>;
  onSyncNow: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  t,
  canCompose = true,
  isAdmin = false,
  templates,
  auditLogs,
  lastSyncedAt,
  onUseTemplate,
  onDeleteTemplate,
  onSyncNow,
}) => {
  const cookieCount =
    typeof document !== 'undefined' && document.cookie.trim()
      ? document.cookie.split(';').filter(Boolean).length
      : 0;

  return (
    <div className="space-y-9">
      <div className="border-b border-[var(--kcn-border)] pb-6">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--kcn-text)]">{t.settings.title}</h1>
      </div>

      {/* Saved Official Document Templates */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">{t.settings.templatesHeading}</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-6 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="text-xs font-mono text-[var(--kcn-text-muted)]">
                  {tpl.category} · {tpl.design.headerStyle} · {tpl.design.fontStyle}
                </div>
                <h3 className="mt-2 text-base font-bold text-[var(--kcn-text)]">{tpl.name}</h3>
                <p className="mt-1.5 text-sm text-[var(--kcn-text-muted)] leading-relaxed">
                  {tpl.description}
                </p>
              </div>
              {(canCompose || (isAdmin && !tpl.isSystem)) && (
                <div className="flex items-center justify-between pt-3.5 border-t border-[var(--kcn-border)]">
                  {canCompose ? (
                    <button
                      type="button"
                      onClick={() => onUseTemplate(tpl)}
                      className="text-sm font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
                    >
                      {t.settings.useTemplate}
                    </button>
                  ) : (
                    <span />
                  )}
                  {isAdmin && !tpl.isSystem && (
                    <button
                      type="button"
                      aria-label={`${t.common.delete} ${tpl.name}`}
                      title={t.common.delete}
                      onClick={() => onDeleteTemplate(tpl.id)}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-[var(--kcn-danger)] hover:border-[var(--kcn-danger)] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Compliance & Infrastructure Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Korea PIPA & Indonesia UU PDP */}
        <section className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-6 space-y-4">
          <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">{t.settings.complianceHeading}</h2>
          <dl className="divide-y divide-[var(--kcn-border)] text-sm">
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[var(--kcn-text-muted)]">대한민국 개인정보보호법 (PIPA)</dt>
              <dd className="font-mono text-[13px] font-medium text-[var(--kcn-ok)] text-right">동의기록 · 최소수집 · 파기</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[var(--kcn-text-muted)]">Indonesia UU PDP No. 27/2022</dt>
              <dd className="font-mono text-[13px] font-medium text-[var(--kcn-ok)] text-right">Consent · Erasure · Export</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[var(--kcn-text-muted)]">국외 이전 고지 (KR ↔ ID Art. 28-8 / Art. 56)</dt>
              <dd className="font-mono text-[13px] font-medium text-[var(--kcn-ok)] text-right">Active</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[var(--kcn-text-muted)]">Browser Cookies</dt>
              <dd className="font-mono text-[13px] font-medium text-[var(--kcn-ok)] tabular-nums text-right">
                {cookieCount === 0 ? t.settings.noCookiesVerified : `${cookieCount} detected`}
              </dd>
            </div>
          </dl>
        </section>

        {/* Local-First IndexedDB + Cloudflare Pages/D1/R2 + PWA */}
        <section className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">{t.settings.infraHeading}</h2>
            <button
              type="button"
              aria-label={t.common.syncNow}
              title={t.common.syncNow}
              onClick={onSyncNow}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <dl className="divide-y divide-[var(--kcn-border)] text-sm">
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[var(--kcn-text-muted)]">Domain</dt>
              <dd className="font-mono text-[13px] text-[var(--kcn-text)]">portal.koreancenter.net</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[var(--kcn-text-muted)]">{t.settings.localDbLabel}</dt>
              <dd className="font-mono text-[13px] tabular-nums text-[var(--kcn-text)]">
                IndexedDB
              </dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[var(--kcn-text-muted)]">Serverless Target</dt>
              <dd className="font-mono text-[13px] text-[var(--kcn-text)]">Cloudflare Pages · D1 + R2</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[var(--kcn-text-muted)]">Last Synced</dt>
              <dd className="font-mono text-[13px] tabular-nums text-[var(--kcn-text)]">
                {lastSyncedAt ? lastSyncedAt.slice(0, 19).replace('T', ' ') : '—'}
              </dd>
            </div>
          </dl>

          <div className="pt-3 flex items-center justify-between gap-3 border-t border-[var(--kcn-border)]">
            <span className="text-sm text-[var(--kcn-text-muted)]">{t.settings.pwaHeading}</span>
            <PWAInstallButton label={t.common.installApp} compact alwaysShowGuide />
          </div>
        </section>
      </div>

      {/* Audit Log */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">{t.settings.auditHeading}</h2>
        <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--kcn-border)] text-sm text-[var(--kcn-text-muted)]">
                <th className="py-3.5 px-5 font-semibold">Timestamp</th>
                <th className="py-3.5 px-5 font-semibold">Actor</th>
                <th className="py-3.5 px-5 font-semibold">Action</th>
                <th className="py-3.5 px-5 font-semibold">Detail</th>
                <th className="py-3.5 px-5 font-semibold text-right">Jurisdiction</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--kcn-border)]">
              {auditLogs.slice(0, 20).map((log) => (
                <tr key={log.id} className="hover:bg-[var(--kcn-surface-alt)] transition-colors">
                  <td className="py-3.5 px-5 font-mono text-[13px] text-[var(--kcn-text-muted)] whitespace-nowrap tabular-nums">
                    {log.timestamp.slice(0, 19).replace('T', ' ')}
                  </td>
                  <td className="py-3.5 px-5 font-mono text-[13px] whitespace-nowrap text-[var(--kcn-text)]">{log.actorLoginId}</td>
                  <td className="py-3.5 px-5 font-mono text-[13px] whitespace-nowrap text-[var(--kcn-text)]">{log.action}</td>
                  <td className="py-3.5 px-5 text-sm text-[var(--kcn-text)]">{log.detail}</td>
                  <td className="py-3.5 px-5 font-mono text-[13px] text-right whitespace-nowrap text-[var(--kcn-text-muted)]">{log.jurisdiction}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
