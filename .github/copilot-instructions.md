# KCN Portal UI & Coding Guidelines for AI

This document defines mandatory UI design patterns, component standards, and coding conventions for all future edits to the KCN Portal. These guidelines ensure consistency, maintainability, and a cohesive user experience across the entire application.

## 1. UI Primitives — Required Components

**All UI must be built from standardized primitives** in `src/components/ui/`:

- **Button**: Use for all clickable actions
  - Variants: `primary` (call-to-action), `secondary` (default), `ghost` (minimal), `danger` (destructive)
  - Sizes: `sm` (small controls), `md` (default), `lg` (prominent)
  - Props: `loading` (shows spinner), `disabled` (disables state)
  - Example: `<Button variant="primary" size="md" onClick={handleSave}>Save</Button>`

- **Modal**: Use for all dialogs and modals
  - Props: `isOpen`, `size` (`sm`|`md`|`lg`|`xl`), `title`, `titleId`, `onClose`, `onBackdropClick`
  - Features: ESC key closes, backdrop click close (configurable), scroll lock, semantic header/footer slots
  - Example: `<Modal isOpen={open} title="Confirm" onClose={handleClose}><p>Are you sure?</p></Modal>`

- **Input**: Use for all text, email, password, number, date inputs
  - Props: `label`, `helperText`, `error`, `containerClassName`, plus all native input props
  - Features: Automatic error styling (red border), helper text below input, label binding
  - Example: `<Input label="Email" type="email" error={errors.email} onChange={handleChange} />`

- **Select**: Use for all dropdown selections
  - Props: `label`, `helperText`, `error`, `options` (array of `{value, label}`), plus native select props
  - Features: Same styling and error handling as Input
  - Example: `<Select label="Role" options={roles} value={role} onChange={handleChange} />`

- **Badge**: Use for status labels, roles, tags
  - Variants: `default`, `accent`, `ok` (green), `warn` (amber), `danger` (red)
  - Example: `<Badge variant="ok">Approved</Badge>` for document statuses or `<Badge variant="accent">Member</Badge>` for roles

- **PageHeader**: Required at the top of every top-level portal view, outside any card container
  - Props: `title`, optional `badge`, `subtitle`, and right-aligned `actions`
  - Use `SectionCard` only for grouping content below the page header

- **SectionCard**: Use for related rows that belong together
  - Provides one rounded, 1px-bordered surface with subtle `divide-y` separators
  - Example: `<SectionCard><div className="p-4">First row</div><div className="p-4">Second row</div></SectionCard>`

**Import from `src/components/ui/index.ts`:**
```typescript
import { Button, Modal, Input, Select, Badge, PageHeader, SectionCard } from '@/components/ui';
```

### Button Hierarchy and PageHeader Actions

- **Primary calls to action** (Add Member, New Announcement, New Document, Create Event) must use `<Button variant="primary">` with an icon and a visible, clearly localized text label. Never use an icon-only primary button.
- **Secondary or section actions** (Group Management, Edit, Export) use `<Button variant="secondary">` with an icon and text. Icon-only controls are allowed only in dense toolbars or tables where space is constrained, and must include localized `aria-label` and `title` text.
- **Utility toggles** (PII mask/unmask, refresh) use `secondary` or `ghost` buttons at the same size as other actions in the header.
- **Destructive actions** (Delete) use `<Button variant="danger">` with an icon and visible text.
- Every button in `PageHeader` actions must use the same size (`md`) and align vertically. The actions container must wrap with `flex items-center gap-2 flex-wrap` so longer English and Indonesian labels remain usable on narrow screens.

## 2. Design Tokens — Use CSS Custom Properties

All colors, spacing, and visual properties **must use `--kcn-*` CSS variables** defined in `src/index.css`:

### Core Palette
- **Backgrounds**: `--kcn-bg` (page bg), `--kcn-surface` (cards, inputs), `--kcn-surface-alt` (hover states)
- **Text**: `--kcn-text` (body), `--kcn-text-muted` (secondary), `--kcn-text-subtle` (tertiary)
- **Borders**: `--kcn-border` (normal), `--kcn-border-strong` (emphasis)
- **Accent**: `--kcn-accent` (primary action), `--kcn-accent-hover` (hover), `--kcn-accent-fg` (text on accent), `--kcn-accent-soft` (soft bg)
- **Status**: `--kcn-ok` (success), `--kcn-warn` (warning), `--kcn-danger` (error)

### Tailwind CSS v4 Canonical Syntax
Use the new syntax with parentheses:
```tsx
// ✓ Correct (Tailwind CSS v4 canonical)
className="bg-[var(--kcn-surface)] text-[var(--kcn-text)] border border-[var(--kcn-border)]"

// ✗ Wrong (old Tailwind syntax, hardcoded colors)
className="bg-gray-800 text-white border border-gray-700"
```

### Never Hardcode Colors
❌ Avoid: `className="bg-#1c2330"`, `style={{ color: '#f8fafc' }}`, `bg-blue-600`, `text-red-500`

✅ Always use: `className="bg-[var(--kcn-surface)]"`, `style={{ color: 'var(--kcn-text)' }}`

## 3. Design Philosophy — Flat Luxury Minimalism

The portal follows a **flat, minimalist aesthetic** without unnecessary visual depth:

- **No box-in-box nesting**: Avoid multiple layers of nested containers with borders/shadows. Keep layout flat.
- **No unnecessary shadows**: Use `shadow-2xl` only on modals/popovers. Never on cards unless they float.
- **No gradients**: Gradients complicate maintenance. Use solid `--kcn-*` colors.
- **No decorative elements**: Icons and visuals must serve a purpose. No ornamental graphics.
- **Subtle borders**: Prefer 1px hairline borders with low-contrast `--kcn-border` and `--kcn-border-strong` tokens.
- **Grouped lists**: Prefer a single bordered `SectionCard` with `divide-y` rows over several stacked bordered cards.
- **Page headers**: Every top-level portal view must start with `PageHeader` outside any card container. Use `SectionCard` only for grouped content below the header.
- **Monospace restraint**: Reserve `font-mono` for identifiers, document numbers, timestamps, hashes, and technical values. Use the primary sans-serif font for labels, metadata, descriptions, and status text.
- **Consistent spacing**: Use Tailwind spacing scale (`px-4`, `py-2`, `gap-3`, `space-y-2`). Never hardcoded values.
- **Readable typography**: Respect font hierarchy (body, secondary, muted). Keep line heights at 1.4–1.75.

**Example — Correct**:
```tsx
<div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
  <h3 className="font-bold text-[var(--kcn-text)]">Title</h3>
  <p className="text-sm text-[var(--kcn-text-muted)]">Description</p>
</div>
```

**Example — Wrong**:
```tsx
<div className="rounded-lg border border-gray-700 bg-gray-800 p-4 shadow-lg box-shadow: inset 0 1px ...">
  <h3 className="font-bold text-white drop-shadow">Title</h3>
  <p className="text-sm text-gray-400">Description</p>
</div>
```

## 4. Internationalization — All User-Facing Strings Use i18n

**Every visible string must be internationalized** via `src/i18n/translations.ts`:

✅ Correct:
```tsx
import type { TranslationDict } from '@/i18n/translations';

interface MyComponentProps {
  t: TranslationDict;
}

export const MyComponent: React.FC<MyComponentProps> = ({ t }) => (
  <Button>{t.common.save}</Button>
);
```

❌ Wrong:
```tsx
<Button>Save</Button>  // Hardcoded English
```

**i18n keys are hierarchical** (`{section}.{subsection}.{key}`). Add new keys to:
- `src/i18n/translations.ts` (all three languages: `ko`, `en`, `id`)

Supported languages: **Korean (ko)**, **English (en)**, **Indonesian (id)**

## 5. Component Patterns

### Forms & Validation
- Use `Input` and `Select` primitives for all form fields
- Always pass `label`, `error`, and `helperText` for discoverability
- Validation errors are red (`text-[var(--kcn-danger)]`) and shown below the field
- Disabled states are `opacity-50` with `cursor-not-allowed`

```tsx
<form onSubmit={handleSubmit} className="space-y-4">
  <Input
    id="email"
    label={t.auth.email}
    type="email"
    value={email}
    error={errors.email}
    helperText={t.auth.emailHint}
    onChange={(e) => setEmail(e.target.value)}
  />
  <Button type="submit" variant="primary">{t.common.submit}</Button>
</form>
```

### Modals & Dialogs
- Always use the `Modal` primitive
- Provide semantic `title` and `titleId` for a11y
- Include `onClose` handler; ESC key always closes (unless `onBackdropClick={false}`)
- Use footer slot for action buttons

```tsx
<Modal
  isOpen={isOpen}
  size="md"
  title={t.dialogs.confirmTitle}
  titleId="confirm-modal"
  onClose={handleClose}
  footer={
    <div className="flex gap-2 justify-end">
      <Button variant="ghost" onClick={handleClose}>{t.common.cancel}</Button>
      <Button variant="danger" onClick={handleDelete}>{t.common.delete}</Button>
    </div>
  }
>
  <p>{t.dialogs.confirmMessage}</p>
</Modal>
```

### Status Badges
- Use `Badge` for document statuses, member roles, approval states
- Choose variant to match semantic meaning: `ok` (approved), `warn` (pending), `danger` (rejected), `accent` (assigned)

```tsx
<Badge variant={doc.status === 'approved' ? 'ok' : 'warn'}>
  {t.document.status[doc.status]}
</Badge>
```

## 6. File Structure & Organization

```
src/
├── components/
│   ├── ui/                          ← Primitives (Button, Modal, Input, etc.)
│   │   ├── Button.tsx
│   │   ├── Modal.tsx
│   │   ├── Input.tsx
│   │   ├── Select.tsx
│   │   ├── Badge.tsx
│   │   ├── PageHeader.tsx
│   │   ├── SectionCard.tsx
│   │   └── index.ts                 ← Barrel export
│   ├── YourFeatureComponent.tsx     ← Feature-specific components
│   └── ...
├── i18n/
│   └── translations.ts              ← All i18n keys
├── lib/
│   └── apiClient.ts
├── types.ts
├── index.css                        ← Tailwind + --kcn-* variables
└── main.tsx
```

## 7. Mandatory Validation Checklist

**Before every UI change, run:**

```bash
npx tsc --noEmit      # Type-check: catch TS errors
npm test              # Unit tests: ensure no regressions
npm run build         # Build check: ensure Vite/Tailwind compile
```

All three must pass with zero errors.

### TypeScript Requirements
- Always type props with interfaces/types
- Use `React.FC<Props>` or `React.ReactNode` for components
- Forward refs with `forwardRef` for `Button`, `Input`, `Select`
- No `any` types — use `unknown` or proper generics

### Testing
- Write tests only for new behavior this change introduces
- Test user interactions (clicks, form submission) not implementation
- Use existing test patterns in `src/components/*.test.ts(x)`

## 8. Common Mistakes — DO NOT

| ❌ **Wrong** | ✅ **Correct** | **Why** |
|-------------|---------------|--------|
| `<button className="...">` | `<Button variant="primary">` | Use primitives, not raw HTML |
| `className="bg-blue-600"` | `className="bg-[var(--kcn-accent)]"` | Use design tokens, not hardcoded colors |
| `<div role="button">` | `<button>` or `<Button>` | Semantic HTML or primitives |
| `<input className="...">` | `<Input label="..." />` | Primitives include label + error styling |
| `Save Changes` (hardcoded) | `{t.common.save}` | Internationalize all text |
| `<div className="..."><div className="..."><p>` | Flat structure, no box-nesting | Luxury minimalism |
| `style={{boxShadow: "..."}}` | No shadow or `shadow-2xl` on modal only | Minimal visual depth |

## 9. Version Control & Commits

- Include a clear commit message: `feat(ui): add new Button primitive` or `fix(modal): fix ESC key on mobile`
- Always run the validation checklist **before** commit
- Reference related issues/PRs: `Fixes #123` or `Related to #456`

## 10. Future Enhancements

As the UI library grows, candidates for new primitives:
- `Tabs` (for navigation between views)
- `Tooltip` (for hints and contextual help)
- `Combobox` (searchable select)
- `DatePicker` (date range selection)
- `Stepper` (multi-step workflows)
- `Drawer` (side panel alternative to modal)
- `Toast` / `Notification` (transient feedback)

Add these **only after consensus** in team review. Keep the library focused and minimal.

---

**Last Updated**: 2026-12-10  
**Version**: 1.0 (Initial Release)  
**Maintainer**: @koreancenter Development Team
