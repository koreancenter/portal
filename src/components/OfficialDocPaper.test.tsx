import test from 'node:test';
import assert from 'node:assert/strict';
import DOMPurify from 'dompurify';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_DOCUMENT_DESIGN } from '../data/seedData';
import { TRANSLATIONS } from '../i18n/translations';
import type { ApprovalStep, DesignLibrary, DocumentDesign, Locale } from '../types';
import {
  applyFooterPresetToDesign,
  applyHeaderPresetToDesign,
  NO_SECTION_PRESET_ID,
  switchLayoutPresetDesign,
} from '../utils/designAssets';
import { OfficialDocPaper } from './OfficialDocPaper';

// The Node test environment has no DOM; these fixtures contain only trusted HTML.
Object.assign(DOMPurify, {
  addHook: () => {},
  sanitize: (html: string) => html,
});

const steps: ApprovalStep[] = [
  { order: 1, roleLabel: '검토', approverId: '1', approverName: '홍길동', status: 'approved', actedAt: '2026-03-02' },
  { order: 2, roleLabel: '결재', approverId: '2', approverName: '김철수', status: 'rejected' },
  { order: 3, roleLabel: '확인', approverId: '3', approverName: '박영희', status: 'pending' },
];

const props = {
  docNumber: 'KCN-HQ-2026-0001',
  title: '원래 제목',
  senderName: '담당자',
  senderOrg: '원래 기관',
  recipientName: '수신자',
  recipientOrg: '수신 기관',
  ccLine: '참조 기관',
  issuedAt: '2026-03-02',
  securityLevel: 'confidential' as const,
  bodyHtml: '<p>원래 <strong>본문</strong></p>',
  design: { ...DEFAULT_DOCUMENT_DESIGN },
  approvalSteps: steps,
  documentStatus: 'approved' as const,
  verificationToken: 'test-token',
};

test('document previews localize fixed labels without changing authored content or identifiers', () => {
  const original = structuredClone(props);
  const expected: Record<Locale, string[]> = {
    ko: ['문서번호', '대외비 · CONFIDENTIAL', '원본 진위확인 QR', '승인', '반려', '대기'],
    en: ['Document No.', 'CONFIDENTIAL', 'Original verification QR', 'Approved', 'Rejected', 'Pending'],
    id: ['Nomor surat', 'RAHASIA', 'QR verifikasi dokumen asli', 'Disetujui', 'Ditolak', 'Menunggu'],
  };
  for (const locale of ['ko', 'en', 'id'] as const) {
    const markup = renderToStaticMarkup(<OfficialDocPaper {...props} paper={TRANSLATIONS[locale].paper} />);
    for (const label of expected[locale]) assert.ok(markup.includes(label), `${locale}: ${label}`);
    for (const value of [props.docNumber, props.title, props.senderName, props.recipientOrg, props.bodyHtml]) {
      assert.ok(markup.includes(value), `${locale}: ${value}`);
    }
  }
  assert.deepEqual(props, original);
});

test('PDF capture defaults to the Korean document labels regardless of preview language', () => {
  const capture = renderToStaticMarkup(<OfficialDocPaper {...props} />);
  const korean = renderToStaticMarkup(<OfficialDocPaper {...props} paper={TRANSLATIONS.ko.paper} />);
  const english = renderToStaticMarkup(<OfficialDocPaper {...props} paper={TRANSLATIONS.en.paper} />);
  assert.equal(capture, korean);
  assert.notEqual(capture, english);
});

test('diplomatic letterheads localize security and approval statuses', () => {
  const design = { ...props.design, headerStyle: 'diplomatic' as const };
  const markup = renderToStaticMarkup(<OfficialDocPaper {...props} design={design} paper={TRANSLATIONS.id.paper} />);
  assert.ok(markup.includes('RAHASIA'));
  assert.ok(markup.includes('Disetujui'));
  assert.ok(markup.includes('Ditolak'));
  assert.ok(markup.includes('Menunggu'));
});

test('approval box uses configured column count and titles without requiring approval steps', () => {
  const design = {
    ...props.design,
    approvalBoxLabels: ['Staff', 'Manager', 'Department Head', 'CEO'],
  };
  const markup = renderToStaticMarkup(
    <OfficialDocPaper {...props} design={design} approvalSteps={[]} paper={TRANSLATIONS.en.paper} />
  );

  for (const label of design.approvalBoxLabels) assert.ok(markup.includes(label), label);
  assert.equal((markup.match(/min-w-\[64px\]/g) ?? []).length, design.approvalBoxLabels.length);
});

test('full-page previews opt into the fixed A4 page canvas and pin the footer to the bottom', () => {
  const markup = renderToStaticMarkup(<OfficialDocPaper {...props} fullPage />);
  assert.ok(markup.includes('kcn-a4-page'));
  assert.ok(markup.includes('flex flex-col'));
  assert.ok(markup.includes('doc-render-body flex-1'));
  assert.ok(markup.includes('<footer class="mt-auto'));
});

test('official numbering follows the content language, not translated labels', () => {
  const korean = renderToStaticMarkup(<OfficialDocPaper {...props} contentLanguage="ko" paper={TRANSLATIONS.en.paper} />);
  const english = renderToStaticMarkup(<OfficialDocPaper {...props} contentLanguage="en" paper={TRANSLATIONS.ko.paper} />);
  assert.ok(korean.includes('kcn-korean-official'));
  assert.ok(!english.includes('kcn-korean-official'));
});

test('approved seal anchors to organization title with 1/3 overlap and ink blending', () => {
  const textSealMarkup = renderToStaticMarkup(
    <OfficialDocPaper {...props} documentStatus="approved" design={{ ...props.design, showSeal: true, sealImageUrl: undefined }} />
  );
  assert.ok(textSealMarkup.includes('relative inline-block'));
  assert.ok(textSealMarkup.includes('translate-x-[65%]'));
  assert.ok(textSealMarkup.includes('bg-transparent mix-blend-multiply opacity-90'));
  assert.ok(textSealMarkup.includes('pointer-events-none select-none'));

  const imageSealMarkup = renderToStaticMarkup(
    <OfficialDocPaper
      {...props}
      documentStatus="approved"
      design={{ ...props.design, showSeal: true, sealImageUrl: 'data:image/png;base64,AAAA' }}
    />
  );
  assert.ok(imageSealMarkup.includes('translate-x-[65%]'));
  assert.ok(imageSealMarkup.includes('bg-transparent mix-blend-multiply opacity-90'));
});

test('unapproved draft seal placeholder stays cleanly offset to the right of the organization title', () => {
  const draftMarkup = renderToStaticMarkup(
    <OfficialDocPaper {...props} documentStatus="draft" design={{ ...props.design, showSeal: true }} />
  );
  assert.ok(draftMarkup.includes('translate-x-[115%]'));
  assert.ok(!draftMarkup.includes('translate-x-[65%]'));
});

test('legacy documents without layoutPreset fall back to kcn-standard', () => {
  const legacyDesign = { ...props.design };
  delete legacyDesign.layoutPreset;
  const markup = renderToStaticMarkup(<OfficialDocPaper {...props} design={legacyDesign} />);
  assert.ok(markup.includes('data-layout-preset="kcn-standard"'));
});

test('kr-official preset renders Korean enforcement footer, seal overlap, and strictly omits personal signature', () => {
  const krDesign = {
    ...props.design,
    layoutPreset: 'kr-official' as const,
    showSeal: true,
    showApprovalBox: true,
    representativeName: '홍길동 대표',
    representativeTitle: '대표이사',
    representativeSignatureUrl: 'data:image/png;base64,BBBB',
  };
  const markup = renderToStaticMarkup(
    <OfficialDocPaper {...props} design={krDesign} documentStatus="approved" />
  );
  assert.ok(markup.includes('data-layout-preset="kr-official"'));
  assert.ok(markup.includes('시행 KCN-HQ-2026-0001 (2026-03-02)'));
  assert.ok(markup.includes('data-testid="kr-sender-block"'));
  assert.ok(markup.includes('translate-x-[65%]'));
  assert.ok(markup.includes('data-testid="kr-approval-summary"'));
  // Strictly omits personal representative signature even when configured on org profile
  assert.ok(!markup.includes('data:image/png;base64,BBBB'));
  assert.ok(!markup.includes('data-testid="id-representative-signature"'));
});

test('id-dinas preset renders Kop Surat, Nomor/Lampiran/Hal, representative signature overlaid with seal, and conditional Tembusan', () => {
  const idDesign = {
    ...props.design,
    layoutPreset: 'id-dinas' as const,
    showSeal: true,
    showApprovalBox: true,
    issueCity: 'Denpasar',
    representativeName: 'Budi Santoso',
    representativeTitle: 'Kepala Kantor',
    representativeSignatureUrl: 'data:image/png;base64,CCCC',
  };
  const markup = renderToStaticMarkup(
    <OfficialDocPaper
      {...props}
      design={idDesign}
      documentStatus="approved"
      attachmentsCount={2}
      ccLine="Sekretariat Pusat, Divisi Kerja Sama"
      paper={TRANSLATIONS.id.paper}
    />
  );
  assert.ok(markup.includes('data-layout-preset="id-dinas"'));
  assert.ok(markup.includes('data-testid="id-kop-surat-header"'));
  assert.ok(markup.includes('Nomor'));
  assert.ok(markup.includes('2 berkas'));
  assert.ok(markup.includes('Denpasar, 2 Maret 2026'));
  assert.ok(markup.includes('Yth.'));
  assert.ok(markup.includes('data-testid="id-signature-block"'));
  assert.ok(markup.includes('data-testid="id-representative-signature"'));
  assert.ok(markup.includes('data:image/png;base64,CCCC'));
  assert.ok(markup.includes('data-testid="id-seal-overlay"'));
  assert.ok(markup.includes('mix-blend-multiply'));
  assert.ok(markup.includes('Kepala Kantor'));
  assert.ok(markup.includes('Budi Santoso'));
  assert.ok(markup.includes('data-testid="id-tembusan-block"'));
  // No Korean approval grid box in id-dinas
  assert.ok(!markup.includes('data-testid="kr-approval-summary"'));
  assert.ok(!markup.includes('<table'));

  // Tembusan is omitted when ccLine is empty
  const noCcMarkup = renderToStaticMarkup(
    <OfficialDocPaper {...props} design={idDesign} ccLine="" paper={TRANSLATIONS.id.paper} />
  );
  assert.ok(!noCcMarkup.includes('data-testid="id-tembusan-block"'));
});

test('kr-official, id-dinas, and kcn-standard headers honor custom header presets and logo-only presets without hardcoded org text', () => {
  const krLogoOnly = renderToStaticMarkup(
    <OfficialDocPaper
      {...props}
      design={{
        ...props.design,
        layoutPreset: 'kr-official',
        headerPresetId: 'preset-kcgn',
        headerLogoUrl: 'data:image/png;base64,AAAA',
        headerLogoPosition: 'center',
        headerLogoHeightPx: 46,
        customHeaderHtml: '<p></p>',
        organizationTitle: '한국센터글로벌네트워크',
        organizationSubtitle: 'KOREAN CENTER GLOBAL NETWORK',
      }}
      paper={TRANSLATIONS.ko.paper}
    />
  );
  assert.ok(krLogoOnly.includes('data-testid="kr-official-custom-header"'));
  assert.ok(krLogoOnly.includes('data:image/png;base64,AAAA'));
  assert.ok(!krLogoOnly.includes('KOREAN CENTER GLOBAL NETWORK'));

  const idCustom = renderToStaticMarkup(
    <OfficialDocPaper
      {...props}
      design={{
        ...props.design,
        layoutPreset: 'id-dinas',
        headerPresetId: 'preset-id-custom',
        headerLogoUrl: 'data:image/png;base64,BBBB',
        headerLogoPosition: 'left',
        customHeaderHtml: '<h2>PT. KOREAN CENTER INDONESIA</h2><p>Custom Kop Surat</p>',
        organizationTitle: 'FALLBACK_ORG_TITLE',
        organizationSubtitle: 'FALLBACK_SUBTITLE_NOT_IN_HEADER',
        addressLine: 'FALLBACK_ADDR_NOT_IN_HEADER',
      }}
      paper={TRANSLATIONS.id.paper}
    />
  );
  const idHeaderMatch = idCustom.match(/<header[^>]*data-testid="id-kop-surat-header"[\s\S]*?<\/header>/);
  assert.ok(idHeaderMatch, 'id-kop-surat-header should render');
  assert.ok(idHeaderMatch[0].includes('PT. KOREAN CENTER INDONESIA'));
  assert.ok(idHeaderMatch[0].includes('Custom Kop Surat'));
  assert.ok(!idHeaderMatch[0].includes('FALLBACK_SUBTITLE_NOT_IN_HEADER'));
  assert.ok(!idHeaderMatch[0].includes('FALLBACK_ADDR_NOT_IN_HEADER'));
  assert.ok(!idHeaderMatch[0].includes('<h1'));

  const kcnLogoOnly = renderToStaticMarkup(
    <OfficialDocPaper
      {...props}
      design={{
        ...props.design,
        layoutPreset: 'kcn-standard',
        headerPresetId: 'preset-kcn-logo',
        headerLogoUrl: 'data:image/png;base64,CCCC',
        headerLogoPosition: 'center',
        customHeaderHtml: '',
        organizationTitle: 'FALLBACK_KCN_TITLE',
        organizationSubtitle: 'FALLBACK_KCN_SUBTITLE',
      }}
      paper={TRANSLATIONS.ko.paper}
    />
  );
  assert.ok(kcnLogoOnly.includes('data:image/png;base64,CCCC'));
  assert.ok(!kcnLogoOnly.includes('FALLBACK_KCN_SUBTITLE'));
});

test('kr-official renders custom company-info footer while id-dinas omits footer and isolates preset bindings per standard', () => {
  const krWithFooter = renderToStaticMarkup(
    <OfficialDocPaper
      {...props}
      design={{
        ...props.design,
        layoutPreset: 'kr-official',
        footerPresetId: 'kr-footer-company',
        customFooterHtml: '<p style="font-size: 11px; line-height: 1.4">서울특별시 종로구 세종대로 100 · 02-1234-5678</p>',
      }}
      paper={TRANSLATIONS.ko.paper}
    />
  );
  assert.ok(krWithFooter.includes('data-testid="custom-footer-section"'));
  assert.ok(krWithFooter.includes('서울특별시 종로구 세종대로 100'));

  const idWithFooterField = renderToStaticMarkup(
    <OfficialDocPaper
      {...props}
      design={{
        ...props.design,
        layoutPreset: 'id-dinas',
        footerPresetId: 'kr-footer-company',
        customFooterHtml: '<p>SHOULD_NOT_RENDER_IN_ID_DINAS</p>',
      }}
      paper={TRANSLATIONS.id.paper}
    />
  );
  assert.ok(!idWithFooterField.includes('SHOULD_NOT_RENDER_IN_ID_DINAS'));
  assert.ok(!idWithFooterField.includes('data-testid="custom-footer-section"'));

  const library: Pick<DesignLibrary, 'headerPresets' | 'footerPresets' | 'assets'> = {
    headerPresets: [
      {
        id: 'hdr-kr',
        type: 'header',
        name: 'KR Header',
        description: '',
        html: '<p>KR Agency Only</p>',
        createdBy: 'admin',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
      {
        id: 'hdr-id',
        type: 'header',
        name: 'ID Kop Surat',
        description: '',
        html: '<p>PT. KCI · Jl. Sudirman Jakarta</p>',
        createdBy: 'admin',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    ],
    footerPresets: [
      {
        id: 'ftr-kr',
        type: 'footer',
        name: 'KR Company Info Footer',
        description: '',
        html: '<p>서울 본부 · 02-0000-0000</p>',
        createdBy: 'admin',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    ],
    assets: [],
  };

  // Start in kr-official with KR header + KR company-info footer
  let d: DocumentDesign = { ...props.design, layoutPreset: 'kr-official' };
  d = applyHeaderPresetToDesign(d, library.headerPresets[0], library.assets);
  d = applyFooterPresetToDesign(d, library.footerPresets[0], library.assets);
  assert.equal(d.headerPresetId, 'hdr-kr');
  assert.equal(d.footerPresetId, 'ftr-kr');

  // Switch to id-dinas: KR header/footer must NOT leak into id-dinas (defaults to NO_SECTION_PRESET_ID)
  d = switchLayoutPresetDesign(d, 'id-dinas', library);
  assert.equal(d.layoutPreset, 'id-dinas');
  assert.equal(d.headerPresetId, NO_SECTION_PRESET_ID);
  assert.equal(d.footerPresetId, NO_SECTION_PRESET_ID);

  // Rendering with NO_SECTION_PRESET_ID renders neither header nor footer
  const noHeaderFooterMarkup = renderToStaticMarkup(
    <OfficialDocPaper
      {...props}
      design={{
        ...props.design,
        layoutPreset: 'kr-official',
        headerPresetId: NO_SECTION_PRESET_ID,
        footerPresetId: NO_SECTION_PRESET_ID,
        organizationTitle: 'HIDDEN_ORG_TITLE',
        addressLine: 'HIDDEN_ADDR_LINE',
      }}
      paper={TRANSLATIONS.ko.paper}
    />
  );
  assert.ok(!noHeaderFooterMarkup.includes('<header'));
  assert.ok(!noHeaderFooterMarkup.includes('HIDDEN_ORG_TITLE'));
  assert.ok(!noHeaderFooterMarkup.includes('HIDDEN_ADDR_LINE'));

  // Bind ID Kop Surat header; attempting to bind footer in id-dinas is ignored
  d = applyHeaderPresetToDesign(d, library.headerPresets[1], library.assets);
  d = applyFooterPresetToDesign(d, library.footerPresets[0], library.assets);
  assert.equal(d.headerPresetId, 'hdr-id');
  assert.equal(d.footerPresetId, NO_SECTION_PRESET_ID);

  // Switch back to kr-official: KR header & KR footer are restored, ID Kop Surat does NOT leak
  d = switchLayoutPresetDesign(d, 'kr-official', library);
  assert.equal(d.headerPresetId, 'hdr-kr');
  assert.equal(d.footerPresetId, 'ftr-kr');
  assert.equal(d.presetBindings?.['id-dinas']?.headerPresetId, 'hdr-id');
  assert.equal(d.presetBindings?.['id-dinas']?.footerPresetId, undefined);
});

test('header and footer background images render with opacity, fit mode, and full-bleed negative margins', () => {
  const markup = renderToStaticMarkup(
    <OfficialDocPaper
      {...props}
      design={{
        ...props.design,
        layoutPreset: 'kcn-standard',
        density: 'standard',
        headerPresetId: 'hdr-bg',
        customHeaderHtml: '<h1>KCN</h1>',
        headerBgImageUrl: 'data:image/png;base64,HHHH',
        headerBgOpacity: 0.4,
        headerBgFit: 'cover',
        headerBgFullBleed: true,
        footerPresetId: 'ftr-bg',
        customFooterHtml: '<p>Footer Info</p>',
        footerBgImageUrl: 'data:image/png;base64,FFFF',
        footerBgOpacity: 0.65,
        footerBgFit: 'contain',
        footerBgFullBleed: true,
      }}
      paper={TRANSLATIONS.ko.paper}
    />
  );

  assert.ok(markup.includes('data-testid="header-background-layer"'));
  assert.ok(markup.includes('data:image/png;base64,HHHH'));
  assert.ok(markup.includes('opacity:0.4'));
  assert.ok(markup.includes('-mx-11 -mt-11 px-11 py-8'));
  assert.ok(markup.includes('flex flex-col justify-center'));

  assert.ok(markup.includes('data-testid="footer-background-layer"'));
  assert.ok(markup.includes('data:image/png;base64,FFFF'));
  assert.ok(markup.includes('opacity:0.65'));
  assert.ok(markup.includes('object-contain'));
  assert.ok(markup.includes('-mx-11 -mb-11 px-11 pb-11'));
});
