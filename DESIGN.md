# DESIGN.md — KCN Membership Portal 디자인 시스템 및 UI/UX 가이드

> **대상 서비스**: Korean Center Global Network Membership Portal (`portal.koreancenter.net`)  
> **기반 소스**: `src/index.css`, `src/styles/documentLists.css`, `src/components/ui/*`, `src/components/OfficialDocPaper.tsx`

---

## 1. 디자인 철학 및 핵심 원칙

1. **공공·외교 문서의 격식과 현대적 SaaS의 명료함**
   - 작업 공간(Workspace UI)은 저피로도 다크/라이트 톤과 명확한 경계선(`--kcn-border`)으로 정보 밀도를 정돈합니다.
   - 공문서 영역(Paper Surface)은 어떤 앱 테마에서도 순백의 용지(`--kcn-paper-bg: #ffffff`)와 고대비 잉크(`--kcn-paper-text`)를 유지하여 실제 인쇄물과 동일한 시각적 기준을 제공합니다.
2. **60-30-10 컬러 규율 & WCAG AA 접근성**
   - 배경(60%) · 서피스/카드(30%) · 액센트(10%) 비율을 엄격히 지킵니다.
   - 모든 테마 팔레트는 본문 텍스트 대비 **WCAG AA ≥ 4.5:1**을 만족하도록 설계되었습니다.
3. **1:1 WYSIWYG 조판 일관성**
   - Tiptap 에디터(`.tiptap-editor-content`), A4 미리보기(`.doc-render-body`), 외부 공유 뷰어(`ShareDocViewer`), 브라우저 인쇄(`@media print`)가 동일한 스타일시트(`documentLists.css`)와 A4 규격을 공유합니다.

---

## 2. 테마 시스템 및 컬러 토큰

기본 다크 테마 **Ink Night**와 **한국의 사계절(봄·여름·가을·겨울)**에서 영감을 받은 4종의 라이트 테마를 제공합니다. `<html data-theme="...">` 속성으로 전환되며 `meta[name="theme-color"]`도 동기화됩니다.

### 2.1 5종 테마 팔레트

| 토큰 | `dark` (Ink Night · 기본) | `spring` (봄 · 매화/벚꽃) | `summer` (여름 · 청자/대나무) | `autumn` (가을 · 단풍/은행) | `winter` (겨울 · 설경/먹) |
| --- | --- | --- | --- | --- | --- |
| `--kcn-bg` | `#141922` | `#faf8f6` | `#f4f7f6` | `#faf7f2` | `#f6f8fb` |
| `--kcn-surface` | `#1c2330` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |
| `--kcn-surface-alt` | `#242d3d` | `#f4eeec` | `#e9f0ee` | `#f2ebe1` | `#ecf1f7` |
| `--kcn-border` | `#2b3545` | `#eee7e4` | `#e1ebe8` | `#eee7dc` | `#e3e9f0` |
| `--kcn-border-strong` | `#3a4659` | `#e1d5d1` | `#d0dfdb` | `#dfd3c3` | `#d3dde8` |
| `--kcn-text` | `#f8fafc` | `#1e181a` | `#13211f` | `#221a14` | `#121821` |
| `--kcn-text-muted` | `#c5d0de` | `#5d4f53` | `#455d58` | `#5e4f42` | `#4b596b` |
| `--kcn-text-subtle` | `#94a3b8` | `#7c6b70` | `#627a75` | `#7a695b` | `#556477` |
| `--kcn-accent` | `#7cc0fa` | `#9c3d5b` | `#196458` | `#9c3f1c` | `#254878` |
| `--kcn-accent-hover` | `#9bd0fc` | `#82304a` | `#134e45` | `#7f3215` | `#1b375e` |
| `--kcn-accent-fg` | `#0b1220` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |
| `--kcn-accent-soft` | `rgba(124,192,250,0.16)` | `rgba(156,61,91,0.09)` | `rgba(25,100,88,0.09)` | `rgba(156,63,28,0.09)` | `rgba(37,72,120,0.09)` |
| `--kcn-ok` | `#34d399` | `#15803d` | `#15803d` | `#15803d` | `#15803d` |
| `--kcn-warn` | `#fbbf24` | `#b45309` | `#b45309` | `#b45309` | `#b45309` |
| `--kcn-danger` | `#fca5a5` | `#b91c1c` | `#b91c1c` | `#b91c1c` | `#b91c1c` |
| `--kcn-paper-bg` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` |
| `--kcn-paper-text` | `#111827` | `#181415` | `#13211f` | `#221a14` | `#121821` |
| `--kcn-paper-border` | `#d1d5db` | `#e2d5d2` | `#cfe0dc` | `#dfd3c2` | `#d3dde8` |

### 2.2 테마 선택기 (`ThemePalettePicker`)
- `role="radiogroup"` 기반 5개 원형 3분할 SVG 스와치(`bg` / `mid` / `accent`)로 각 테마의 분위기를 직관적으로 표현합니다.
- 활성 테마는 `bg-[var(--kcn-accent-soft)]`, `ring-1 ring-[var(--kcn-accent)]`, `scale-110`으로 강조됩니다.

---

## 3. 타이포그래피 (Typography)

### 3.1 UI 서체
- **기본 Sans**: `"Plus Jakarta Sans"`, `"Apple SD Gothic Neo"`, `"Malgun Gothic"`, `"Noto Sans CJK KR"`, `"Noto Sans KR"`, 시스템 폴백.
- **고정폭 Mono (`.font-mono`)**: `"JetBrains Mono"`, `ui-monospace`, `SFMono-Regular`, `Menlo`, `monospace`.
  - 문서 번호, 로그인 ID, 날짜, SHA-256 해시, 카운터 등에 `font-variant-numeric: tabular-nums`를 적용하여 수직 정렬을 유지합니다.
- **다크 모드 가독성 보정**: `html[data-theme="dark"] body`에 `letter-spacing: 0.008em`을 적용하여 어두운 배경에서의 백색 글자 번짐을 완화합니다.

### 3.2 공문서 전용 서체 (3종)
| 클래스 | 적용 서체 | 주 용도 |
| --- | --- | --- |
| `.font-doc-sans` | `Plus Jakarta Sans`, `Noto Sans KR`, `Apple SD Gothic Neo`, `Malgun Gothic` | 현대적 표준 공문서 (`kcn-standard`) |
| `.font-doc-serif` | `Noto Serif KR`, `Georgia`, `serif` | 격식 있는 한국어 공문서 (`kr-official`) |
| `.font-doc-times` | `Times New Roman`, `Tinos`, `Noto Serif KR`, `Times`, `Georgia`, `serif` | 인도네시아 관공서 공문서 (`id-dinas`) 및 영문 외교 문서 |

### 3.3 문서 본문 타입 스케일
- `H1`: `1.375rem` (22px), Bold, `line-height: 1.35`
- `H2`: `1.125rem` (18px), Semibold, `line-height: 1.4`
- `H3`: `1rem` (16px), Semibold
- 본문(에디터 기본): `1rem` (16px), `line-height: 1.75` / 용지 모드(`.tiptap-paper-editor`): `0.875rem` (14px), `line-height: 1.7`

---

## 4. 레이아웃 및 반응형 아키텍처

```
┌──────────────────┬───────────────────────────────────────────────────┐
│                  │ Sticky Header (min-h-14 sm:min-h-16, backdrop)    │
│  Fixed Sidebar   │ [Menu(모바일)] Brand / Breadcrumb    [PWA Install]│
│  256px (lg:w-64) ├───────────────────────────────────────────────────┤
│                  │                                                   │
│  - Navigation    │  Main Content Container                           │
│    (최대 9개 탭)  │  max-w-7xl mx-auto                                │
│                  │  p-3 sm:p-6 lg:p-8                                │
│  ─────────────── │                                                   │
│  - User Info     │  [PageHeader]                                     │
│  - Locale (3국어) │  [SectionCard / Workspace Views]                  │
│  - Theme Picker  │                                                   │
│  - PW / Logout   │                                                   │
└──────────────────┴───────────────────────────────────────────────────┘
```

- **데스크톱 (`lg:` ≥ 1024px)**: 좌측 256px 고정 사이드바(`WorkspaceSidebar`), 본문 `lg:pl-64`.
- **모바일/태블릿 (`< 1024px`)**: 상단 44×44px 터치 타겟 메뉴 버튼으로 `w-72 max-w-[85vw]` 슬라이드 드로어(`role="dialog"`, `bg-black/65` 백드롭) 오픈.
- **노치/Safe Area 대응**: `env(safe-area-inset-top/left/right/bottom)`을 `body`, 상단 헤더, 모바일 드로어에 적용.
- **레이아웃 시프트(CLS) 방지**: `html { scrollbar-gutter: stable; }` 및 프로덕션 빌드 시 엔트리 CSS 인라인 주입(`vite.config.ts`).

---

## 5. 코어 UI 컴포넌트 (`src/components/ui/`)

모든 공통 프리미티브는 CSS 변수 토큰을 직접 참조하여 5종 테마에 자동 적응합니다.

| 컴포넌트 | 변형(Variants) 및 사양 |
| --- | --- |
| **`Button`** | - `variant`: `primary`(액센트 배경), `secondary`(서피스+테두리), `ghost`(투명), `danger`(위험 색)<br>- `size`: `sm` (`px-3 py-1.5 text-sm`), `md` (`px-3.5 py-2 text-sm`), `lg` (`px-5 py-2.5 text-base rounded-lg`)<br>- `loading`: `Loader2` 스피너 자동 표시 및 비활성화 |
| **`Badge`** | - `variant`: `default`, `accent`, `ok`, `warn`, `danger`<br>- 형태: `rounded-md px-2 py-0.5 text-xs font-medium`, 상태별 15% 배경 + 30% 테두리 |
| **`Input` / `Select`** | - 상단 `text-sm font-semibold` 라벨, 하단 `helperText` 또는 `error` (`--kcn-danger`)<br>- 포커스: `focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--kcn-accent)]` |
| **`Modal`** | - `size`: `sm` (`max-w-sm`), `md` (`max-w-md`), `lg` (`max-w-lg`), `xl` (`max-w-xl`)<br>- 높이 제한 `max-h-[min(90vh,600px)]`, 고정 헤더/푸터 + 내부 스크롤 바디, `Escape` 및 백드롭 클릭 닫기, 열림 시 `body` 스크롤 잠금 |
| **`PageHeader`** | - 하단 구분선(`border-b pb-4`), 좌측 `text-2xl sm:text-3xl font-bold` 제목 + 선택적 `badge` / `subtitle`, 우측 `actions` 버튼 그룹 |
| **`SectionCard`** | - `rounded-lg border bg-[var(--kcn-surface)] divide-y divide-[var(--kcn-border)]` 구조의 컨테이너 |

---

## 6. 공문서 페이퍼 및 조판 디자인

### 6.1 A4 용지 규격 및 밀도
- **기준 규격 (`.kcn-a4-page`)**: `width: min(100%, 794px); min-height: 1123px;` (A4 210mm × 297mm @ 96 DPI).
- **문서 밀도 (`design.density`)**:
  - `standard`: `p-11 text-[14px]` (모바일 축소 뷰 `p-5 sm:p-11`)
  - `compact`: `p-8 text-[13px]` (모바일 축소 뷰 `p-4 sm:p-8`)
- **인터랙티브 뷰어**: `ZoomablePaperStage`(확대/축소), `ScaledA4Preview`(카드/사이드바 축소 미리보기), `a4Pagination.ts`(페이지 분할 표시).

### 6.2 3대 공문서 레이아웃 프리셋 (`DocumentLayoutPreset`)
1. **`kcn-standard` (KCN 표준 공문서)**
   - 레터헤드(`standard` / `diplomatic` / `minimal` 또는 커스텀 HTML 프리셋) + 메타데이터 블록 + 본문 + 결재란 + 직인/서명 + 검증 QR + 바닥글.
2. **`kr-official` (대한민국 공문서 표준 양식)**
   - 기관명 중심 상단 헤더(`DocKrOfficialHeader`), 하단 굵은 구분선(`border-b-2 border-neutral-900`)이 포함된 수신/경유/제목 메타데이터 블록, 결재란 및 발신 명의·직인 구조.
3. **`id-dinas` (인도네시아 관공서 `Surat Dinas` 양식)**
   - `Kop Surat` 헤더(`DocKopSuratHeader`), 인도네시아어 날짜 포맷(`formatIndonesianDate`), `Nomor / Lampiran / Hal` 구조 및 우측 하단 대표자 서명·직인 블록(`DocIdSignatureBlock`).

### 6.3 다단계 목록 스타일 (`src/styles/documentLists.css`)
CSS `@counter-style`과 `::marker` 내어쓰기(hanging indent)를 사용하여 에디터·미리보기·인쇄에서 동일하게 렌더링합니다.

- **순서 있는 목록 (`ol[data-list-style]`)**:
  - `ko-official` (한국어 기본): `1.` → `가.` → `1)` → `가)` → `(1)` → `(가)` → `①` → `㉮`
  - `id-official` (영문/인도네시아어 기본): `1.` → `a.` → `1)` → `a)` → `(1)` → `(a)`
  - `roman-alpha`: `I.` → `A.` → `1.` → `a.` → `1)` → `(a)`
  - `decimal-outline`: `1.` → `1.1.` → `1.1.1.` (`counters()` 기반 계층 번호)
- **순서 없는 목록 (`ul[data-list-style]`)**:
  - `disc-circle-square`: `•` → `◦` → `▪` → `–`
  - `square-circle-dash`: `▪` → `◦` → `–` → `·`
  - `dash-arrow`: `–` → `▸` → `·`

### 6.4 보안 및 진위 검증 요소
- **공식 직인 (`DocSealStamp`)**: 결재가 최종 승인(`approved`, `sent`, `received`, `archived`)된 문서에서만 잠금 해제됩니다.
- **진위 검증 QR 블록**: 승인 완료 및 `verificationToken`이 존재할 때 `64×64px` QR 코드(`level="M"`)와 문서번호·발행일 메타데이터를 하단에 렌더링합니다.
- **복사 방지 모드**: 공유 링크에서 `disableDownload` 활성화 시 용지 컨테이너에 `select-none`을 적용합니다.

### 6.5 인쇄 미디어 규칙 (`@media print`)
- `.kcn-printable-doc` 외의 모든 UI 요소를 `visibility: hidden`으로 숨김.
- `.kcn-zoom-reset-print`로 줌 변환(`transform`)을 초기화하고, `.kcn-print-hidden` 보조 UI를 제거.
- 용지 여백 `16mm`, 순백 배경(`#ffffff`), 진한 검정 텍스트(`#111827`), 테두리·그림자 제거.

---

## 7. 국제화(i18n), 접근성(a11y) 및 상태 피드백

- **3개 국어 지원 (`KO` / `EN` / `ID`)**: 사이드바 하단 세그먼트 버튼으로 UI 언어를 즉시 전환하며, 문서 본문 언어는 `DocumentLanguageSwitcher`로 별도 전환합니다.
- **접근성**:
  - 모든 대화형 요소에 `focus-visible` 외곽선 제공, 아이콘 전용 버튼에 `aria-label` 및 `title` 필수 부여, 장식 아이콘에 `aria-hidden="true"`.
  - 모달 및 모바일 드로어에 `role="dialog"`, `aria-modal="true"`, `aria-labelledby` 적용.
- **복원력 및 피드백**:
  - 탭 단위 에러 격리: `WorkspaceErrorBoundary` (`resetKey={activeTab}`).
  - 네트워크 상태: `OfflineIndicator`로 오프라인 안내 배너 노출.
  - 지연 로딩: 모든 주요 뷰는 `lazyWithRetry`(250ms 재시도 포함)로 코드 스플리팅되어 초기 로딩 속도를 최적화합니다.
