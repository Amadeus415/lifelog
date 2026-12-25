import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import express, { Router } from 'express';

const brotli = promisify(zlib.brotliCompress);

/** Serves the built frontend. File names in assets/ change with their content, so browsers keep them for good. */
export function createWebApp(distDir: string): Router {
  const router = Router();
  const assetsDir = path.join(distDir, 'assets');
  const forever = { maxAge: '365d', immutable: true, index: false } as const;
  const compressed = new Map<string, Promise<Buffer>>();

  // Scripts and styles are compressed the first time they're asked for, then kept in memory.
  router.get('/assets/:file', async (req, res, next) => {
    const file = path.basename(req.params.file);
    if (!/\.(js|css)$/.test(file) || !req.acceptsEncodings('br')) return next();
    let body = compressed.get(file);
    if (!body) {
      const source = await fs.promises.readFile(path.join(assetsDir, file)).catch(() => null);
      if (!source) return next();
      body = brotli(source, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } });
      compressed.set(file, body);
    }
    res.type(path.extname(file));
    res.set({ 'Content-Encoding': 'br', Vary: 'Accept-Encoding', 'Cache-Control': 'public, max-age=31536000, immutable' });
    res.end(await body);
  });
  router.use('/assets', express.static(assetsDir, forever));
  router.use(express.static(distDir, { index: false }));

  router.get('/{*splat}', (req, res, next) => {
    if (/^\/(api|uploads|assets)\//.test(req.path)) return next();
    // With a root, folders like ~/.t3 above it aren't mistaken for hidden files and refused.
    res.sendFile('index.html', { root: distDir });
  });
  return router;
}
