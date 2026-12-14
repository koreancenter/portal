import type {
  DesignLibrary,
  DesignSectionPreset,
  DocumentDesign,
  DocumentTemplate,
  Member,
  MemberGroup,
  OfficialDocument,
  PrivacyAuditEntry,
} from '../types';

export const DEFAULT_MEMBER_GROUPS: MemberGroup[] = [
  { code: 'HQ', name: '서울 본부' },
  { code: 'JKT', name: '자카르타 지부' },
  { code: 'SUB', name: '수라바야 지부' },
  { code: 'DPS', name: '발리 지부' },
  { code: 'PUS', name: '부산 지부' },
];

export const DEFAULT_DOCUMENT_DESIGN: DocumentDesign = {
  layoutPreset: 'kcn-standard',
  headerStyle: 'standard',
  fontStyle: 'sans',
  organizationTitle: '한국센터글로벌네트워크',
  organizationSubtitle: 'KOREAN CENTER GLOBAL NETWORK · portal.koreancenter.net',
  addressLine: '서울특별시 종로구 세종대로 175 · Jl. Jend. Sudirman Kav. 52-53, Jakarta',
  contactLine: 'Tel. +82-2-730-4800 · secretariat@koreancenter.net',
  showSeal: true,
  showApprovalBox: true,
  approvalBoxLabels: ['담당', '팀장', '본부장', '대표'],
  sealLabel: '한국센터글로벌네트워크장인',
  watermarkText: '',
  density: 'standard',
  backgroundOpacity: 0.15,
  backgroundFit: 'cover',
};

export const SEED_HEADER_PRESETS: DesignSectionPreset[] = [
  {
    id: 'hdr-hq-standard',
    type: 'header',
    name: '본부 표준 공문 헤더',
    description: '한국센터글로벌네트워크 중앙본부 공식 국·영문 공문 헤더',
    html:
      '<h2>한국센터글로벌네트워크</h2>' +
      '<p>KOREAN CENTER GLOBAL NETWORK · portal.koreancenter.net</p>',
    logoPosition: 'left',
    logoHeightPx: 48,
    showDivider: true,
    isDefault: true,
    createdBy: 'kcn-admin',
    createdAt: '2026-01-10T00:00:00Z',
    updatedAt: '2026-01-10T00:00:00Z',
  },
  {
    id: 'hdr-diplomatic-center',
    type: 'header',
    name: '대외 협력 서한 헤더 (중앙 정렬)',
    description: '공식 초청장·대외 협력 공문용 중앙 정렬 레터헤드',
    html:
      '<h1 style="text-align: center">한국센터글로벌네트워크</h1>' +
      '<p style="text-align: center"><strong>KOREAN CENTER GLOBAL NETWORK</strong></p>' +
      '<p style="text-align: center">서울특별시 종로구 세종대로 175 · Jakarta Selatan, Indonesia</p>',
    logoPosition: 'center',
    logoHeightPx: 54,
    showDivider: true,
    isDefault: false,
    createdBy: 'kcn-admin',
    createdAt: '2026-01-10T00:00:00Z',
    updatedAt: '2026-01-10T00:00:00Z',
  },
  {
    id: 'hdr-jakarta-branch',
    type: 'header',
    name: '자카르타 지부 공문 헤더',
    description: '인도네시아 자카르타 거점 대내외 발신 공문용 헤더',
    html:
      '<h2>KCN Indonesia · Jakarta Center</h2>' +
      '<p>Jaringan Global Pusat Korea · Jl. Jend. Sudirman Kav. 52-53, Jakarta</p>',
    logoPosition: 'left',
    logoHeightPx: 44,
    showDivider: true,
    isDefault: false,
    createdBy: 'kcn-admin',
    createdAt: '2026-01-10T00:00:00Z',
    updatedAt: '2026-01-10T00:00:00Z',
  },
];

export const SEED_FOOTER_PRESETS: DesignSectionPreset[] = [
  {
    id: 'ftr-hq-standard',
    type: 'footer',
    name: '본부 표준 공문 푸터',
    description: '서울 본부 및 자카르타 지부 주소·대표 연락처 표기',
    html:
      '<p style="text-align: center">서울특별시 종로구 세종대로 175 · Jl. Jend. Sudirman Kav. 52-53, Jakarta</p>' +
      '<p style="text-align: center">Tel. +82-2-730-4800 · secretariat@koreancenter.net · portal.koreancenter.net</p>',
    logoPosition: 'left',
    logoHeightPx: 28,
    showDivider: true,
    isDefault: true,
    createdBy: 'kcn-admin',
    createdAt: '2026-01-10T00:00:00Z',
    updatedAt: '2026-01-10T00:00:00Z',
  },
  {
    id: 'ftr-confidential-notice',
    type: 'footer',
    name: '대외비 보안 고지 푸터',
    description: '무단 복제·재배포 금지 및 개인정보보호 법령 고지 포함',
    html:
      '<p style="text-align: center"><strong>[대외비 안내]</strong> 본 공문은 지정된 수신처에 한해 열람 가능하며, 사전 승인 없는 복제·전달·외부 게시를 금합니다.</p>' +
      '<p style="text-align: center">한국센터글로벌네트워크 사무국 · secretariat@koreancenter.net (Korea PIPA &amp; Indonesia UU PDP 준수)</p>',
    logoPosition: 'left',
    logoHeightPx: 28,
    showDivider: true,
    isDefault: false,
    createdBy: 'kcn-admin',
    createdAt: '2026-01-10T00:00:00Z',
    updatedAt: '2026-01-10T00:00:00Z',
  },
];

export const DEFAULT_DESIGN_LIBRARY: DesignLibrary = {
  headerPresets: SEED_HEADER_PRESETS,
  footerPresets: SEED_FOOTER_PRESETS,
  assets: [],
  defaultDesign: DEFAULT_DOCUMENT_DESIGN,
};

export const SEED_MEMBERS: Member[] = [
  {
    id: 'mem-hq-001',
    loginId: 'kcn-hq-001',
    fullName: '이현우',
    email: 'hyunwoo.lee@koreancenter.net',
    phone: '+82-10-4820-1102',
    organization: '한국센터글로벌네트워크 중앙본부',
    branchCode: 'HQ',
    branchName: '서울 본부',
    title: '대표이사',
    role: 'approver',
    status: 'active',
    jurisdiction: 'KR',
    consentPipa: true,
    consentUuPdp: true,
    consentCrossBorder: true,
    consentRecordedAt: '2026-01-12T09:00:00Z',
    retentionUntil: '2029-01-12',
    createdAt: '2026-01-12T09:00:00Z',
    updatedAt: '2026-01-12T09:00:00Z',
  },
  {
    id: 'mem-hq-002',
    loginId: 'kcn-hq-002',
    fullName: '김서연',
    email: 'seoyeon.kim@koreancenter.net',
    phone: '+82-10-9124-3348',
    organization: '한국센터글로벌네트워크 중앙본부',
    branchCode: 'HQ',
    branchName: '서울 본부',
    title: '사무국장',
    role: 'approver',
    status: 'active',
    jurisdiction: 'GLOBAL',
    consentPipa: true,
    consentUuPdp: true,
    consentCrossBorder: true,
    consentRecordedAt: '2026-01-14T10:15:00Z',
    retentionUntil: '2029-01-14',
    createdAt: '2026-01-14T10:15:00Z',
    updatedAt: '2026-01-14T10:15:00Z',
  },
  {
    id: 'mem-jkt-001',
    loginId: 'kcn-jkt-001',
    fullName: 'Budi Santoso',
    email: 'budi.santoso@koreancenter.net',
    phone: '+62-812-8840-2190',
    organization: 'KCN Indonesia · Jakarta Center',
    branchCode: 'JKT',
    branchName: '자카르타 지부',
    title: 'Chapter Director',
    role: 'approver',
    status: 'active',
    jurisdiction: 'ID',
    consentPipa: true,
    consentUuPdp: true,
    consentCrossBorder: true,
    consentRecordedAt: '2026-02-03T04:30:00Z',
    retentionUntil: '2029-02-03',
    createdAt: '2026-02-03T04:30:00Z',
    updatedAt: '2026-02-03T04:30:00Z',
  },
  {
    id: 'mem-sub-001',
    loginId: 'kcn-sub-001',
    fullName: 'Dewi Lestari',
    email: 'dewi.lestari@koreancenter.net',
    phone: '+62-811-3209-6651',
    organization: 'KCN Indonesia · Surabaya Hub',
    branchCode: 'SUB',
    branchName: '수라바야 지부',
    title: 'Program Coordinator',
    role: 'member',
    status: 'active',
    jurisdiction: 'ID',
    consentPipa: true,
    consentUuPdp: true,
    consentCrossBorder: true,
    consentRecordedAt: '2026-03-19T06:00:00Z',
    retentionUntil: '2029-03-19',
    createdAt: '2026-03-19T06:00:00Z',
    updatedAt: '2026-03-19T06:00:00Z',
  },
  {
    id: 'mem-pus-001',
    loginId: 'kcn-pus-001',
    fullName: '박지훈',
    email: 'jihoon.park@koreancenter.net',
    phone: '+82-10-6305-7721',
    organization: '한국센터 부산협력센터',
    branchCode: 'PUS',
    branchName: '부산 지부',
    title: '대외협력 팀장',
    role: 'member',
    status: 'active',
    jurisdiction: 'KR',
    consentPipa: true,
    consentUuPdp: false,
    consentCrossBorder: true,
    consentRecordedAt: '2026-04-08T02:20:00Z',
    retentionUntil: '2029-04-08',
    createdAt: '2026-04-08T02:20:00Z',
    updatedAt: '2026-04-08T02:20:00Z',
  },
];

export const SEED_TEMPLATES: DocumentTemplate[] = [
  {
    id: 'tpl-cooperation',
    name: '대외 협조 요청 공문',
    category: '협조요청',
    description: '지부 및 협력기관 대상 행사·행정 협조 요청 표준 양식',
    defaultTitle: '2026 하반기 한-인니 네트워크 교류 행사 협조 요청',
    securityLevel: 'internal',
    tags: ['Cooperation', 'Notice'],
    isSystem: true,
    createdAt: '2026-01-10T00:00:00Z',
    design: { ...DEFAULT_DOCUMENT_DESIGN, headerStyle: 'standard', fontStyle: 'sans' },
    bodyHtml:
      '<p>1. 귀 기관(지부)의 무궁한 발전을 기원합니다.</p>' +
      '<p>2. 한국센터글로벌네트워크는 한-인도네시아 회원 간 교류 확대를 위하여 아래와 같이 정기 협력 행사를 개최하고자 하오니 적극적인 협조를 부탁드립니다.</p>' +
      '<table><thead><tr><th>구분</th><th>세부 내용</th><th>비고</th></tr></thead><tbody><tr><td>행사명</td><td>한-인니 글로벌 멤버십 포럼</td><td>온·오프라인 병행</td></tr><tr><td>일시</td><td>2026년 12월 10일(목) 14:00</td><td>KST / WIB 병기</td></tr><tr><td>협조사항</td><td>지부별 참가 회원 명단 회신</td><td>12월 3일까지</td></tr></tbody></table>' +
      '<p>3. 회신 및 문의사항은 본부 사무국(secretariat@koreancenter.net)으로 전달해 주시기 바랍니다. 끝.</p>',
  },
  {
    id: 'tpl-invitation',
    name: '공식 초청장 (Diplomatic)',
    category: '초청',
    description: '명조 서체 및 대외 서한 양식의 공식 행사 초청 공문',
    defaultTitle: '한국센터글로벌네트워크 연례 만찬 및 협력 포럼 공식 초청',
    securityLevel: 'public',
    tags: ['Invitation'],
    isSystem: true,
    createdAt: '2026-01-10T00:00:00Z',
    design: { ...DEFAULT_DOCUMENT_DESIGN, headerStyle: 'diplomatic', fontStyle: 'serif' },
    bodyHtml:
      '<p>존경하는 회원 및 협력 기관장님께,</p>' +
      '<p>올 한 해 한국센터글로벌네트워크의 비전에 함께해 주신 깊은 신뢰와 성원에 진심으로 감사드립니다.</p>' +
      '<p>한국과 인도네시아를 비롯한 글로벌 거점 회원님들을 모시고 다가오는 2027년 공동 사업 계획을 논의하는 공식 초청의 자리를 마련하였습니다.</p>' +
      '<ul><li>일시: 2026년 12월 18일(금) 18:00</li><li>장소: 서울 본부 컨퍼런스 홀 / 자카르타 센터 동시 연결</li><li>참석 회신: 포털 수발함 또는 공식 회신 링크</li></ul>' +
      '<p>바쁘신 일정 중에도 부디 참석하시어 자리를 빛내 주시기를 정중히 청합니다.</p>',
  },
  {
    id: 'tpl-notice-bilingual',
    name: '한·영·인니 정기총회 소집 통지',
    category: '총회통지',
    description: '한국어·영어·인도네시아어 병기 정기총회 및 안건 통지문',
    defaultTitle: '제4차 정기총회 소집 통지 / Notice of Annual General Meeting',
    securityLevel: 'confidential',
    tags: ['Confidential', 'Notice'],
    isSystem: true,
    createdAt: '2026-01-10T00:00:00Z',
    design: {
      ...DEFAULT_DOCUMENT_DESIGN,
      headerStyle: 'minimal',
      fontStyle: 'sans',
      watermarkText: 'MEMBER ONLY · 대외비',
    },
    bodyHtml:
      '<h2>1. 정기총회 개최 안내 (KR / EN / ID)</h2>' +
      '<p>정관 제14조에 의거하여 제4차 정기총회를 아래와 같이 소집합니다. / Pursuant to Article 14 of the Charter, the 4th Annual General Meeting is hereby convened. / Sesuai Pasal 14 Anggaran Dasar, Rapat Umum Anggota ke-4 akan diselenggarakan sebagai berikut.</p>' +
      '<ol><li>2026년도 사업 실적 및 결산 승인</li><li>2027년도 한-인니 지부 공동 예산안 심의</li><li>개인정보보호(PIPA · UU PDP) 운영 규정 개정</li></ol>' +
      '<p>본 문서는 정회원 전용 대외비 문서로 무단 외부 배포를 금합니다. 끝.</p>',
  },
];

export const SEED_DOCUMENTS: OfficialDocument[] = [
  {
    id: 'doc-2026-0001',
    docNumber: 'KCN-HQ-2026-0001',
    branchCode: 'HQ',
    direction: 'outbound',
    category: '협조요청',
    tags: ['Urgent', 'Confidential'],
    title: '2026 하반기 자카르타·수라바야 지부 회원 명부 현행화 및 UU PDP 동의 갱신 요청',
    senderName: '김서연',
    senderOrg: '한국센터글로벌네트워크 중앙본부',
    recipientName: 'Budi Santoso',
    recipientOrg: 'KCN Indonesia · Jakarta Center',
    recipientEmail: 'budi.santoso@koreancenter.net',
    recipientMemberIds: ['mem-jkt-001', 'mem-sub-001'],
    ccLine: '부산 지부, 수라바야 지부',
    bodyHtml:
      '<p>1. 귀 지부의 지속적인 활동과 노고에 감사드립니다.</p>' +
      '<p>2. 대한민국 개인정보보호법(PIPA) 및 인도네시아 개인정보보호법(UU PDP No. 27 Tahun 2022) 준수 강화를 위하여, 2026년 4분기 기준 각 지부 회원 명부 현행화 및 국외 이전 동의 이력을 점검하고자 합니다.</p>' +
      '<table><thead><tr><th>점검 항목</th><th>대상 지부</th><th>완료 기한</th></tr></thead><tbody><tr><td>회원 연락처 및 직책 갱신</td><td>자카르타 · 수라바야</td><td>2026-12-05</td></tr><tr><td>국외 이전(KR↔ID) 동의 기록 확인</td><td>전 지부</td><td>2026-12-10</td></tr></tbody></table>' +
      '<p>3. 포털 내 회원 명부 메뉴에서 검토 후 회신 공문을 발송해 주시기 바랍니다. 끝.</p>',
    securityLevel: 'confidential',
    status: 'pending_approval',
    design: {
      ...DEFAULT_DOCUMENT_DESIGN,
      watermarkText: 'CONFIDENTIAL · 대외비',
    },
    approvalSteps: [
      {
        order: 1,
        roleLabel: '검토',
        approverId: 'mem-hq-002',
        approverName: '김서연',
        status: 'approved',
        comment: '개인정보보호 법령 조항 검토 완료',
        actedAt: '2026-11-24T04:15:00Z',
      },
      {
        order: 2,
        roleLabel: '결재',
        approverId: 'mem-hq-001',
        approverName: '이현우',
        status: 'pending',
      },
    ],
    attachments: [],
    dispatches: [],
    versions: [
      {
        id: 'ver-doc-2026-0001-v2',
        versionNumber: 2,
        docNumber: 'KCN-HQ-2026-0001',
        title: '2026 하반기 자카르타·수라바야 지부 회원 명부 현행화 및 UU PDP 동의 갱신 요청',
        category: '협조요청',
        tags: ['Urgent', 'Confidential'],
        senderName: '김서연',
        senderOrg: '한국센터글로벌네트워크 중앙본부',
        recipientName: 'Budi Santoso',
        recipientOrg: 'KCN Indonesia · Jakarta Center',
        recipientEmail: 'budi.santoso@koreancenter.net',
        ccLine: '부산 지부, 수라바야 지부',
        bodyHtml:
          '<p>1. 귀 지부의 지속적인 활동과 노고에 감사드립니다.</p>' +
          '<p>2. 대한민국 개인정보보호법(PIPA) 및 인도네시아 개인정보보호법(UU PDP No. 27 Tahun 2022) 준수 강화를 위하여, 2026년 4분기 기준 각 지부 회원 명부 현행화 및 국외 이전 동의 이력을 점검하고자 합니다.</p>' +
          '<table><thead><tr><th>점검 항목</th><th>대상 지부</th><th>완료 기한</th></tr></thead><tbody><tr><td>회원 연락처 및 직책 갱신</td><td>자카르타 · 수라바야</td><td>2026-12-05</td></tr><tr><td>국외 이전(KR↔ID) 동의 기록 확인</td><td>전 지부</td><td>2026-12-10</td></tr></tbody></table>' +
          '<p>3. 포털 내 회원 명부 메뉴에서 검토 후 회신 공문을 발송해 주시기 바랍니다. 끝.</p>',
        securityLevel: 'confidential',
        status: 'pending_approval',
        design: {
          ...DEFAULT_DOCUMENT_DESIGN,
          watermarkText: 'CONFIDENTIAL · 대외비',
        },
        savedBy: 'kcn-hq-002',
        savedAt: '2026-11-24T04:15:00Z',
        changeSummary: 'Updated Title, Body, Security',
      },
      {
        id: 'ver-doc-2026-0001-v1',
        versionNumber: 1,
        docNumber: 'KCN-HQ-2026-0001',
        title: '2026 하반기 자카르타 지부 회원 명부 현행화 협조 요청 (초안)',
        category: '협조요청',
        tags: ['Cooperation'],
        senderName: '김서연',
        senderOrg: '한국센터글로벌네트워크 중앙본부',
        recipientName: 'Budi Santoso',
        recipientOrg: 'KCN Indonesia · Jakarta Center',
        recipientEmail: 'budi.santoso@koreancenter.net',
        ccLine: '수라바야 지부',
        bodyHtml:
          '<p>1. 귀 지부의 발전을 기원합니다.</p>' +
          '<p>2. 2026년 하반기 자카르타 지부 회원 명부 현행화를 요청드립니다. 완료 기한은 2026년 12월 5일까지입니다.</p>' +
          '<p>3. 세부 문의는 본부 사무국으로 연락해 주시기 바랍니다. 끝.</p>',
        securityLevel: 'internal',
        status: 'draft',
        design: {
          ...DEFAULT_DOCUMENT_DESIGN,
          watermarkText: '',
        },
        savedBy: 'kcn-hq-002',
        savedAt: '2026-11-24T03:40:00Z',
        changeSummary: 'Initial draft',
      },
    ],
    createdBy: 'kcn-hq-002',
    createdAt: '2026-11-24T03:40:00Z',
    updatedAt: '2026-11-24T04:15:00Z',
  },
  {
    id: 'doc-2026-0002',
    docNumber: 'KCN-HQ-2026-0002',
    branchCode: 'HQ',
    direction: 'outbound',
    category: '초청',
    tags: ['Invitation', 'Cooperation'],
    title: '2026 한국센터글로벌네트워크 연례 협력 포럼 공식 초청장',
    senderName: '이현우',
    senderOrg: '한국센터글로벌네트워크 중앙본부',
    recipientName: '전 지부 회원 및 협력기관장',
    recipientOrg: '한국센터글로벌네트워크 전 지부',
    recipientEmail: 'budi.santoso@koreancenter.net',
    recipientMemberIds: ['mem-jkt-001', 'mem-sub-001', 'mem-pus-001'],
    ccLine: '중앙본부 사무국',
    bodyHtml:
      '<p>존경하는 한국센터글로벌네트워크 회원 여러분께,</p>' +
      '<p>한국과 인도네시아를 잇는 민간 협력과 교육·문화 교류의 성과를 공유하고 2027년 공동 의제를 논의하기 위해 연례 협력 포럼을 개최합니다.</p>' +
      '<ul><li>일시: 2026년 12월 18일(금) 14:00 KST (12:00 WIB)</li><li>방식: 서울 본부 현장 및 자카르타 센터 화상 연계</li><li>주요 의제: 2027 지부 공동 프로젝트 및 멤버십 포털 고도화</li></ul>' +
      '<p>참석 가능 여부를 12월 11일까지 회신해 주시기 바랍니다. 끝.</p>',
    securityLevel: 'internal',
    status: 'sent',
    design: {
      ...DEFAULT_DOCUMENT_DESIGN,
      headerStyle: 'diplomatic',
      fontStyle: 'serif',
    },
    approvalSteps: [
      {
        order: 1,
        roleLabel: '검토',
        approverId: 'mem-hq-002',
        approverName: '김서연',
        status: 'approved',
        comment: '일정 확인 완료',
        actedAt: '2026-11-20T05:00:00Z',
      },
      {
        order: 2,
        roleLabel: '결재',
        approverId: 'mem-hq-001',
        approverName: '이현우',
        status: 'approved',
        comment: '승인 및 배포 허가',
        actedAt: '2026-11-20T06:20:00Z',
      },
    ],
    attachments: [],
    dispatches: [
      {
        id: 'disp-001',
        channel: 'portal',
        target: '전 지부 회원 (3명)',
        dispatchedBy: 'kcn-hq-002',
        dispatchedAt: '2026-11-20T06:30:00Z',
        status: 'delivered',
      },
      {
        id: 'disp-002',
        channel: 'email',
        target: 'budi.santoso@koreancenter.net',
        dispatchedBy: 'kcn-hq-002',
        dispatchedAt: '2026-11-20T06:32:00Z',
        status: 'delivered',
      },
    ],
    versions: [
      {
        id: 'ver-doc-2026-0002-v2',
        versionNumber: 2,
        docNumber: 'KCN-HQ-2026-0002',
        title: '2026 한국센터글로벌네트워크 연례 협력 포럼 공식 초청장',
        category: '초청',
        tags: ['Invitation', 'Cooperation'],
        senderName: '이현우',
        senderOrg: '한국센터글로벌네트워크 중앙본부',
        recipientName: '전 지부 회원 및 협력기관장',
        recipientOrg: '한국센터글로벌네트워크 전 지부',
        recipientEmail: 'budi.santoso@koreancenter.net',
        ccLine: '중앙본부 사무국',
        bodyHtml:
          '<p>존경하는 한국센터글로벌네트워크 회원 여러분께,</p>' +
          '<p>한국과 인도네시아를 잇는 민간 협력과 교육·문화 교류의 성과를 공유하고 2027년 공동 의제를 논의하기 위해 연례 협력 포럼을 개최합니다.</p>' +
          '<ul><li>일시: 2026년 12월 18일(금) 14:00 KST (12:00 WIB)</li><li>방식: 서울 본부 현장 및 자카르타 센터 화상 연계</li><li>주요 의제: 2027 지부 공동 프로젝트 및 멤버십 포털 고도화</li></ul>' +
          '<p>참석 가능 여부를 12월 11일까지 회신해 주시기 바랍니다. 끝.</p>',
        securityLevel: 'internal',
        status: 'sent',
        design: {
          ...DEFAULT_DOCUMENT_DESIGN,
          headerStyle: 'diplomatic',
          fontStyle: 'serif',
        },
        savedBy: 'kcn-hq-002',
        savedAt: '2026-11-20T06:20:00Z',
        changeSummary: 'Updated Design, Body',
      },
      {
        id: 'ver-doc-2026-0002-v1',
        versionNumber: 1,
        docNumber: 'KCN-HQ-2026-0002',
        title: '2026 연례 협력 포럼 초청 안내 (1차 초안)',
        category: '초청',
        tags: ['Invitation'],
        senderName: '이현우',
        senderOrg: '한국센터글로벌네트워크 중앙본부',
        recipientName: '전 지부 회원',
        recipientOrg: '한국센터글로벌네트워크 전 지부',
        recipientEmail: 'budi.santoso@koreancenter.net',
        ccLine: '중앙본부 사무국',
        bodyHtml:
          '<p>회원 여러분께,</p>' +
          '<p>2026년 12월 중 연례 협력 포럼을 개최할 예정입니다. 세부 일정은 확정 후 재안내 드리겠습니다.</p>',
        securityLevel: 'internal',
        status: 'draft',
        design: {
          ...DEFAULT_DOCUMENT_DESIGN,
          headerStyle: 'standard',
          fontStyle: 'sans',
        },
        savedBy: 'kcn-hq-002',
        savedAt: '2026-11-20T04:00:00Z',
        changeSummary: 'Initial draft',
      },
    ],
    createdBy: 'kcn-hq-002',
    createdAt: '2026-11-20T04:00:00Z',
    updatedAt: '2026-11-20T06:32:00Z',
    issuedAt: '2026-11-20T06:30:00Z',
  },
  {
    id: 'doc-2026-0003',
    docNumber: 'KCN-JKT-2026-0001',
    branchCode: 'JKT',
    direction: 'inbound',
    category: '보고',
    tags: ['Meeting Minutes', 'Jakarta'],
    title: 'Laporan Kegiatan Triwulan IV · 자카르타 지부 4분기 사업 실적 보고',
    senderName: 'Budi Santoso',
    senderOrg: 'KCN Indonesia · Jakarta Center',
    recipientName: '김서연',
    recipientOrg: '한국센터글로벌네트워크 중앙본부',
    recipientEmail: 'seoyeon.kim@koreancenter.net',
    recipientMemberIds: ['mem-hq-001', 'mem-hq-002'],
    ccLine: '수라바야 지부',
    bodyHtml:
      '<p>Dengan hormat / 안녕하십니까,</p>' +
      '<p>자카르타 지부의 2026년 4분기 한국어·문화 교류 프로그램 및 현지 협력기관 미팅 결과를 아래와 같이 보고드립니다.</p>' +
      '<ol><li>인도네시아 대학 한국학 연계 세미나 개최 (참석 140명)</li><li>수라바야 거점 신규 회원 6명 사전 심사 완료</li><li>현지 UU PDP 개인정보 보호 내부 점검 완료</li></ol>' +
      '<p>세부 정산 내역은 포털 첨부파일을 참조해 주시기 바랍니다. Terima kasih.</p>',
    securityLevel: 'internal',
    status: 'received',
    design: {
      ...DEFAULT_DOCUMENT_DESIGN,
      headerStyle: 'minimal',
      organizationTitle: 'KCN Indonesia · Jakarta Center',
      organizationSubtitle: 'JARINGAN GLOBAL PUSAT KOREA · portal.koreancenter.net',
      showSeal: false,
    },
    approvalSteps: [],
    attachments: [],
    dispatches: [
      {
        id: 'disp-003',
        channel: 'portal',
        target: '한국센터글로벌네트워크 중앙본부',
        dispatchedBy: 'kcn-jkt-001',
        dispatchedAt: '2026-11-22T07:10:00Z',
        status: 'viewed',
      },
    ],
    versions: [
      {
        id: 'ver-doc-2026-0003-v1',
        versionNumber: 1,
        docNumber: 'KCN-JKT-2026-0001',
        title: 'Laporan Kegiatan Triwulan IV · 자카르타 지부 4분기 사업 실적 보고',
        category: '보고',
        tags: ['Meeting Minutes', 'Jakarta'],
        senderName: 'Budi Santoso',
        senderOrg: 'KCN Indonesia · Jakarta Center',
        recipientName: '김서연',
        recipientOrg: '한국센터글로벌네트워크 중앙본부',
        recipientEmail: 'seoyeon.kim@koreancenter.net',
        ccLine: '수라바야 지부',
        bodyHtml:
          '<p>Dengan hormat / 안녕하십니까,</p>' +
          '<p>자카르타 지부의 2026년 4분기 한국어·문화 교류 프로그램 및 현지 협력기관 미팅 결과를 아래와 같이 보고드립니다.</p>' +
          '<ol><li>인도네시아 대학 한국학 연계 세미나 개최 (참석 140명)</li><li>수라바야 거점 신규 회원 6명 사전 심사 완료</li><li>현지 UU PDP 개인정보 보호 내부 점검 완료</li></ol>' +
          '<p>세부 정산 내역은 포털 첨부파일을 참조해 주시기 바랍니다. Terima kasih.</p>',
        securityLevel: 'internal',
        status: 'received',
        design: {
          ...DEFAULT_DOCUMENT_DESIGN,
          headerStyle: 'minimal',
          organizationTitle: 'KCN Indonesia · Jakarta Center',
          organizationSubtitle: 'JARINGAN GLOBAL PUSAT KOREA · portal.koreancenter.net',
          showSeal: false,
        },
        savedBy: 'kcn-jkt-001',
        savedAt: '2026-11-22T07:05:00Z',
        changeSummary: 'Initial received document',
      },
    ],
    createdBy: 'kcn-jkt-001',
    createdAt: '2026-11-22T07:05:00Z',
    updatedAt: '2026-11-22T07:10:00Z',
    issuedAt: '2026-11-22T07:10:00Z',
  },
];

export const SEED_AUDIT_LOGS: PrivacyAuditEntry[] = [
  {
    id: 'aud-001',
    actorLoginId: 'kcn-admin',
    action: 'member_created',
    targetId: 'mem-jkt-001',
    detail: 'Issued admin-managed login ID kcn-jkt-001 with PIPA + UU PDP + KR↔ID consent',
    jurisdiction: 'ID',
    timestamp: '2026-11-20T03:00:00Z',
  },
  {
    id: 'aud-002',
    actorLoginId: 'kcn-hq-002',
    action: 'doc_dispatched',
    targetId: 'doc-2026-0002',
    detail: 'Dispatched KCN-HQ-2026-0002 via Portal & Email channels',
    jurisdiction: 'GLOBAL',
    timestamp: '2026-11-20T06:32:00Z',
  },
];
