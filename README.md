# Lifelog

A photo-first personal catalogue for your wardrobe and outdoor gear — built for both laptop and phone with a calm Perplexity-inspired interface and Instagram-grade visual browsing.

## What It Solves

- **Photo-First Base**: Upload from laptop or straight from your phone camera/library. Photos are automatically EXIF-rotated and converted to crisp, fast WebP display and thumbnail variants.
- **Many-to-Many Sections**: Every item can live in as many sections as it belongs to — e.g., a UPF sun hoodie in **Hiking + Fishing + Backpacking**, or a headlamp in **Hiking + Backpacking + Camping + Hunting**. Filter by a single section or intersect multiple sections (`Match All`) to spot crossover gear.
- **Outfits & Gear Kits**: Pull together **Work** and **Going Out / Party** outfits on a visual lookbook canvas, or build **Backpacking** and **Hunting** kits with automatic base pack weight vs. worn weight totals and an interactive packing checklist.
- **Simple, Local-First Architecture**: Zero external services required. All data lives locally in `data/lifelog.db` (SQLite) and `data/uploads/` (WebP images), with one-click JSON export.

## Architecture

```text
lifelog/
├── server/          # Node 24 + Express 5 + built-in node:sqlite + sharp + Zod REST API (/api/v1)
├── web/             # React 19 + TypeScript + Vite + Tailwind CSS v4 (desktop + mobile PWA)
├── data/            # Local SQLite database + processed WebP photo uploads (gitignored)
└── API.md           # Full REST API v1 specification
```

## Quick Start

```bash
# Install dependencies for root, server, and web
npm run install:all

# Start API (port 3001) and Web dev server (port 5173) together
npm run dev
```

Or run the production build from a single server:

```bash
npm run build
npm start
```

### Opening on Your Phone

Both the dev server (`:5173`) and production server (`:3001`) bind to `0.0.0.0`. On startup, the server prints your local network URL (for example `http://192.168.1.42:3001` or `:5173` in dev). Open that URL in Safari/Chrome on your phone on the same Wi-Fi network, and optionally tap **Add to Home Screen** for a native app feel.

### Connecting Google Photos

Lifelog integrates with Google's modern **Google Photos Picker API** (`photospicker.googleapis.com`), which lets you select specific photos directly in Google Photos without exposing your entire library:

1. In [Google Cloud Console](https://console.cloud.google.com/apis/library/photospicker.googleapis.com), enable the **Google Photos Picker API**.
2. Create an OAuth 2.0 **Web application** client and add your Lifelog redirect URI (`http://localhost:5173/api/v1/integrations/google-photos/callback` in dev, or `http://localhost:3001/api/v1/integrations/google-photos/callback` in production).
3. Either paste your **Client ID** and **Client Secret** directly in Lifelog (**Settings → Google Photos** or **Add item → Google Photos**), or pass `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as environment variables.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Run API + Vite frontend concurrently with hot reload |
| `npm run build` | Typecheck and build both `server/` and `web/` |
| `npm start` | Start production server (serves API + built frontend on port `3001`) |
| `npm test` | Run backend API integration tests |
| `npm run seed` | Seed the curated starter catalogue (12 studio items + 4 outfits/kits) |

See [API.md](./API.md) for full endpoint documentation.
