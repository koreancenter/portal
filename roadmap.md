# ROADMAP.md — KCN Membership Portal 개발 로드맵

> **대상 서비스**: Korean Center Global Network Membership Portal (`portal.koreancenter.net`)  
> **관련 문서**: [SPEC.md](./SPEC.md) · [DESIGN.md](./DESIGN.md)  
> **최종 갱신일**: 2026-12-30

---

## 0. 현재 기능적 완성도 및 완료 공정률 확정

### 확정 완료 공정률: **98%** (Phase 0 ~ Phase E 전 구간 구현 완료 · 실운영 투입 가능)
> **참고**: 모든 계획 기능(공문서 · 디자인 · 그룹/회원 · 공지 · 일정 · 재정 · 인보이스 · 메신저/푸시 · 출퇴근 기록부 · UI/UX 정비 · 백엔드 모듈화)이 1차 완료되었으며, 잔여 2%는 실사용 후 선택적 세부 고도화(재정 내부 이체, 인보이스 이메일 발송 등)입니다.
> **참고**: 메신저(Phase C) 추가 전 기존 포털 범위(Phase 0 ~ Phase B) 기준 완성도는 **96%**로, **실운영(Production) 투입이 가능한 수준**입니다.

| Phase | 영역 | 가중치 | 진척도 | 반영 공정 | 상태 |
| :---: | --- | :---: | :---: | :---: | :---: |
| **Phase 0** | 기반 인프라 · Zero-Cookie 인증 · K-PIPA/UU PDP · PWA | 15% | 100% | 15.0% | 완료 |
| **Phase 1** | 다국어 공문서 작성기 · 전자결재 · 검토 협업 · 발송/QR | 20% | 95% | 19.0% | 완료 (세부 고도화 5%) |
| **Phase 2** | 5종 테마 디자인 시스템 · 그룹별 디자인 스튜디오 | 10% | 100% | 10.0% | 완료 |
| **Phase 3** | 조직 운영 (그룹 RBAC · 공개 범위 · 회원 · 공지 · 일정) | 15% | 100% | 15.0% | 완료 |
| **Phase A** | 재정 관리 (`USD`/`KRW`/`IDR`, 통장·현금, 주/월/분기/연 결산) | 12% | 90% | 10.8% | 1차 완료 (고도화 10%) |
| **Phase B** | 인보이스 관리 (등록 회원, 공문 헤더/푸터, 글로벌 양식) | 10% | 90% | 9.0% | 1차 완료 (고도화 10%) |
| **Phase C** | **메신저 (담당자 지정 · 회의실 · `/` 연동 · 이미지 · 푸시 알림)** | **18%** | **100%** | **18.0%** | **완료 (C-1 ~ C-4)** |
| **Phase D** | **UI/UX 재정비 · 백엔드 최적화 · 5대 품질 점검** | **(통합 반영)** | **100%** | **+1.2%** | **완료** |
| **Phase E** | **직원 출퇴근 기록부 (출퇴근 · 오늘 할 일 · 원격근무 · Geo 미사용)** | **10%** *(확장)* | **100%** | **10.0%** | **완료** |
| **합계** | **전체 로드맵 총 공정률** | **100%** | — | **98.2% (≈ 98%)** | **전 구간 완료** |

### 현재 앱의 기능적 완성도 평가
- **운영 안정성 · 보안 (상)**: Zero-Cookie Bearer 세션, 세션 폐기, 임시 비밀번호 강제 교체, K-PIPA/UU PDP 마스킹·익명화·감사 로그, R2 첨부파일 단일 소유권 격리, Cloudflare D1 쿼리 최적화(N+1 제거) 및 114개 자동화 테스트(`npm test`) 모두 통과.
- **핵심 업무 커버리지 (상)**: 회원 관리 → 그룹 권한 → 다국어 공문서 작성·결재·발송 → 일정·공지 → 다중 통화 재정 장부·결산 → 글로벌 표준 인보이스 발행 및 재정 자동 기장까지 **조직 운영의 전 주기(End-to-End)**가 유기적으로 연결됨.
- **남은 고도화 포인트 (Phase A/B 미세 보완 + Phase C)**:
  - 재정 관리: 통장↔현금 내부 이체, 영수증 R2 증빙 첨부, 세부 UX 보정
  - 인보이스 관리: 이메일/보안 공유 링크 직접 발송, 세부 UX 보정
  - **신규 핵심 축**: 실시간 조직 커뮤니케이션을 위한 **메신저(Phase C)** 구축

---

## 1. 지금까지 마무리한 작업들 (Completed Milestones)

### Phase 0 · 기반 인프라, 인증 및 개인정보 보호 (100%)
- [x] **Local-First + Cloudflare 풀스택 아키텍처 구축**: React 19, Vite 8, Tailwind CSS v4, IndexedDB(`kcn_portal_local_v2`) 사용자 격리 캐시, Cloudflare Pages Functions + D1 + R2 연동 (`0001_init.sql`)
- [x] **Zero-Cookie 인증 및 세션 보안**: Bearer 토큰 기반 인증(`credentials: 'omit'`), 최초 관리자 부트스트랩, 비밀번호 재설정 토큰(`0006`), 세션 폐기(`0008`), 임시 비밀번호 강제 교체(`0009`), CSP 헤더 보강
- [x] **K-PIPA & 인도네시아 UU PDP 컴플라이언스**: 회원 PII 마스킹(이메일·전화번호·이름), 관할별 동의 검증(`KR`/`ID`/`GLOBAL`), 잊힐 권리(익명화), 데이터 내보내기, 감사 로그(`PrivacyAuditEntry`)
- [x] **성능 및 PWA 최적화**: Lighthouse 최적화, 엔트리 CSS 인라인 빌드, `react-vendor`/`lucide-vendor`/`tiptap-vendor` 청크 분할, Workbox 캐시 안전화, D1 `/api/bootstrap` 쿼리 최적화(N+1 제거)

### Phase 1 · 다국어 공식 공문서 작성기 및 협업 워크플로우 (95%)
- [x] **Tiptap v3 공문서 에디터 고도화**: 표 리사이징(`TableControls`), 텍스트 색상(`TextColorPicker`), 다단계 들여쓰기(`BlockIndent`), 탭 공백(`TabSpaces`), 한국/인도네시아/로마/개요 다단계 목록(`documentLists.css`), 음성 받아쓰기(`speechDictation`)
- [x] **다국어 공문서 (`ko` / `en` / `id`)**: 언어별 독립 제목·본문 작성, 뷰어 언어 전환(`DocumentLanguageSwitcher`), 자동 저장 및 버전 스냅샷 다국어 지원(`0010`)
- [x] **공문서 조판 및 출력**: 3대 레이아웃 프리셋(`kcn-standard`, `kr-official`, `id-dinas` / `Surat Dinas`), A4 실시간 페이지네이션(`a4Pagination`), 줌 프리뷰(`ZoomablePaperStage`), `@media print` 1:1 인쇄 및 PDF 출력
- [x] **전자결재 · 협업 · 버전 · 발송**: 다단계 결재선 및 승인 시 직인/QR 잠금 해제, 검토 스레드(댓글·제안·작업·멘션) 및 인앱 알림(`0011`), 문서별 접근 제어(`restricted`), 버전 히스토리/복원(`0002`), 태그(`0003`), 보관 상태(`0004`), 일괄 작업, R2 첨부파일 단일 문서 소유권 격리(`0014`), 보안 공유 링크 및 진위 검증 QR

### Phase 2 · 디자인 시스템 및 디자인 스튜디오 (100%)
- [x] **5종 테마 시스템**: Ink Night(다크) + 한국의 사계절(`spring`/`summer`/`autumn`/`winter`), WCAG AA 대비 및 `ThemePalettePicker`
- [x] **공통 UI 프리미티브 표준화**: `Button`, `Badge`, `Input`, `Select`, `Modal`, `PageHeader`, `SectionCard` 구축
- [x] **디자인 스튜디오 & 그룹별 디자인 라이브러리**: 공용 + 그룹별 머리글/바닥글 프리셋, 로고·직인·배경 에셋, 그룹별 기본 디자인 설정(`0007`, `0015`)

### Phase 3 · 조직 운영 (그룹 · 회원 · 공지 · 일정) (100%)
- [x] **그룹 RBAC 및 디렉터리 공개 범위**: 그룹별 역할(`group_admin`, `approver`, `author`, `viewer`), 디렉터리 공개 모드(`all`, `own_group`, `custom`, `selected_groups`), 일괄 멤버십 관리 및 그룹 관리 UI(`0005`, `0013`, `0017`)
- [x] **회원 관리 고도화**: 관리자/그룹 관리자 권한 제한 기반 회원 정보 수정, 계정 사후 발급, 그룹 선택 모달 개선
- [x] **공지사항 (`AnnouncementsPanel`)**: 리치 텍스트 공지, 조직/그룹 대상 지정, 중요도·고정·예약 게시·만료·읽음 상태(`0012`)
- [x] **일정 관리 (`ScheduleView`)**: 조직/그룹 일정, 종일/시간 지정, 타임존, 공문서 연결, IndexedDB 범위 캐싱(`0016`)
- [x] **문서화**: [SPEC.md](./SPEC.md), [DESIGN.md](./DESIGN.md), [roadmap.md](./roadmap.md) 작성

---

## 2. 마일스톤 개요 (Phase A ~ Phase C)

| 순번 | 마일스톤 | 핵심 목표 | DB 마이그레이션 | 상태 |
| :---: | --- | --- | --- | :---: |
| **A** | **재정 관리 (Finance Management)** | 다중 통화(`USD`, `KRW`, `IDR`) 및 통장/현금 분리 잔액 관리, 출납 장부, 주간·월간·분기·연간 결산 | `0018_finance_ledger.sql` | 1차 완료 (90%) |
| **B** | **인보이스 관리 (Invoice Management)** | 등록 회원 대상 글로벌 표준 인보이스 발행, 기존 공문 헤더/푸터 재사용, 다중 통화(`USD`, `KRW`, `IDR`) 지원, 수납 시 재정 자동 기장 | `0019_invoices.sql` | 1차 완료 (90%) |
| **C** | **메신저 (Messenger & Push)** | 담당자 지정, 회원 목록 DM 연동, 그룹별 회원 패널, 회의실 개설/초대, `/` 공문·일정·인보이스 링크 첨부, 이미지, 데스크탑/모바일 푸시 알림, 이모티콘·보냄/읽음 확인 | `0020_messenger.sql`, `0021_web_push.sql` | 완료 (100%) |

---

## 3. Phase A · 재정 관리 (Finance Management) — 1차 완료 (90%)

### 3.1 구현 완료 내역
- [x] `src/types.ts`에 재정 도메인 타입 추가 (`CurrencyCode`, `FinanceAccountType`, `FinanceAccount`, `FinanceTransaction`, `FinanceSettlementPeriod`, `FinanceSettlementBucket`)
- [x] `src/utils/finance.ts` + 단위 테스트 (통화 포맷팅, 누적 잔액 계산, 주간/월간/분기/연간 결산 집계, UTF-8 BOM CSV 생성)
- [x] D1 마이그레이션 `migrations/0018_finance_ledger.sql` 작성 (기본 통장/현금 6종 시드 포함)
- [x] 백엔드 API 구현 (`functions/api/[[path]].ts`, `server.ts`, `src/lib/apiClient.ts`)
- [x] IndexedDB 로컬 캐시(`src/lib/localDb.ts`) 및 `ko`/`en`/`id` 다국어 사전 연동
- [x] `FinanceView` 구현 (`[공문 작성기]` 하단 `[재정 관리]` 메뉴 배치)

### 3.2 추후 세부 고도화 (잔여 10%)
- [ ] 통장 ↔ 현금 간 내부 이체(출금/입금 쌍 자동 기록) UI
- [ ] 거래별 영수증/증빙 파일 R2 첨부
- [ ] 사용자 피드백 기반 세부 UI/필터 보정

---

## 4. Phase B · 인보이스 관리 (Invoice Management) — 1차 완료 (90%)

### 4.1 구현 완료 내역
- [x] `src/types.ts`에 인보이스 도메인 타입 추가 (`InvoiceStatus`, `InvoiceLineItem`, `InvoiceBillToSnapshot`, `Invoice`)
- [x] `src/utils/invoice.ts` + 단위 테스트 (인보이스 번호 자동 채번, 소계/할인/세금/총액 정밀 계산, 연체 상태 판별)
- [x] D1 마이그레이션 `migrations/0019_invoices.sql` 작성
- [x] 백엔드 API 구현 (`GET / POST / DELETE /api/invoices(/:id)`, `POST /api/invoices/:id/status` + 수납 완료 시 재정 원장 자동 기장)
- [x] `InvoicePaper.tsx` (`OfficialDocChrome` 헤더/푸터/직인/배경 재사용 + 글로벌 표준 A4 인보이스 양식)
- [x] `InvoicesView.tsx` (`[재정 관리]` 하단 `[인보이스 관리]` 메뉴 배치) 및 `ko`/`en`/`id` 다국어 사전

### 4.2 추후 세부 고도화 (잔여 10%)
- [ ] 인보이스 이메일(Resend) 및 보안 공유 링크 직접 발송
- [ ] 사용자 피드백 기반 세부 UI/양식 보정

---

## 5. Phase C · 메신저 (Messenger) 상세 계획 — 예정 (0%)

### 5.1 핵심 요구사항 (a ~ i)

| 항목 | 요구사항 | 상세 설계 |
| :---: | --- | --- |
| **a** | **최고 관리자가 메시지 담당자 지정** | 루트 슈퍼 관리자(`admin`)가 특정 회원에게 `메시지 담당자(messenger_manager)` 권한을 부여/해제. 담당자는 전체/소속 그룹 회의실 개설, 참여자 초대·강퇴, 공지 메시지 고정 권한 보유 |
| **b** | **회원 목록에 메신저 아이콘 버튼 추가** | `MembersView`의 각 회원 행/카드에 `MessageSquare` 아이콘 버튼 추가 → 클릭 시 해당 회원과의 1:1 DM 방을 열거나 즉시 생성하여 메신저 탭으로 이동 |
| **c** | **메신저 내 그룹별 회원 목록 리스트 패널** | 메신저 우측(또는 전환 가능한) 사이드 패널에 **그룹(`branchCode`)별로 접고 펼칠 수 있는 회원 디렉터리** 표시(기존 `GroupVisibilityMode` 준수). 회원 클릭 시 즉시 1:1 DM 시작 또는 현재 회의실에 초대 |
| **d** | **관리자가 회의실 개설 및 참여자 초대** | `admin`, `group_admin`, 지정된 `메시지 담당자`가 주제별 회의실(그룹 채팅방) 개설, 방 이름/설명/그룹 범위 설정, 참여자 다중 초대·제거·방장 위임 가능 |
| **e** | **`"/"`로 기존 공문·일정·인보이스 링크 첨부** | 메시지 입력창에서 `/` 입력 시 슬래시 커맨드 팝오버 표시 (`/공문`, `/일정`, `/인보이스` 또는 즉시 통합 검색). 선택 시 권한이 확인된 항목을 **리치 링크 카드**로 첨부하며, 클릭 시 해당 공문/일정/인보이스 화면으로 바로 이동 |
| **f** | **이미지 첨부 기능** | 파일 선택 / 드래그앤드롭 / 클립보드 붙여넣기(`Ctrl+V`)로 이미지 업로드(R2 저장, 5MB 이하, `png/jpeg/webp/gif` 허용, 방 단위 접근 제어). 채팅 내 썸네일 렌더링 및 클릭 시 확대 라이트박스 |
| **g** | **데스크탑 · 모바일 알림 푸시 기능** | **Web Push API (VAPID)** + Service Worker(`push` & `notificationclick` 이벤트) 연동으로 앱이 백그라운드일 때도 데스크탑(Chrome/Edge/macOS/Windows) 및 모바일 PWA(Android/iOS 16.4+ 홈 화면 추가)로 실시간 푸시 발송. 사용자별 알림 허용 토글·방별 음소거 지원 |
| **h** | **이모티콘, 보냄 / 읽음 확인 표시** | - **이모티콘**: 입력창 이모지 피커 + 메시지별 이모지 리액션(`👍`, `✅`, `🙏`, `❤️` 등)<br>- **보냄/읽음 확인**: 전송 상태(`sending` → `sent`), 1:1 대화는 `보냄(✓)` / `읽음(✓✓)`, 회의실은 **안 읽은 인원 수(예: `3`)** 표시 및 읽은 사람 목록 확인 |
| **i** | **기타 메신저 필수 기능** | - **실시간 동기화**: 1단계 스마트 폴링(활성 방 3초 / 백그라운드 15초 + 포커스 즉시 갱신) → 필요 시 Cloudflare Durable Objects WebSocket 확장<br>- **대화 편의성**: 특정 메시지 답장(Reply/Quote), 본인 메시지 수정·삭제(소프트 삭제), 중요 메시지 상단 고정(Pin), 대화 내 키워드 검색, 방별 알림 음소거(Mute), 사이드바 총 미읽음 카운트 배지, 오프라인 작성 큐 및 IndexedDB 캐시<br>- **개인정보/보안**: K-PIPA/UU PDP 감사 로그(담당자 지정, 회의실 생성/초대, 이미지 업로드) 및 R2 첨부파일 방 소속 검증 |

### 5.2 UI/UX 레이아웃 설계 (`MessengerView`)
```
┌───────────────┬─────────────────────────────────────────┬──────────────────────┐
│  대화방 목록   │  선택된 대화방 헤더 (방 제목·인원·초대·검색) │  그룹별 회원 목록 패널 │
│  [+ 회의실]    ├─────────────────────────────────────────┤  (토글 가능)          │
│               │                                         │                      │
│  [검색]        │   메시지 타임라인                         │  ▾ 서울 본부 (HQ)     │
│  • 1:1 DM     │   - 텍스트 / 이모지 리액션                │    • 홍길동 [💬]      │
│  • 회의실      │   - 이미지 썸네일 (클릭 시 확대)          │    • 김철수 [💬]      │
│    (미읽음 배지)│   - [공문/일정/인보이스 링크 카드]        │  ▾ 자카르타 (JKT)     │
│               │   - 보냄(✓) / 읽음(✓✓) / 미읽음 수       │    • Budi   [💬]      │
│               ├─────────────────────────────────────────┤                      │
│               │  [/ 슬래시 팝오버: 공문 · 일정 · 인보이스]  │  (관리자/담당자:       │
│               │  [🖼️] [😊] [/] 메시지 입력...     [전송]  │   담당자 지정 버튼)    │
└───────────────┴─────────────────────────────────────────┴──────────────────────┘
```
- **모바일 (`< lg`)**: `대화방 목록` ↔ `채팅창` ↔ `그룹별 회원 패널(드로어)` 1단 전환 레이아웃으로 터치 사용성 보장.

### 5.3 데이터베이스 설계 (`0020_messenger.sql`, `0021_web_push.sql`)
1. **`migrations/0020_messenger.sql`**
   - `messenger_managers`: `member_id` (PK, FK `members`), `assigned_by`, `assigned_at`
   - `chat_rooms`: `id` (PK), `room_type` (`dm` | `meeting`), `name`, `description`, `group_code` (nullable), `dm_key` (UNIQUE, 1:1 DM 중복 방지 `minId:maxId`), `created_by`, `pinned_message_id`, `created_at`, `updated_at`, `last_message_at`
   - `chat_room_members`: `room_id` (FK), `member_id` (FK), `role` (`owner` | `member`), `last_read_message_id`, `last_read_at`, `muted` (INTEGER), `joined_at`, PK `(room_id, member_id)`
   - `chat_messages`: `id` (PK), `room_id` (FK), `sender_id` (FK `members`), `message_type` (`text` | `image` | `entity_link` | `system`), `body`, `attachments_json` (이미지 R2 키, 공문/일정/인보이스 참조 카드 메타데이터), `reply_to_message_id`, `edited_at`, `deleted_at`, `created_at`
   - `chat_message_reactions`: `message_id` (FK), `member_id` (FK), `emoji`, `created_at`, PK `(message_id, member_id, emoji)`
   - `chat_attachment_ownership`: `r2_key` (PK), `room_id` (FK), `uploaded_by`, `created_at`
2. **`migrations/0021_web_push.sql`**
   - `push_subscriptions`: `id` (PK), `member_id` (FK), `endpoint` (UNIQUE), `p256dh`, `auth`, `user_agent`, `created_at`, `updated_at`
   - Cloudflare Pages Secrets 추가 필요: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`

### 5.4 단계별 구현 체크리스트 (Phase C)

#### C-1. 코어 메신저 · 권한 · 1:1 DM · 회의실
- [x] `migrations/0020_messenger.sql` 작성 및 적용
- [x] `src/types.ts` 및 `src/utils/messenger.ts` + 단위 테스트 (DM 키 생성, 읽음/미읽음 수 계산, 그룹별 분류, 권한 판별)
- [x] 백엔드 API (`functions/api/[[path]].ts`, `server.ts`, `src/lib/apiClient.ts`):
  - `GET / POST / DELETE /api/messenger/managers` (최고 관리자 담당자 지정/해제)
  - `GET /api/messenger/bootstrap`, `POST /api/messenger/rooms` (DM 생성/조회, 회의실 개설)
  - `POST / DELETE /api/messenger/rooms/:id/members` (회의실 참여자 초대/제거)
  - `GET / POST / PATCH / DELETE /api/messenger/rooms/:id/messages` (메시지 조회/전송/수정/삭제)
  - `POST /api/messenger/rooms/:id/read` (읽음 커서 갱신)
  - `POST /api/messenger/messages/:id/reactions` (이모지 리액션 토글)
- [x] `MessengerView` 기본 3단 UI (대화방 목록 + 채팅창 + 그룹별 회원 목록 패널 + 이모지 피커/리액션 + 보냄/읽음 확인)
- [x] `MembersView`에 메신저 아이콘 버튼 추가 및 클릭 시 1:1 DM 직행 연동
- [x] 사이드바 `[메신저]` 메뉴 추가 및 총 미읽음 카운트 배지 표시

#### C-2. `/` 공문·일정·인보이스 링크 첨부 & 이미지 업로드 (+ 공지사항 에디터 연동)
- [x] `/` 슬래시 커맨드 팝오버 컴포넌트 (`SlashEntityPicker`: 기존 `documents`, `schedule_events`, `invoices` 실시간 검색 및 카드/링크 삽입)
- [x] 메신저 메시지 내 리치 엔티티 링크 카드 렌더링 및 클릭 시 해당 탭/상세 화면 딥링크 이동
- [x] 공지사항 에디터(`AnnouncementsPanel` + `TiptapWordProcessor` `EntityLink` 마크)에 `/` 슬래시 링크 첨부 및 본문 클릭 시 딥링크 이동 연동
- [x] 메신저 전용 R2 이미지 업로드/다운로드 엔드포인트(`/api/messenger/rooms/:id/upload`, `/api/messenger/r2/:key` — 방 멤버십 권한 검증)
- [x] 이미지 파일 선택, 클립보드 붙여넣기(`Ctrl+V`), 썸네일 미리보기 및 라이트박스 모달

#### C-3. 이모티콘 · 읽음 확인 · 필수 편의 기능
- [x] 이모티콘 피커 + 메시지별 리액션 바
- [x] 보냄(`✓`) / 읽음(`✓✓`) 및 회의실 미읽음 인원 카운트 표시
- [x] 답장(Reply), 메시지 수정/삭제, 상단 고정(Pin), 방별 알림 음소거(Mute), 대화 내 검색
- [x] IndexedDB 메신저 로컬 캐시(`chatRooms`, `chatMessages`) 및 `ko` / `en` / `id` 3개 국어 번역

#### C-4. 데스크탑 · 모바일 Web Push 알림
- [x] `migrations/0021_web_push.sql` 작성 및 `POST / DELETE /api/push/subscriptions`, `GET /api/push/vapid-public-key` API 구현
- [x] Cloudflare Workers 호환 순수 Web Crypto VAPID ES256 발송 유틸리티(`src/utils/webPush.ts` + 단위 테스트) 및 메시지 전송 시 미음소거 참여자 자동 푸시 발송(만료 구독 자동 정리)
- [x] Service Worker 푸시 핸들러(`public/sw-push.js`, `workbox.importScripts` 연동)로 백그라운드 푸시 수신 및 클릭 시 `[메신저]` 탭 직행
- [x] 메신저 헤더 "푸시 알림 켜기/켜짐" 토글 UI(`src/utils/pushClient.ts`, `MessengerView.tsx`) + 포그라운드/백그라운드 탭 브라우저 알림 폴백 및 전체 테스트(`npm test`, `npm run lint`, `npm run build`)

---

## 6. Phase D · UI/UX 재정비 · 백엔드 최적화 · 5대 품질 점검 — 완료 (100%)

### 6.1 프론트엔드 UI/UX 재정비
- [x] **사이드바 정보구조(IA) 4개 섹션 재편 (방안 A)**: `개요` / `소통 · 일정`(공지사항·메신저·일정 관리) / `공문 · 재무`(공문 수발함·공문 작성기·재정 관리·인보이스 관리) / `조직 · 설정`(회원 관리·그룹 관리·공문 디자인·템플릿 · 보안)
- [x] **명칭 통일 및 통합 배지**: `일정` → `일정 관리`, `회원 명부` → `회원 관리`; `공지사항`(미읽음)·`메신저`(미읽음)·`공문 수발함`(결재 대기) 실시간 배지 통일
- [x] **전역 Toast 알림 (`ToastViewport`, `showToast`)**: 우측 하단 비차단 피드백 시스템 도입
- [x] **모바일 하단 네비게이션 바 (`MobileBottomNav`)**: `< lg` PWA 5탭 하단 고정 바 + `safe-area-inset-bottom` 대응
- [x] **전역 `Ctrl+K` / `Cmd+K` 빠른 이동 (`CommandPalette`)**: 메뉴·공문·회원(1:1 DM)·일정·인보이스 키보드 통합 검색 및 지연 로딩(`lazyWithRetry`)

### 6.2 백엔드 최적화 및 5대 품질 점검 조치
- [x] **보안 점검**: DOMPurify 기반 XSS 방어 및 파라미터 바인딩 확인 + 메신저 메시지 전송 시 첨부 이미지 `r2_key`의 방 소속 소유권(`chat_attachment_ownership`) 서버 검증 강화
- [x] **중복/데드 코드 정리**: `server.ts` 내 중복 라우트 블록 921줄 제거(중복 라우트 0건 달성)
- [x] **백엔드 폴링 최적화**: 초경량 `GET /api/messenger/unread-count`(단일 `COUNT(*)` 쿼리) 분리 및 `GET /api/messenger/rooms/:id/messages?after=<ISO>` 증분 폴링 적용
- [x] **모바일 뷰 점검**: `MessengerView` 모바일(`< lg`) 1단 전환 + 뒤로가기(`←`) 버튼 적용으로 모바일 채팅 UX 개선
- [x] **Lighthouse 점검**: `CommandPalette` 지연 로딩으로 초기 엔트리 JS 번들 경량화 + `WorkspaceSidebar`·`MobileBottomNav` 활성 탭 `aria-current="page"` 적용

### 6.3 선행 리팩터링 (완료)
- [x] `functions/api/[[path]].ts` 도메인별 핸들러 모듈 분리 (`functions/api/handlers/types.ts`, `finance.ts`, `invoices.ts`, `messenger.ts` — 1,491줄 분리, 향후 `attendance.ts` 독립 추가 준비 완료)
- [x] `/api/bootstrap` 내 `document_versions` 초기 페이로드 축소 (문서당 최근 15개 스냅샷으로 경량화)
- [x] `package.json` 미사용 패키지(`ls`, `scripts`) 제거

---

## 7. Phase E · 직원 출퇴근 기록부 (Attendance & Daily Worklog) — 완료 (100%)

### 7.1 핵심 요구사항 (1 ~ 5)
1. **출근 / 로그인 시간 기록 (`clockInAt`)**
   - 출근 버튼 클릭(또는 당일 최초 로그인 시 자동 제안)으로 출근 시각 기록(`Asia/Seoul` / `Asia/Jakarta` / 사용자 타임존 기준 날짜 키 `workDate = YYYY-MM-DD`).
   - 근무 상태 구분: `working`(근무 중), `completed`(퇴근 완료), `leave`(휴가/연차), `half_day`(반차).
2. **오늘 할 일 관리 (Daily To-Do & Worklog)**
   - 출근과 동시에 당일 할 일(체크리스트) 등록·완료 체크·진행 메모 작성.
   - 전날 미완료 항목 "오늘로 이월" 기능 및 퇴근 시 완료율/업무 요약 자동 집계.
3. **퇴근 시간 기록 (`clockOutAt`)**
   - 퇴근 버튼 클릭 시 퇴근 시각 및 총 근무시간(`workedMinutes`, 휴게시간 제외 옵션) 자동 계산.
   - 당일 할 일 요약·특이사항 메모 기록 및 관리자/그룹 관리자 월간 근태 현황표·CSV 내보내기.
4. **원격 근무 관리 기능 (`workMode`)**
   - 근무 형태 선택: `office`(사무실 출근) | `remote`(원격/재택) | `field`(외근/출장).
   - 원격/외근 시 근무 장소 메모(예: "자택", "자카르타 출장") 및 관리자 팀 근태 현황 대시보드(오늘 누가 사무실/원격 근무 중인지 한눈에 확인).
5. **Geo(위치) 데이터 미사용 정책 확정 (K-PIPA · UU PDP 최소화 원칙)**
   - **위치정보(GPS/Geo) 미수집 확정**: 개인정보 보호 및 위치정보법 부담 최소화를 위해 GPS/Geo 좌표를 수집하지 않으며, `public/_headers`의 `Permissions-Policy: camera=(), geolocation=()` 차단을 그대로 유지합니다.

### 7.2 데이터 모델 설계 (`migrations/0022_attendance.sql`)
- `attendance_records`:
  - `id` (PK), `member_id`, `group_code`, `work_date` (`YYYY-MM-DD`, UNIQUE `(member_id, work_date)`)
  - `work_mode` (`office` | `remote` | `field`), `work_location_note`
  - `clock_in_at`, `clock_out_at`, `break_minutes`, `worked_minutes`, `status` (`working` | `completed` | `leave` | `half_day`)
  - `daily_summary`, `created_at`, `updated_at`
- `attendance_todos`:
  - `id` (PK), `record_id` (FK `attendance_records`), `member_id`, `work_date`, `title`, `is_done` (INTEGER), `sort_order`, `created_at`, `updated_at`

### 7.3 구현 체크리스트 (Phase E)
- [x] `migrations/0022_attendance.sql` 작성 (`Permissions-Policy: geolocation=()` 유지)
- [x] `src/types.ts`, `src/utils/attendance.ts` + 단위 테스트 (근무시간 계산, 월간 집계, CSV 내보내기)
- [x] 백엔드 독립 핸들러 `functions/api/handlers/attendance.ts` + `server.ts` + `apiClient.ts` 구현
- [x] `AttendanceView.tsx` 구현 (오늘 출퇴근 카드 + 오늘 할 일 체크리스트/이월 + 원격·외근 근무 선택 + 월간 근태 현황/관리자 팀 현황 + CSV 내보내기)
- [x] 사이드바 `소통 · 일정` 섹션 `[출퇴근 기록부]` 메뉴 추가 및 `ko` / `en` / `id` 번역
- [x] 전체 검증 (`npm run lint`, `npm test` 125/125, `npm run build`)
