---
title: "KCN Membership Portal"
stage: "live"
priority: "P0"
target_window: "2027-01"
tools: ["VS Code", "Antigravity"]
infra: ["Cloudflare Pages", "Cloudflare D1", "Cloudflare R2", "Resend"]
deploy_url: "https://portal.koreancenter.net"
next_action: "프로덕션 D1 마이그레이션(0017) 및 그룹 관리 일괄 작업 최종 QA 검증"
---

# SPEC.md — KCN Membership Portal 제품 및 기술 명세서

> **대상 서비스**: Korean Center Global Network Membership Portal (`portal.koreancenter.net`)  
> **문서 버전**: 1.0 (현재 코드베이스 기준)

---

## 1. 개요 (Overview)

**KCN Membership Portal**은 한국-인도네시아 글로벌 네트워크(Korean Center Global Network)를 위한 **Local-First 회원 관리 및 공식 공문서 작성·결재·발송 포털**입니다.

### 핵심 목표 및 원칙
- **Zero-Cookie 보안 아키텍처**: 인증 토큰은 브라우저 쿠키를 사용하지 않고 메모리/`sessionStorage` 기반 Bearer 토큰으로만 전송(`credentials: 'omit'`)합니다.
- **Local-First & PWA**: IndexedDB(`kcn_portal_local_v2`)에 사용자별 격리 캐시와 자동 저장 초안을 유지하고, Cloudflare D1/R2 백엔드와 동기화합니다.
- **이중 개인정보 보호 컴플라이언스**: 대한민국 개인정보보호법(K-PIPA) 및 인도네시아 개인정보보호법(UU PDP No. 27/2022), 국외 이전(KR ↔ ID) 동의, PII 마스킹, 잊힐 권리(익명화), 감사 로그를 내장합니다.
- **다국어 공식 공문서 워크플로우**: 한국어(`ko`), 영어(`en`), 인도네시아어(`id`) 독립 본문 작성, 한국/인도네시아 관공서 양식 조판, 다단계 전자결재, 검토 협업, QR 진위 검증 및 보안 공유 링크 발송을 지원합니다.

---

## 2. 시스템 아키텍처 및 기술 스택

### 2.1 프론트엔드
- **코어**: React 19, TypeScript 5.7, Vite 8 (`@vitejs/plugin-react`)
- **스타일링**: Tailwind CSS v4 (`@tailwindcss/vite`), CSS Custom Properties 기반 5종 테마
- **리치 텍스트 에디터**: Tiptap v3 (`StarterKit`, `Table`, `TextAlign`, `TextStyle`, `Color`, `Placeholder`, 커스텀 `BlockIndent`, `DocumentListStyle`, `TabSpaces`)
- **문서 출력 및 보안**: `DOMPurify` (HTML 살균), `html2canvas-pro` + `jsPDF` (PDF 생성), `qrcode.react` (검증 QR), `lucide-react` (아이콘)
- **PWA**: `vite-plugin-pwa` (Workbox 자동 업데이트, 오프라인 인디케이터, 엔트리 CSS 인라인 빌드 최적화, `react-vendor` / `tiptap-vendor` 청크 분할)

### 2.2 백엔드 및 인프라
| 구분 | 프로덕션 (Cloudflare Pages) | 로컬 개발 (`npm run dev`) |
| --- | --- | --- |
| **런타임** | Cloudflare Pages Functions (`functions/api/[[path]].ts`) | Node.js + Express + `tsx` (`server.ts`) |
| **데이터베이스** | Cloudflare D1 (SQLite, `kcn-portal-db`, 마이그레이션 `0001`~`0017`) | 로컬 파일 저장소 (`.kcn_data/`) |
| **파일 스토리지** | Cloudflare R2 (`kcn-official-docs`) | 로컬 파일시스템 |
| **이메일 발송** | Resend API (`RESEND_API_KEY`, `MAIL_FROM`) — 미설정 시 시뮬레이션 | 시뮬레이션 |
| **필수 시크릿/환경변수** | `SESSION_SECRET`, `ADMIN_PASSCODE` 또는 `ADMIN_BOOTSTRAP_SECRET`, `APP_URL`, `ADMIN_LOGIN_ID` | `.dev.vars` / `.env` |

> **참고**: 그룹별 권한/공개 범위 세분화(Migration 0013), 첨부파일 단일 문서 소유권 격리(Migration 0014), 그룹별 디자인 라이브러리(Migration 0015)는 Cloudflare Pages API 기준으로 완전 적용되어 있으며, 로컬 `server.ts`는 일부 공용 폴백 동작을 유지합니다.

### 2.3 클라이언트 로컬 저장소 (`src/lib/localDb.ts`)
- **전역 환경설정 DB** (`kcn_portal_local_v2_preferences`): `prefs` 스토어 (`theme`, `locale`, `maskPii`, `lastSyncedAt`).
- **사용자 격리 DB** (`kcn_portal_local_v2_user_<userId>`): 로그아웃 시 즉시 초기화(`clearActiveUserData`).
  - 스토어: `members`, `documents`, `templates`, `auditLogs`, `autosaveDrafts`, `groups`, `designLibrary`, `schedule_events`(`rangeKey` 인덱스).

---

## 3. 역할 및 권한 모델 (RBAC & Visibility)

### 3.1 전역 역할 (`MemberRole`)
| 역할 | 설명 |
| --- | --- |
| `admin` | 루트 슈퍼 관리자. 모든 그룹, 회원, 공문서, 공용/그룹 디자인 라이브러리, 감사 로그 관리 권한 보유 |
| `approver` | 전자결재 승인권자 |
| `author` | 공문서 및 공지사항 작성 권한 보유 |
| `member` | 일반 구성원 (열람 및 본인 계정 관리) |

### 3.2 그룹별 역할 (`GroupRole`)
그룹(`branchCode`) 단위로 부여되는 세분화 권한 (`group_memberships`):
- `group_admin`: 소속 그룹 멤버십(비관리자) 관리, 그룹 디자인 라이브러리 관리, 그룹 문서 수정(제한 문서의 경우 접근 권한 필요)
- `approver`: 해당 그룹 문서의 결재권자
- `author`: 해당 그룹의 공문서 작성 및 본인 작성 문서 수정
- `viewer`: 그룹 내 허용된 문서 및 디렉터리 열람

### 3.3 그룹 디렉터리 공개 범위 (`GroupVisibilityMode`)
슈퍼 관리자가 그룹별로 설정하며, 사용자의 디렉터리 가시성은 소속 그룹 규칙의 합집합으로 결정됩니다. 관리 범위 밖의 연락처는 마스킹됩니다.
- `all`: 전체 회원 공개
- `own_group`: 동일 그룹 소속 회원만 공개
- `selected_groups`: 지정된 대상 그룹(`group_visible_groups`) 소속 회원 공개
- `custom`: 명시적으로 지정된 회원(`group_visible_members`)만 공개

---

## 4. 기능 명세 (Functional Specifications)

### 4.1 인증 및 세션 관리 (`AuthGate`, `ChangePasswordModal`)
- **최초 관리자 초기화**: `ADMIN_PASSCODE` 환경변수 또는 `ADMIN_BOOTSTRAP_SECRET` 입력을 통한 부트스트랩(`/api/auth/bootstrap`). 미설정 시 공개 초기화 비활성화.
- **로그인 / 세션 복원**: `POST /api/auth/login` → Bearer 토큰 발급. 앱 로드 시 `GET /api/auth/session`으로 복원.
- **임시 비밀번호 강제 변경**: 관리자가 계정을 발급하거나 비밀번호를 초기화하면 `mustChangePassword = true`가 설정되며, 로그인 직후 비밀번호 변경 모달이 강제 표시됨(Migration 0009).
- **비밀번호 재설정**: `POST /api/auth/forgot-password`로 `APP_URL` 기반 재설정 링크(`#/reset-password/<token>`) 발송 → `POST /api/auth/reset-password`로 완료(Migration 0006).
- **세션 폐기**: 비밀번호 변경/초기화 시 기존 세션 무효화(Migration 0008).

### 4.2 대시보드 (`OverviewView`)
- 조직 현황 요약(회원 수, 결재 대기/발송 완료 문서, 템플릿 바로가기).
- 인앱 알림 목록(`UserNotification`: `review_assigned`, `mentioned`, `review_reply`, `approval_requested`, `approval_updated`, `access_granted`) 및 읽음 처리.
- 최근 공문서 빠른 열람/편집 진입.

### 4.3 일정 관리 (`ScheduleView`)
- 기간 조회(`from`, `to`) 기반 일정 관리 및 IndexedDB 범위 캐싱.
- 일정 범위(`scope`): 조직 전체(`org`) 또는 특정 그룹(`group`, `groupIds`).
- 속성: 제목, 설명, 종일 여부(`isAllDay`), 시작/종료 시각(`startAt`, `endAt`), 타임존(기본 `Asia/Seoul`), 연관 공문서 링크(`documents` / `documentIds`).

### 4.4 공지사항 (`AnnouncementsPanel`)
- 리치 텍스트 본문(`bodyHtml`), 대상 범위(`organization` | `groups`), 중요도(`normal` | `important` | `urgent`), 상태(`draft` | `published` | `archived`), 상단 고정(`pinned`), 예약 게시(`publishAt`) 및 만료(`expiresAt`).
- 작성 권한: 공식 문서 작성자(`author`) 및 루트 슈퍼 관리자(`admin`). 수정/삭제는 작성자 본인 또는 루트 관리자만 가능.
- 사용자별 읽음 상태(`readAt`) 추적.

### 4.5 그룹 관리 (`GroupsView`)
- 그룹 생성·수정·삭제 (`code`, `name`, `visibilityMode`, `visibleMemberIds`, `visibleGroupCodes`).
- 그룹별 멤버십 조회, 개별 역할 부여/제거 및 다중 선택 일괄 작업(`set_role`, `remove`).
- 그룹별 결재권자 및 검토자 목록 조회(`/api/groups/:code/approvers`).

### 4.6 회원 디렉터리 및 개인정보 보호 (`MembersView`)
- 회원 등록(`createMember`, 선택적 계정 동시 발급 `issueAccount`), 프로필 수정(`updateMember`), 계정 사후 발급(`issueMemberAccount`), 임시 비밀번호 초기화(`resetMemberPassword`).
- 표준 로그인 ID 자동 생성 규칙: `kcn-<branchCode>-<001>` (예: `kcn-hq-001`, `kcn-jkt-002`).
- **PII 마스킹 토글**: 기본 활성화(`maskPii = true`). 이메일(`mi***@domain`), 전화번호(`+82-****-**34`), 이름(`김*수`) 마스킹. 해제 시 `pii_unmasked` 감사 로그 기록.
- **법적 동의 검증 (`evaluateMemberPrivacyCompliance`)**: 관할(`KR`, `ID`, `GLOBAL`)에 따라 `consentPipa`, `consentUuPdp`, `consentCrossBorder` 충족 여부 표시 및 보존 기한(`retentionUntil`) 관리.
- **잊힐 권리 / 익명화 (`anonymizeMember`)**: 공문서 감사 로그의 참조 무결성을 유지하면서 개인정보를 익명화(`status = 'anonymized'`).
- **데이터 이동권**: 회원 데이터 JSON 내보내기 및 `data_exported` 감사 로그 기록.

### 4.7 공문서 작성기 (`ComposerView`, `TiptapWordProcessor`)
- **다국어 작성**: 발행 언어(`ko`, `en`, `id`) 다중 선택 및 기본 언어(`defaultLang`) 지정. 언어별 독립 제목/본문(`translations`) 편집 및 전환.
  - *참고*: `/api/translate` 자동 초안 기능은 로컬 개발 환경의 `[MOCK-...]` 목업 전용이며 프로덕션에서는 비활성화됩니다.
- **문서 번호 자동 채번 (`docNumber.ts`)**: 지부 코드 및 연도·일련번호 기반 생성.
- **리치 텍스트 편집 기능**:
  - 제목(H1–H3), 굵게/기울임/밑줄/취소선, 텍스트 색상(`TextColorPicker`), 정렬(좌/중/우/양쪽), 블록 들여쓰기(최대 8단계), 인용구, 구분선, 리사이징 가능한 표(`TableControls`), 탭 공백(`TabSpaces`).
  - 한국/인도네시아 공문서 표준 다단계 목록(`ko-official`, `id-official`, `roman-alpha`, `decimal-outline`, 3종 불릿 프리셋).
  - 브라우저 Web Speech API 기반 음성 받아쓰기(`speechDictation.ts`).
- **실시간 A4 페이퍼 캔버스**: 확대/축소(`ZoomablePaperStage`), A4 페이지 분할 미리보기(`a4Pagination.ts`, `ScaledA4Preview`), 문서 디자인 실시간 반영.
- **자동 저장 및 템플릿**: IndexedDB `autosaveDrafts` 자동 백업, 현재 문서를 재사용 템플릿(`DocumentTemplate`)으로 저장.

### 4.8 공문서함 · 전자결재 · 협업 · 발송 (`DocumentsView`)
- **문서 상태 흐름**:
  ```
  draft → pending_approval → approved → sent / received → archived
                           ↘ rejected → (수정 후 재상신)
  ```
- **전자결재 (`DocumentApprovalPanel`)**: 다단계 결재선(`ApprovalStep[]`) 순차 승인/반려 및 의견 기록. 최종 승인 완료 시 공식 직인 및 진위 검증 QR 잠금 해제(`isOfficialSealUnlocked`).
- **문서 검토 협업 (`DocumentReviewPanel`)**: 문서 내 댓글(`comment`), 수정 제안(`suggestion`), 작업(`task`), 답글(`reply`) 스레드. 앵커 텍스트, 담당자(`assignedTo`), 마감일(`dueAt`), 멘션(`mentionedMemberIds`), 상태(`open`, `resolved`, `accepted`, `rejected`).
- **세분화 접근 제어 (`accessMode`)**: `inherit`(기본) 또는 `restricted`(작성자, 관리자, 결재자, 수신자, 명시적 허용 회원 `accessMemberIds`만 열람 가능).
- **버전 관리 (`VersionHistorySidebar`)**: 저장 시점마다 스냅샷(`document_versions`) 자동 기록(다국어 본문·태그·디자인 포함) 및 특정 버전으로 복원(`revert`).
- **일괄 작업 (`docBulk.ts`)**: 다중 선택 보관(`archive`) 또는 삭제(`delete`).
- **첨부파일 (R2)**: `POST /api/r2/upload`로 업로드. Migration 0014에 따라 각 R2 키는 단일 문서에만 귀속되며(`attachment_ownership`), 다중 참조된 레거시 키는 관리자 검토 전까지 격리됩니다.
- **발송 및 외부 열람 (`DocumentDispatchPanel`, `ShareDocViewer`)**:
  - `portal`: 포털 내 수신 회원에게 전달.
  - `email`: 수신 이메일 발송 (신뢰할 수 있는 서버 사이드 PDF 생성 도입 전까지 클라이언트 제공 PDF 첨부는 차단하며, 아카이브된 PDF가 없는 경우 본문 안내 메일 전송).
  - `share_link`: `#/share/<token>` 보안 열람 링크 생성 (만료일, 패스코드 보호, 복사/다운로드 방지 `disableDownload` 옵션).
  - `verification_qr`: 공문서 진위 검증용 공개 QR 코드. 문서 본문/PDF는 노출하지 않고 메타데이터(`docNumber`, `status`, `issuedAt`, `expiresAt`)만 반환(`ShareVerificationPayload`).

### 4.9 디자인 스튜디오 (`DesignStudioView`)
- **계층형 라이브러리**: 공용 디자인 라이브러리(슈퍼 관리자 관리) + 그룹별 디자인 라이브러리(그룹 관리자 관리, Migration 0015). 그룹 라이브러리가 없는 항목은 공용 라이브러리를 읽기 전용 폴백으로 사용.
- **구성 요소**:
  - 머리글/바닥글 프리셋(`DesignSectionPreset`): 리치 텍스트 HTML, 로고 에셋 연결, 로고 위치(`left` | `center` | `right`), 높이(px), 구분선 표시 여부.
  - 디자인 에셋(`DesignAsset`): `logo`, `seal`, `stamp`, `background` 이미지 업로드 및 관리.
  - 기본 문서 디자인(`defaultDesign`): 레이아웃 프리셋(`kcn-standard`, `kr-official`, `id-dinas`), 헤더 스타일, 서체, 기관명/주소/연락처, 직인/대표자 서명, 워터마크, 배경 투명도 및 맞춤(`cover` | `contain` | `center`).

### 4.10 설정 및 감사 (`SettingsView`)
- 저장된 문서 템플릿 목록 조회, 새 문서로 사용, 삭제.
- 개인정보 및 보안 감사 로그(`PrivacyAuditEntry`) 조회 (계정 발급, 비밀번호 변경/초기화, PII 마스킹 해제, 데이터 내보내기, 익명화, 결재, 발송, 공유 링크 생성, 접근 제어 변경, 그룹/공지/일정/디자인 변경 등 27종 액션).
- 서버 수동 동기화 및 마지막 동기화 시각 표시.

---

## 5. 데이터베이스 스키마 요약 (Cloudflare D1 Migrations)

| 마이그레이션 | 주요 테이블 및 변경 사항 |
| --- | --- |
| `0001_init.sql` | `system_config`, `members`, `official_documents`, `document_templates`, `privacy_audit_logs`, `share_links` 등 초기 스키마 |
| `0002_document_versions.sql` | `document_versions` (문서 버전 스냅샷) |
| `0003_document_tags.sql` | `official_documents`, `document_versions`, `document_templates`에 `tags_json` 추가 |
| `0004_archived_status.sql` | `official_documents.status`에 `'archived'` 허용 |
| `0005_member_groups_and_author_role.sql` | `members.role`에 `'author'` 추가 및 그룹 설정 지원 |
| `0006_password_reset_tokens.sql` | 비밀번호 재설정 토큰 테이블 |
| `0007_design_library.sql` | `design_section_presets`, `design_assets` 테이블 |
| `0008_session_revocation.sql` | 세션 폐기(토큰 무효화) 타임스탬프 지원 |
| `0009_temporary_password_rotation.sql` | 임시 비밀번호 강제 교체 플래그(`must_change_password`) |
| `0010_document_languages.sql` | 문서 및 버전 스냅샷 다국어 컬럼(`default_lang`, `translations_json`) |
| `0011_document_review_and_access.sql` | 검토 스레드, 인앱 알림, 문서별 명시적 접근 제어(`access_mode`, `access_member_ids`) |
| `0012_announcements.sql` | 공지사항, 그룹 대상 지정, 사용자별 읽음 상태 |
| `0013_group_roles_and_visibility.sql` | `member_groups`, `group_memberships`, `group_visible_members` |
| `0014_attachment_ownership.sql` | `attachment_ownership` (R2 키 단일 문서 귀속 및 다중 참조 격리) |
| `0015_group_scoped_design_library.sql` | 디자인 프리셋/에셋의 `group_code` 스코프 및 `group_design_defaults` |
| `0016_schedule_events.sql` | `schedule_events`, `schedule_event_groups`, `schedule_event_documents` |
| `0017_group_visible_groups.sql` | `selected_groups` 공개 모드 및 `group_visible_groups` |

---

## 6. REST API 명세 (`src/lib/apiClient.ts`)

모든 인증 요청은 `Authorization: Bearer <token>` 헤더를 사용하며 `credentials: 'omit'`으로 전송합니다.

| 영역 | 메서드 및 경로 | 설명 |
| --- | --- | --- |
| **인증** | `GET /api/auth/status` | 초기화 여부, 관리자 ID, 런타임 조회 |
| | `GET /api/auth/session` | 현재 Bearer 토큰 세션 검증 및 사용자 반환 |
| | `POST /api/auth/bootstrap` | 최초 슈퍼 관리자 비밀번호 설정 |
| | `POST /api/auth/login` | 로그인 및 Bearer 토큰 발급 |
| | `POST /api/auth/change-password` | 본인 비밀번호 변경 및 새 토큰 발급 |
| | `POST /api/auth/forgot-password` | 비밀번호 재설정 이메일 요청 |
| | `POST /api/auth/reset-password` | 토큰 기반 비밀번호 재설정 완료 |
| **부트스트랩** | `GET /api/bootstrap` | 그룹, 멤버십, 회원, 문서, 템플릿, 디자인 라이브러리, 감사 로그, 알림, 공지 일괄 로드 |
| **그룹** | `GET /api/groups/:code` | 그룹 설정 및 공개 범위 조회 |
| | `POST /api/groups` | 그룹 생성/수정 |
| | `DELETE /api/groups/:code` | 그룹 삭제 |
| | `GET /api/groups/:code/members` | 그룹 멤버십 목록 |
| | `PUT /api/groups/:code/members/:memberId` | 그룹 멤버 역할 지정 |
| | `DELETE /api/groups/:code/members/:memberId` | 그룹 멤버 제거 |
| | `POST /api/groups/:code/members/bulk` | 그룹 멤버십 일괄 변경/제거 |
| | `GET /api/groups/:code/approvers` | 그룹 결재권자/검토자 조회 |
| **회원/개인정보** | `POST /api/members` | 회원 등록 (선택적 계정 발급) |
| | `PATCH /api/members/:id` | 회원 정보 수정 |
| | `POST /api/members/:id/issue-account` | 기존 회원에게 로그인 계정 발급 |
| | `POST /api/members/:id/reset-password` | 임시 비밀번호 초기화 |
| | `POST /api/members/:id/anonymize` | 회원 익명화 (잊힐 권리) |
| | `POST /api/privacy/audit` | PII 마스킹 해제/내보내기 감사 로그 기록 |
| **공문서** | `POST /api/documents` | 공문서 생성/수정 (버전 스냅샷 생성) |
| | `POST /api/documents/bulk` | 공문서 일괄 보관/삭제 |
| | `POST /api/documents/:id/approval` | 전자결재 승인/반려 처리 |
| | `POST /api/documents/:id/dispatch` | 포털/이메일/공유 링크 발송 |
| | `GET /api/documents/:id/official-pdf` | 아카이브된 공식 PDF 다운로드 |
| | `POST /api/documents/:id/versions/:versionId/revert` | 특정 버전으로 문서 복원 |
| | `POST /api/documents/:id/access` | 문서 접근 제어(`restricted`, `memberIds`) 설정 |
| | `GET / POST /api/documents/:id/review` | 검토 항목 조회 및 작성 |
| | `POST /api/documents/:id/review/:itemId` | 검토 항목 상태 변경(`resolve`/`accept`/`reject`) |
| | `POST /api/translate` | 로컬 개발 전용 다국어 목업 초안 |
| **공유/검증** | `POST /api/share/:token/access` | 공유 링크 본문 또는 QR 진위 메타데이터 조회 |
| | `POST /api/share/:token/pdf` | 공유 링크의 아카이브 PDF 다운로드 |
| **템플릿/첨부** | `POST / DELETE /api/templates(/:id)` | 문서 템플릿 저장/삭제 |
| | `POST /api/r2/upload` | R2 첨부파일 업로드 |
| **디자인** | `POST / DELETE /api/design/presets(/:id)` | 머리글/바닥글 프리셋 저장/삭제 |
| | `POST / DELETE /api/design/assets(/:id)` | 로고/직인/배경 에셋 업로드/삭제 |
| | `POST /api/design/defaults` | 공용 또는 그룹 기본 디자인 저장 |
| **공지/일정/알림** | `GET / POST / DELETE /api/announcements(/:id)` | 공지사항 조회/저장/삭제 |
| | `POST /api/announcements/:id/read` | 공지사항 읽음 처리 |
| | `GET / POST / PATCH / DELETE /api/schedule(/:id)` | 일정 조회/생성/수정/삭제 |
| | `GET /api/notifications` | 인앱 알림 목록 조회 |
| | `POST /api/notifications/:id/read` | 인앱 알림 읽음 처리 |

---

## 7. 보안 및 품질 보증 (Security & Quality)

- **XSS 방어**: 모든 문서·공지·커스텀 헤더/푸터 HTML은 `src/utils/sanitize.ts`(`DOMPurify`)를 통해 렌더링 전 살균 처리합니다.
- **Origin 고정**: 비밀번호 재설정 및 검증 링크는 요청 `Host` 헤더를 신뢰하지 않고 서버 설정 `APP_URL`(기본 `https://portal.koreancenter.net`)만 사용합니다.
- **자동화 검증 명령**:
  - 단위/통합 테스트: `npm test` (`src/utils/*.test.ts`, `src/lib/*.test.ts`, `src/components/*.test.ts(x)`, `functions/api/*.test.ts`, `migrations/*.test.mjs`)
  - 정적 타입 검사: `npm run lint` (`tsc --noEmit`)
  - 프로덕션 빌드: `npm run build` (`vite build`)
