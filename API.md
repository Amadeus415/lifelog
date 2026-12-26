# Lifelog REST API (`v1`)

Base URL: `/api/v1`

All responses are JSON (`application/json`). Errors follow the consistent envelope:

```json
{
  "error": {
    "code": "VALIDATION_ERROR | NOT_FOUND | CONFLICT | BAD_REQUEST | FORBIDDEN | UPLOAD_ERROR | INTERNAL_ERROR",
    "message": "Human-readable description",
    "details": []
  }
}
```

Uploaded images are auto-oriented (EXIF), converted to WebP, and served immutably under `/uploads/display/` and `/uploads/thumbs/`. Changing how a photo looks gives it new URLs, so use the ones in the latest response. Originals stay in `data/uploads/originals/`.

---

## System & Data Ownership

- `GET /api/v1/health` — Returns `{ status, version, counts: { sections, items, photos, kits, demoItems } }`
- `GET /api/v1/catalogue` — Everything at once: `{ items, sections, kits, wants, fits, about }`, archived items included. Send the `ETag` back as `If-None-Match` to get an empty `304` when nothing has changed.
- `GET /api/v1/tags` — Returns `{ tags: [{ name, count }] }` across all active items
- `GET /api/v1/export` — Full JSON backup of sections, items, kits, fits, and `about`
- `POST /api/v1/demo/seed` — Seeds the starter studio catalogue (idempotent if demo items exist)
- `DELETE /api/v1/demo` — Removes only starter demo items & kits while preserving user data

---

## Sections (Many-to-Many Categories)

Items can belong to **any number of sections** (e.g., a sun hoodie in `hiking` + `fishing` + `backpacking`, a headlamp in `hiking` + `hunting` + `camping`).

- `GET /api/v1/sections` — List all sections ordered by `sortOrder`, with `itemCount` and up to 4 `previewPhotos`
- `GET /api/v1/sections/:idOrSlug` — Fetch one section
- `POST /api/v1/sections` — Create `{ name, slug?, icon?, color?, description?, sortOrder? }`
- `PATCH /api/v1/sections/:idOrSlug` — Update any field
- `PUT /api/v1/sections/reorder` — Reorder with `{ sectionIds: string[] }`
- `DELETE /api/v1/sections/:idOrSlug` — Delete section (unlinks items; does not delete items)

---

## Adding From Photos

- `POST /api/v1/intake` — Multipart upload of one item's `photos` (max 12), with optional comma-separated `sectionIds`. Answers `202 { item }` at once, then cleans up, names, tags and files it in the background. One photo of several things becomes several items.
- `POST /api/v1/intake/words` — `{ text, sectionIds? }`, such as "navy sweatpants, medium". Answers `202 { item }` at once with the words as its title, then works out the details in the background. Several things become several items. The words stay on the item as `said`.
- `POST /api/v1/items/:id/fill-in` — Runs the same step again on an existing item. Only blanks are filled.

Follow progress on the item: `intake` is `working`, `failed` (with the reason in `intakeError`) or `null` when done.

---

## Claude

- `GET /api/v1/ai` — `{ ready, enabled, account, reason }`
- `PUT /api/v1/ai` — `{ enabled }`
- `POST /api/v1/ask` — `{ messages: [{ role: "user" | "assistant", text }] }`. Streams one JSON object per line (`application/x-ndjson`): `text`, `items`, `outfit`, `gap`, `next`, or `error`.
- `GET /api/v1/wants`, `POST /api/v1/wants` `{ name, why? }`, `DELETE /api/v1/wants/:id` — The list of things to get
- `GET /api/v1/about`, `PUT /api/v1/about` `{ about }` — What someone wants Claude to know about them (height, sizes, taste), in their own words

---

## Fits (Photos of You Wearing Things)

- `GET /api/v1/fits`, `GET /api/v1/fits/:id` — Newest first: `{ id, photo, wornOn, note, itemIds, feedback, feedbackState, feedbackError }`
- `POST /api/v1/fits` — Multipart upload of one `photo`, with optional `wornOn` (`YYYY-MM-DD`, today by default) and `note`. Nothing is sent to Claude.
- `PATCH /api/v1/fits/:id` — `{ wornOn?, note?, itemIds? }`
- `POST /api/v1/fits/:id/feedback` — Asks Claude how it fits. Answers `202 { fit }` at once; `feedbackState` is `working`, `failed` (with the reason in `feedbackError`) or `null` when done. `feedback` is `{ summary, pieces: [{ name, itemId, fit, note }], tips, gaps: [{ name, why }] }`, where `fit` is `too-tight | close | right | relaxed | too-loose | unclear`. Items it recognises are added to `itemIds`.
- `DELETE /api/v1/fits/:id` — Deletes the fit and its photo

---

## Photos (Photo-First Catalogue Base)

- `POST /api/v1/photos` — Multipart upload (`photo` or `photos[]`, max 20 files, 25MB each). Optional form field `itemId` to attach immediately. Returns `{ photo, photos }`.
- `GET /api/v1/photos/unattached` — List uploaded photos not yet attached to an item
- `GET /api/v1/photos/:id` — Photo metadata (`url`, `thumbUrl`, `width`, `height`, `sizeBytes`)
- `PATCH /api/v1/photos/:id` — `{ look?: "clean" | "original", turnBy?: 90 | 180 | 270 }`
- `DELETE /api/v1/photos/:id` — Deletes photo record & WebP files (auto-promotes next primary photo on its item)

---

## Items (Catalogue Entries)

- `GET /api/v1/items` — Search & filter catalogue. Returns `{ items, total, facets }`:
  - `section` — Single or comma-separated section IDs or slugs (e.g. `hiking,hunting`)
  - `sectionMatch` — `any` (default) or `all` (intersection: e.g. items in BOTH Hiking & Hunting)
  - `q` — Multi-term full-text search across title, brand, notes, color, size, tags, section names, kit names
  - `tag` — Single or comma-separated tags
  - `season` — `all-season | spring | summer | fall | winter`
  - `status` — `active | laundry | packed | lent | archived | all` (defaults to excluding `archived`)
  - `favorite` — `true | false`
  - `brand`, `color` — Exact brand / substring color filter
  - `sort` — `newest | oldest | name | weight_asc | weight_desc | recently_updated`
  - `limit`, `offset` — Pagination
- `GET /api/v1/items/:id` — Full item with `photos[]`, `primaryPhoto`, `sections[]`, `kits[]`
- `POST /api/v1/items` — Accepts **either** `application/json` (with `photoIds[]`) **or** `multipart/form-data` (with `photo`/`photos` + fields) to upload and catalogue in one request.
- `PATCH /api/v1/items/:id` — Update metadata, `sectionIds[]`, `tags[]`, `favorite`, `status`, `primaryPhotoId`, `photoIds[]`
- `POST /api/v1/items/:id/photos` — Multipart upload to append additional photos to an item. Returns `{ photos, item }`.
- `POST /api/v1/items/bulk` — Batch operations on `{ itemIds[], action, ... }`:
  - `add_sections`, `remove_sections`, `set_sections` (`sectionIds[]`)
  - `set_status` (`status`)
  - `set_favorite` (`favorite`)
  - `add_to_kit` (`kitId`)
  - `delete`
- `DELETE /api/v1/items/:id` — Deletes item and its photos

---

## Kits & Outfits (Wardrobe Looks & Gear Loadouts)

- `GET /api/v1/kits` — Filter by `type=outfit|kit`, `section`, `q`, `favorite`. Returns `{ kits }` with `previewPhotos[]`, `itemCount`, and calculated `weight` summary (`totalGrams`, `basePackGrams`, `wornGrams`, `packedCount`, `totalItemCount`).
- `GET /api/v1/kits/:id` — Full kit with populated `items[]` entries (`{ item, quantity, worn, packed, note }`) and weight breakdown.
- `POST /api/v1/kits` — Create outfit or kit (`name`, `type`, `occasion`, `season`, `sectionId`, `description`, `favorite`, `itemIds[]` or `items[]`).
- `PATCH /api/v1/kits/:id` — Update metadata and/or replace items.
- `POST /api/v1/kits/:id/items` — Add/update `{ items: [{ itemId, quantity?, worn?, packed?, note? }] }`.
- `PATCH /api/v1/kits/:id/items/:itemId` — Update one entry (`packed`, `worn`, `quantity`, `note`) — ideal for interactive packing checklists.
- `POST /api/v1/kits/:id/reset-checklist` — Reset all `packed` states to `false` for the next trip.
- `DELETE /api/v1/kits/:id/items/:itemId` — Remove item from kit.
- `DELETE /api/v1/kits/:id` — Delete kit/outfit.

---

## Google Photos Integration (Picker API)

Uses Google's modern **Google Photos Picker API** (`photospicker.googleapis.com/v1`) with OAuth 2.0 + PKCE (`photospicker.mediaitems.readonly`). Credentials can be supplied via `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` environment variables or saved locally through `/config`.

- `GET /api/v1/integrations/google-photos/status` — Returns `{ configured, source, clientIdPreview, connected, accountEmail, redirectUri }`
- `PUT /api/v1/integrations/google-photos/config` — Save `{ clientId, clientSecret }` locally in SQLite `app_meta`
- `GET /api/v1/integrations/google-photos/auth-url` — Returns `{ url, redirectUri }` to launch Google OAuth consent
- `GET /api/v1/integrations/google-photos/callback` — OAuth callback; exchanges code, saves refreshable tokens, notifies opener popup or redirects to `/?googlePhotos=connected`
- `DELETE /api/v1/integrations/google-photos/connection` — Disconnects & revokes token (`?clearConfig=true` also removes saved credentials)
- `POST /api/v1/integrations/google-photos/sessions` — Starts a Google Photos Picker session (`{ maxItemCount? }`). Returns `{ session: { sessionId, pickerUri, autocloseUri, mediaItemsSet, pollIntervalMs, timeoutMs, expireTime } }`
- `GET /api/v1/integrations/google-photos/sessions/:sessionId` — Polls session status (`mediaItemsSet: boolean`)
- `GET /api/v1/integrations/google-photos/sessions/:sessionId/media` — Lists user-selected photos (`{ mediaItems: [{ id, filename, mimeType, width, height, createTime, previewUrl }], skippedVideosCount }`)
- `GET /api/v1/integrations/google-photos/sessions/:sessionId/preview/:mediaItemId` — Authenticated image preview proxy (keeps OAuth bearer token server-side)
- `POST /api/v1/integrations/google-photos/sessions/:sessionId/import` — Downloads selected photos at high resolution, converts to Lifelog WebP display + thumb variants, and imports them as:
  - `mode: "separate_items"` (each selected photo becomes its own item then cleaned up and tagged like any other upload; `sectionIds` applies to all)
  - `mode: "one_item"` (all selected photos attached to a single new item)
  - `mode: "attach_to_item"` (appends photos to an existing `itemId`)
- `DELETE /api/v1/integrations/google-photos/sessions/:sessionId` — Cancels and cleans up picker session

