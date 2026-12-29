# ROADMAP.md — KCN Membership Portal 개발 로드맵

> **대상 서비스**: Korean Center Global Network Membership Portal (`portal.koreancenter.net`)  
> **관련 문서**: [SPEC.md](./SPEC.md) · [DESIGN.md](./DESIGN.md)

---

## 1. 지금까지 마무리한 작업들 (Completed Milestones)

### Phase 0 · 기반 인프라, 인증 및 개인정보 보호
- [x] **Local-First + Cloudflare 풀스택 아키텍처 구축**: React 19, Vite 8, Tailwind CSS v4, IndexedDB(`kcn_portal_local_v2`) 사용자 격리 캐시, Cloudflare Pages Functions + D1 + R2 연동 (`0001_init.sql`)
- [x] **Zero-Cookie 인증 및 세션 보안**: Bearer 토큰 기반 인증(`credentials: 'omit'`), 최초 관리자 부트스트랩, 비밀번호 재설정 토큰(`0006`), 세션 폐기(`0008`), 임시 비밀번호 강제 교체(`0009`), CSP 헤더 보강
- [x] **K-PIPA & 인도네시아 UU PDP 컴플라이언스**: 회원 PII 마스킹(이메일·전화번호·이름), 관할별 동의 검증(`KR`/`ID`/`GLOBAL`), 잊힐 권리(익명화), 데이터 내보내기, 감사 로그(`PrivacyAuditEntry`)
- [x] **성능 및 PWA 최적화**: Lighthouse 최적화, 엔트리 CSS 인라인 빌드, `react-vendor`/`tiptap-vendor` 청크 분할, `vite-plugin-pwa`(Vite 8 대응) 및 오프라인 인디케이터

### Phase 1 · 다국어 공식 공문서 작성기 및 협업 워크플로우
- [x] **Tiptap v3 공문서 에디터 고도화**: 표 리사이징(`TableControls`), 텍스트 색상(`TextColorPicker`), 다단계 들여쓰기(`BlockIndent`), 탭 공백(`TabSpaces`), 한국/인도네시아/로마/개요 다단계 목록(`documentLists.css`), 음성 받아쓰기(`speechDictation`)
- [x] **다국어 공문서 (`ko` / `en` / `id`)**: 언어별 독립 제목·본문 작성, 뷰어 언어 전환(`DocumentLanguageSwitcher`), 자동 저장 및 버전 스냅샷 다국어 지원(`0010`)
- [x] **공문서 조판 및 출력**: 3대 레이아웃 프리셋(`kcn-standard`, `kr-official`, `id-dinas` / `Surat Dinas`), A4 실시간 페이지네이션(`a4Pagination`), 줌 프리뷰(`ZoomablePaperStage`), `@media print` 1:1 인쇄 및 PDF 출력
- [x] **전자결재 · 협업 · 버전 · 발송**: 다단계 결재선 및 승인 시 직인/QR 잠금 해제, 검토 스레드(댓글·제안·작업·멘션) 및 인앱 알림(`0011`), 문서별 접근 제어(`restricted`), 버전 히스토리/복원(`0002`), 태그(`0003`), 보관 상태(`0004`), 일괄 작업, R2 첨부파일 단일 문서 소유권 격리(`0014`), 보안 공유 링크 및 진위 검증 QR

### Phase 2 · 디자인 시스템 및 디자인 스튜디오
- [x] **5종 테마 시스템**: Ink Night(다크) + 한국의 사계절(`spring`/`summer`/`autumn`/`winter`), WCAG AA 대비 및 `ThemePalettePicker`
- [x] **공통 UI 프리미티브 표준화**: `Button`, `Badge`, `Input`, `Select`, `Modal`, `PageHeader`, `SectionCard` 구축
- [x] **디자인 스튜디오 & 그룹별 디자인 라이브러리**: 공용 + 그룹별 머리글/바닥글 프리셋, 로고·직인·배경 에셋, 그룹별 기본 디자인 설정(`0007`, `0015`)

### Phase 3 · 조직 운영 (그룹 · 회원 · 공지 · 일정)
- [x] **그룹 RBAC 및 디렉터리 공개 범위**: 그룹별 역할(`group_admin`, `approver`, `author`, `viewer`), 디렉터리 공개 모드(`all`, `own_group`, `custom`, `selected_groups`), 일괄 멤버십 관리 및 그룹 관리 UI(`0005`, `0013`, `0017`)
- [x] **회원 관리 고도화**: 관리자/그룹 관리자 권한 제한 기반 회원 정보 수정, 계정 사후 발급, 그룹 선택 모달 개선
- [x] **공지사항 (`AnnouncementsPanel`)**: 리치 텍스트 공지, 조직/그룹 대상 지정, 중요도·고정·예약 게시·만료·읽음 상태(`0012`)
- [x] **일정 관리 (`ScheduleView`)**: 조직/그룹 일정, 종일/시간 지정, 타임존, 공문서 연결, IndexedDB 범위 캐싱(`0016`)
- [x] **문서화**: [SPEC.md](./SPEC.md), [DESIGN.md](./DESIGN.md) 작성 완료

---

## 2. 향후 추가 작업 개요 (Upcoming Roadmap)

| 순번 | 마일스톤 | 핵심 목표 | 예상 DB 마이그레이션 |
| :---: | --- | --- | --- |
| **A** | **재정 관리 (Finance Management)** | 다중 통화(`USD`, `KRW`, `IDR`) 및 통장/현금 분리 잔액 관리, 출납 장부, 주간·월간·분기·연간 결산 | `0018_finance_ledger.sql` |
| **B** | **인보이스 관리 (Invoice Management)** | 등록 회원 대상 글로벌 표준 인보이스 발행, 기존 공문 헤더/푸터 재사용, 다중 통화(`USD`, `KRW`, `IDR`) 지원 | `0019_invoices.sql` |

> **연계 시너지**: 인보이스의 상태가 `paid`(수납 완료)로 전환될 때 재정 관리 원장(통장 또는 현금 수입)으로 원클릭 기장할 수 있도록 두 모듈의 통화·계좌·그룹 스코프 모델을 공통 설계합니다.

---

## 3. 재정 관리 (Finance Management) 상세 계획

### 3.1 핵심 요구사항
1. **지원 통화**: `USD`, `KRW`, `IDR`
   - 통화별 소수점 규격 고정: `USD` 소수점 2자리(센트 단위 정수 저장 또는 고정소수점 검증), `KRW`·`IDR` 정수 단위.
   - 통화별 원장 및 잔액을 분리 집계하여 환율 왜곡 없이 정확한 현금 흐름을 관리(향후 선택적 환산 요약 확장 가능).
2. **장부 기록 항목 (Ledger Schema)**
   - **날짜 (`transactionDate`)**: 거래 발생일 (`YYYY-MM-DD`)
   - **항목 (`category`)**: 수입/지출 계정과목 (예: 회비, 후원금, 행사비, 운영비, 인건비, 임차료, 기타 — 커스텀 항목 관리 지원)
   - **내역 (`description`)**: 상세 적요 및 거래처/메모
   - **수입 (`income`)**: 입금액 (`>= 0`)
   - **지출 (`expense`)**: 출금액 (`>= 0`)
   - **합계 (`netAmount` / 기간 합계)**: 개별/기간 순증감(`수입 - 지출`) 및 구간별 수입 합계·지출 합계
   - **잔액 (`runningBalance`)**: 통화 + 보관처(통장/현금) 기준 시점별 누적 잔액 자동 계산
3. **통장 및 현금 잔액 별도 관리**
   - 보관처 구분(`accountType`): `bank`(통장) vs `cash`(현금).
   - 통화 × 보관처 매트릭스 카드 제공 (예: `KRW 통장` / `KRW 현금`, `IDR 통장` / `IDR 현금`, `USD 통장` / `USD 현금`).
   - 기초 잔액(Opening Balance) 설정 및 통장 ↔ 현금 간 내부 이체(출금/입금 쌍 자동 기록) 지원.
4. **결산 기능 (Periodic Settlement & Reports)**
   - **주간 결산 (Weekly)**: ISO 주차 기준 수입·지출·순증감·기초/기말 잔액
   - **월간 결산 (Monthly)**: 월별 수지 결산표 및 항목별 비중 요약
   - **분기별 결산 (Quarterly)**: Q1~Q4 분기 비교 및 항목별 합계
   - **연간 결산 (Annual)**: 회계연도 전체 월별/분기별 추이 및 연간 결산서
   - 결산 리포트 **A4 인쇄(`@media print`) / PDF 출력 / CSV 내보내기** 지원.

### 3.2 데이터 모델 및 DB 설계 (`0018_finance_ledger.sql`)
- `finance_accounts`: `id`, `group_code`(NULL이면 조직 전체), `name`(예: "본사 KRW 통장", "자카르타 현금"), `account_type` (`bank` | `cash`), `currency` (`USD` | `KRW` | `IDR`), `opening_balance`, `is_active`, `created_at`, `updated_at`
- `finance_transactions`: `id`, `group_code`, `account_id`, `transaction_date`, `category`, `description`, `income_amount`, `expense_amount`, `currency`, `reference_invoice_id`(인보이스 연계용, nullable), `receipt_r2_key`(증빙 첨부, nullable), `created_by`, `created_at`, `updated_at`
- 인덱스: `(group_code, currency, transaction_date)`, `(account_id, transaction_date)`

### 3.3 권한, 감사 및 UI/UX 설계
- **권한**: 루트 `admin` 및 지정된 `group_admin`(해당 그룹 스코프)이 등록·수정·삭제; 승인된 열람자는 조회 및 결산서 출력 가능.
- **감사 로그**: `finance_transaction_created`, `finance_transaction_updated`, `finance_transaction_deleted`, `finance_report_exported` 액션을 `PrivacyAuditEntry`에 기록.
- **UI 구성 (`FinanceView`)**:
  - 사이드바 신규 탭 `재정 관리` (`Wallet` / `Landmark` 아이콘) 추가 및 3개 국어(`ko`/`en`/`id`) 번역.
  - 상단: 통화 필터(`USD` / `KRW` / `IDR`) + 통장/현금 잔액 요약 카드(`tabular-nums` 정렬).
  - 중단: 필터 바(기간, 통장/현금, 항목, 검색어) + 장부 테이블(날짜, 항목, 내역, 수입, 지출, 합계, 잔액).
  - 탭/서브뷰: `출납 장부` | `결산 리포트(주간/월간/분기/연간)` | `계좌/현금 관리`.

### 3.4 구현 체크리스트
- [ ] `src/types.ts`에 재정 도메인 타입 추가 (`CurrencyCode`, `FinanceAccountType`, `FinanceAccount`, `FinanceTransaction`, `FinanceSettlementPeriod`, `FinanceSettlementReport`)
- [ ] `src/utils/finance.ts` + 단위 테스트 (통화 포맷팅, 누적 잔액 계산, 주간/월간/분기/연간 결산 집계, CSV 생성)
- [ ] D1 마이그레이션 `migrations/0018_finance_ledger.sql` 작성 및 적용
- [ ] 백엔드 API 구현 (`functions/api/[[path]].ts`, `server.ts`, `src/lib/apiClient.ts`)
  - `GET / POST / PATCH / DELETE /api/finance/accounts`
  - `GET / POST / PATCH / DELETE /api/finance/transactions`
  - `GET /api/finance/settlement?period=weekly|monthly|quarterly|annual&currency=...`
- [ ] IndexedDB 로컬 캐시(`src/lib/localDb.ts`) 연동
- [ ] `FinanceView` 및 거래 등록/수정 모달, 결산 리포트 인쇄 뷰 구현
- [ ] `ko` / `en` / `id` 다국어 사전 업데이트 및 테스트(`npm test`, `npm run lint`)

---

## 4. 인보이스 관리 (Invoice Management) 상세 계획

### 4.1 핵심 요구사항
1. **등록된 회원 대상 인보이스 발행**
   - 기존 회원 디렉터리(`Member`)에서 수신자를 검색·선택하여 발행.
   - 선택된 회원의 성명(`fullName`), 소속(`organization`), 직함(`title`), 이메일(`email`), 연락처(`phone`), 그룹(`branchCode`) 정보를 `Bill To` 블록에 자동 채움(발행 시점 스냅샷 저장으로 추후 회원 정보 변경/익명화 시에도 원문 보존).
   - 회원별 발행·미납·완납 인보이스 필터링 지원.
2. **기존 공문 헤더와 푸터 재사용**
   - `DesignStudioView`에 저장된 공용 및 그룹별 `DesignLibrary`(`headerPresets`, `footerPresets`, `assets`, `defaultDesign`)를 그대로 선택·적용.
   - `OfficialDocChrome.tsx`의 기존 컴포넌트(`DocLetterhead`, `DocKopSuratHeader`, `DocKrOfficialHeader`, `DocFooterSection`, `DocBackgroundLayers`, `DocSealStamp`)를 재사용하여 조직 브랜드 아이덴티티와 100% 일관된 출력 유지.
3. **지원 통화**: `USD`, `KRW`, `IDR`
   - 인보이스 단위 통화 선택 및 통화 기호/코드(`USD $`, `KRW ₩`, `IDR Rp`)·소수점 자동 적용.
4. **글로벌 표준 인보이스 양식 (Global Standard Invoice Layout)**
   - **상단 식별 영역**:
     - 기존 공문 헤더 (기관 로고, 기관명, 주소, 연락처)
     - 문서 타이틀 (`INVOICE` / `청구서` / `FAKTUR`), Invoice No. (자동 채번 예: `INV-HQ-2026-0001`), Issue Date, Due Date, Currency, Status Badge (`draft` | `issued` | `paid` | `overdue` | `void`)
   - **거래 당사자 영역**:
     - `Bill From` (발행 기관 정보, 사업자/기관 등록번호 선택 입력)
     - `Bill To` (등록 회원 정보 스냅샷)
   - **품목 내역 테이블 (Line Items)**:
     - `#`, `Description` (항목/설명), `Qty` (수량), `Unit Price` (단가), `Amount` (금액)
   - **합계 및 세금 요약 (Totals Block)**:
     - `Subtotal` (소계), `Discount` (할인, 정액/정률 선택), `Tax / VAT / PPN` (세율 % 선택 입력), **`Total Due` (총 청구액)**
   - **결제 안내 및 하단 영역**:
     - `Payment Instructions` (입금 은행, 계좌번호, 예금주, SWIFT/BIC, 결제 기한 및 비고)
     - 공식 직인/대표자 서명 및 진위 검증 QR 코드(선택)
     - 기존 공문 푸터 (`DocFooterSection`)
   - **출력 및 발송**:
     - A4 용지 1:1 미리보기(`kcn-a4-page`), `@media print` 인쇄, PDF 다운로드(`html2canvas-pro` + `jsPDF`), 기존 메일/보안 공유 링크 발송 흐름 재사용.
     - 수납 완료(`paid`) 처리 시 재정 관리 원장(통장/현금 수입)으로 자동 또는 선택 기장.

### 4.2 데이터 모델 및 DB 설계 (`0019_invoices.sql`)
- `invoices`:
  - `id`, `invoice_number` (UNIQUE), `group_code`, `member_id` (REFERENCES `members(id)`), `bill_to_snapshot_json`
  - `currency` (`USD` | `KRW` | `IDR`), `issue_date`, `due_date`, `status` (`draft` | `issued` | `paid` | `overdue` | `void`)
  - `line_items_json`, `subtotal_amount`, `discount_amount`, `tax_rate`, `tax_amount`, `total_amount`
  - `payment_instructions`, `notes`, `design_json` (공문 헤더/푸터/로고/직인 스냅샷)
  - `paid_at`, `paid_account_id`, `linked_transaction_id`, `verification_token`
  - `created_by`, `created_at`, `updated_at`
- 인덱스: `(group_code, status, issue_date)`, `(member_id, issue_date)`

### 4.3 구현 체크리스트
- [ ] `src/types.ts`에 인보이스 도메인 타입 추가 (`InvoiceStatus`, `InvoiceLineItem`, `InvoiceBillToSnapshot`, `Invoice`)
- [ ] `src/utils/invoice.ts` + 단위 테스트 (인보이스 번호 채번, 소계/할인/세금/총액 정밀 계산, 연체 상태 판별)
- [ ] D1 마이그레이션 `migrations/0019_invoices.sql` 작성 및 적용
- [ ] 백엔드 API 구현 (`functions/api/[[path]].ts`, `server.ts`, `src/lib/apiClient.ts`)
  - `GET / POST / PATCH / DELETE /api/invoices`
  - `POST /api/invoices/:id/status` (발행/수납 완료/취소 및 선택적 재정 원장 자동 기장)
  - `POST /api/invoices/:id/dispatch` (이메일/공유 링크 발송)
- [ ] `InvoicePaper.tsx` 구현 (`OfficialDocChrome` 헤더/푸터/직인/배경 컴포넌트 재사용 + 글로벌 표준 인보이스 본문)
- [ ] `InvoicesView.tsx` 구현 (목록·상태 필터·요약 지표 + 작성/편집 폼 + 실시간 A4 미리보기 + 인쇄/PDF)
- [ ] 사이드바 신규 탭 `인보이스` (`Receipt` / `FileSpreadsheet` 아이콘) 및 `ko` / `en` / `id` 다국어 사전 추가
- [ ] 통합 테스트 및 검증 (`npm test`, `npm run lint`, `npm run build`)

---

## 5. 권장 구현 순서 (Execution Order)

1. **공통 통화·금액 유틸리티 먼저 구축** (`USD` / `KRW` / `IDR` 포맷터, 정밀 합산 로직) — 재정 관리와 인보이스 관리가 공유.
2. **재정 관리(Phase A) 우선 구현** — 통장/현금 계좌 모델과 원장·결산 API를 먼저 완성해 두면, 이후 인보이스 수납 완료 시 재정 원장 연동까지 자연스럽게 이어짐.
3. **인보이스 관리(Phase B) 구현** — 기존 `OfficialDocChrome` 헤더/푸터와 `MembersView` 디렉터리, Phase A의 계좌/원장 API를 연결하여 글로벌 표준 인보이스 발행·발송·수납 자동화 완성.
