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

## Multilingual documents

Authors can select publication languages, choose a default language, and edit each
title and body independently. Existing documents and version snapshots are
treated as Korean; verify the default language when editing older documents.
Language choices and text are included in autosave and version history. Viewers
prefer their interface language when available and can switch between saved
languages. Archived PDFs are not replaced; newly rendered PDFs use the default
document language.

Automatic drafting is a **mock in local development only** and does not
translate text. Its `[MOCK-...]` output must be manually replaced or reviewed.
Cloudflare and production return an unavailable error; no external translation
provider or key is configured. Document HTML is stored as authored and sanitized
for safe display.

## Cloudflare Pages deployment

The API requires a stable `SESSION_SECRET` across deployments and isolates. Configure it as a Pages secret before deploying:

`npx wrangler pages secret put SESSION_SECRET --project-name portal`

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
