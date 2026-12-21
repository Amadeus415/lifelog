# Lifelog REST API (`v1`)

Base URL: `/api/v1`

All responses are JSON (`application/json`). Errors follow the consistent envelope:

```json
{
  "error": {
    "code": "VALIDATION_ERROR | NOT_FOUND | CONFLICT | BAD_REQUEST | UPLOAD_ERROR | INTERNAL_ERROR",
    "message": "Human-readable description",
    "details": []
  }
}
```

Uploaded images are auto-oriented (EXIF), converted to crisp WebP, and served immutably under `/uploads/display/<id>.webp` and `/uploads/thumbs/<id>.webp`.

---

## System & Data Ownership

- `GET /api/v1/health` — Returns `{ status, version, counts: { sections, items, photos, kits, demoItems } }`
- `GET /api/v1/tags` — Returns `{ tags: [{ name, count }] }` across all active items
- `GET /api/v1/export` — Full JSON backup of sections, items, and kits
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

## Photos (Photo-First Catalogue Base)

- `POST /api/v1/photos` — Multipart upload (`photo` or `photos[]`, max 20 files, 25MB each). Optional form field `itemId` to attach immediately. Returns `{ photo, photos }`.
- `GET /api/v1/photos/unattached` — List uploaded photos not yet attached to an item
- `GET /api/v1/photos/:id` — Photo metadata (`url`, `thumbUrl`, `width`, `height`, `sizeBytes`)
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
