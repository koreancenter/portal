<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/f31bb52c-dd02-4883-9c10-8393d7433d3a

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Run the app:
   `npm run dev`

The local production server compresses static HTML, JavaScript, and other
compressible assets when supported by the client. API responses are excluded.
Cloudflare deployments use their own edge compression.

Set `APP_URL` to the canonical public portal URL. Password-reset and document
verification emails use that configured origin, or the default
`https://portal.koreancenter.net` when it is absent or invalid; they never use
the request's Host header.

## Multilingual documents

Authors can select publication languages, choose a default language, and edit each
title and body independently. Existing documents and version snapshots are
treated as Korean; verify the default language when editing older documents.
Language choices and text are included in autosave and version history. Viewers
prefer their interface language when available and can switch between saved
languages. Archived PDFs are not replaced; newly rendered PDFs use the default
document language.

Email dispatch rejects client-supplied PDFs and previously archived PDFs until
trusted server-side generation is available. For documents without an archived
PDF, the email UI sends a transmittal without an attachment. Delivery is only
simulated if the mail service is not configured.
Public verification links show document verification metadata only; they do not
grant access to document content or PDFs.

Automatic drafting is a **mock in local development only** and does not
translate text. Its `[MOCK-...]` output must be manually replaced or reviewed.
Cloudflare and production return an unavailable error; no external translation
provider or key is configured. Document HTML is stored as authored and sanitized
for safe display.

## Cloudflare Pages deployment

The API requires a stable `SESSION_SECRET` across deployments and isolates. Configure it as a Pages secret before deploying:

`npx wrangler pages secret put SESSION_SECRET --project-name portal`

Provision `ADMIN_PASSCODE` as a secret, or configure a random
`ADMIN_BOOTSTRAP_SECRET` and enter it during first-run administrator setup.
Without either, public administrator initialization is disabled.

Apply database migrations to the configured D1 database before deploying schema-dependent API changes:

`npx wrangler d1 migrations apply kcn-portal-db --remote`

Apply through `0010_document_languages.sql` before deploying multilingual API
changes. Back up the database first. Legacy content is copied into the Korean
columns, including historical version snapshots.

Apply `0011_document_review_and_access.sql` before deploying document review
collaboration. It adds review threads, in-app notifications, and explicit
per-document member access. Restricted documents are visible only to their
author, administrators, approvers, recipients, and explicitly granted members.

Apply `0012_announcements.sql` before deploying announcements. It adds rich-text
announcements, organization/group audience targeting, scheduling, pinning, and
per-user read state. Only official document authors and the root super
administrator can post announcements; only the author and root administrator can
edit or delete one.

Apply `0013_group_roles_and_visibility.sql` and
`0014_attachment_ownership.sql` and
`0015_group_scoped_design_library.sql` before deploying the current Cloudflare API.
Migration 0013 imports legacy groups and assigns each existing member a role in
their former group. Super administrators can manage groups and visibility;
group administrators can manage non-administrator memberships in their own
groups. Directory visibility is the union of a member's group visibility rules;
contact details outside managed groups are masked.
Group administrators must also have document access to edit restricted documents.
The group-management UI exposes visibility settings to super administrators and
membership roles to super administrators and the relevant group administrators.

Attachments are bound to one document. Migration 0014 backfills keys referenced
by exactly one document; keys referenced by multiple documents are quarantined
and cannot be downloaded or saved until an administrator reviews and resolves
their ownership. A single historical reference does not prove who originally
uploaded the object, so review sensitive legacy attachments before relying on
the backfill. The local `server.ts` backend does not yet enforce these new rules.
The group-management and scoped-approver UI requires the Cloudflare API; the
local backend does not provide its membership and approver endpoints yet.

Migration 0015 keeps existing document-design presets and assets in the shared
library and adds group-owned presets, assets, and default designs. Group
administrators can manage only their own group's library; authors can use it
when composing. Shared designs remain available as read-only fallbacks to group
libraries, and saved documents retain their own design snapshots. The local
`server.ts` backend still uses the shared design library.

Run `npm test` for the automated tests and `npm run lint` for the TypeScript
check.
