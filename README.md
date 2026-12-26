# Lifelog

A photo-first personal catalogue for your wardrobe and outdoor gear — built for both laptop and phone with a calm Perplexity-inspired interface and Instagram-grade visual browsing.

## What It Solves

- **Photograph It and You're Done**: Take a photo, drop in a batch, paste, or import from Google Photos. There's no form. Items appear straight away and finish themselves in the background. Lay several things out in one photo and each becomes its own item.
- **Or Just Say It**: Type or dictate "Aritzia men's sweatpants, medium, navy" and it's named, sized, tagged and filed. Mention several things and each becomes its own item. Add photos later.
- **Clean Photos**: The background is removed, exposure and white balance are corrected, and everything lands on the same backdrop. This runs on your Mac. The original is always kept, and one tap brings it back.
- **Tagged for You**: Claude names each item and fills in brand, color, tags and sections. It only fills blanks, so it never overwrites what you typed.
- **Fits**: Log a photo of what you wore. When you want a second opinion, Claude says how each piece fits, what to change, and what's worth getting. Your height, sizes and preferences go in **About you**, and past fits shape later advice.
- **Ask**: Ask what you're missing, what to pack, or what to wear. Answers are built from what you own. Save a suggested outfit or kit, and collect real gaps in a list of things to get.
- **Many-to-Many Sections**: Every item can live in as many sections as it belongs to — e.g., a UPF sun hoodie in **Hiking + Fishing + Backpacking**, or a headlamp in **Hiking + Backpacking + Camping + Hunting**. Filter by a single section or intersect multiple sections (`Match All`) to spot crossover gear.
- **Outfits & Gear Kits**: Pull together **Work** and **Going Out / Party** outfits on a visual lookbook canvas, or build **Backpacking** and **Hunting** kits with automatic base pack weight vs. worn weight totals and an interactive packing checklist.
- **Simple, Local-First Architecture**: All data lives locally in `data/lifelog.db` (SQLite) and `data/uploads/` (images), with one-click JSON export. Claude is the only thing that sees your photos outside this computer, and you can switch it off in Settings.

## Architecture

```text
lifelog/
├── server/          # Node 24 + Express 5 + built-in node:sqlite + sharp + Zod REST API (/api/v1)
├── web/             # React 19 + TypeScript + Vite + Tailwind CSS v4 (desktop + mobile PWA)
├── ios/             # Native SwiftUI/WKWebView iPhone & iPad app (Bonjour discovery, offline cache, haptics)
├── data/            # Local SQLite database, photos and optional .env (gitignored)
└── API.md           # Full REST API v1 specification
```

It stays quick with thousands of items by keeping a few things simple:

- **One copy, one request.** The app loads the whole catalogue from `GET /catalogue`, then searches and filters it in memory. Checking for changes gets an empty `304` unless something was written; SQLite keeps the revision, so there is no cache to clear by hand.
- **No server build.** Node runs the TypeScript in `server/src` as it is. `npm run build` only checks its types.
- **SQL does the filtering.** The REST lists fill out only the page you asked for.
- **Nothing from elsewhere.** Fonts are bundled, so pages open without the internet.

## Quick Start

You need [Node.js](https://nodejs.org) 24 or newer.

```bash
git clone https://github.com/Amadeus415/lifelog.git
cd lifelog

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

Lifelog works on your iPhone in two ways:

1. **Instant Web App (Add to Home Screen):** Both the dev server (`:5173`) and production server (`:3001`) bind to `0.0.0.0`. On startup, the server prints your local network URL (for example `http://192.168.1.42:3001`). Open that URL in Safari on your phone on the same Wi-Fi network, then tap **Share → Add to Home Screen**.
2. **Native iOS App (`ios/`):** Adds automatic local-network discovery (Bonjour), an on-device offline cache of your catalogue and photos, offline photo capture that uploads automatically when you're back on Wi-Fi, native haptics, pull-to-refresh, and native backup sharing.
   - **Direct install from Xcode (free Apple ID):** Open `ios/Lifelog.xcodeproj` in Xcode, pick your Apple ID under **Signing & Capabilities → Team** (and change the Bundle Identifier if needed), plug in your iPhone, and press **Run (⌘R)**. On your iPhone, trust the developer profile under **Settings → General → VPN & Device Management**.
   - **TestFlight (Apple Developer Program):** Open `ios/Lifelog.xcodeproj`, select your Developer Team, choose **Any iOS Device (arm64)**, and run **Product → Archive → Distribute App → TestFlight & App Store**.
   - **Sideloading (SideStore / AltStore / Sideloadly):** Run `ios/build-ipa.sh` to create an unsigned `ios/build/Lifelog.ipa`, then sign and install it with your preferred sideloader.

### Security

Lifelog has no login. Anyone who can reach the server can see, change and delete your catalogue, so only run it on a network you trust and never expose it to the internet. Other websites open in your browser are blocked from reading or changing it. To keep the production server to this computer only, start it with `HOST=127.0.0.1 npm start`.

### Photo Cleanup

Background removal uses Apple's Vision framework through a small Swift program in `server/native/`. Lifelog compiles it the first time it's needed, which takes the Xcode command line tools (`xcode-select --install`). On other systems photos are kept as they were taken.

### Claude

Lifelog uses the [Claude Code](https://claude.com/claude-code) command already signed in on the computer running it, so there is no API key to set up. It uses that account's plan. **Settings → Claude** shows which account is in use and switches it off.

To use an account other than your default one, create `data/.env` and point it at that account's folder:

```bash
CLAUDE_CONFIG_DIR=/Users/you/.claude-personal
```

Photos of you stay on your computer until you press **Get feedback** on one. That sends the photo along with its note, your catalogue and what you wrote in **About you**. Later questions in Ask use the written feedback, not the photo.

Without Claude, photos are still cleaned up; you name and tag items yourself.

### Connecting Google Photos

Lifelog integrates with Google's modern **Google Photos Picker API** (`photospicker.googleapis.com`), which lets you select specific photos directly in Google Photos without exposing your entire library:

1. In [Google Cloud Console](https://console.cloud.google.com/apis/library/photospicker.googleapis.com), enable the **Google Photos Picker API**.
2. Create an OAuth 2.0 **Web application** client and add your Lifelog redirect URI (`http://localhost:5173/api/v1/integrations/google-photos/callback` in dev, or `http://localhost:3001/api/v1/integrations/google-photos/callback` in production).
3. Either paste your **Client ID** and **Client Secret** directly in Lifelog (**Settings → Google Photos** or **Add item → Google Photos**), or pass `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as environment variables.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Run API + Vite frontend concurrently with hot reload |
| `npm run build` | Typecheck both, and build `web/` |
| `npm start` | Start production server (serves API + built frontend on port `3001`) |
| `npm test` | Run backend API integration tests |
| `npm run seed` | Seed the curated starter catalogue (12 studio items + 4 outfits/kits) |

See [API.md](./API.md) for full endpoint documentation.

## License

[MIT](./LICENSE)
