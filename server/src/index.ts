import os from 'node:os';
import path from 'node:path';
import { createApp } from './app.ts';
import { announce } from './services/bonjour.ts';

function getLanIp(): string | null {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return null;
}

async function main() {
  try {
    // Settings for this computer only, such as which Claude account to use. See the README.
    process.loadEnvFile(path.join(import.meta.dirname, '..', '..', 'data', '.env'));
  } catch {
    // It's optional.
  }
  const ctx = createApp();
  await ctx.ready;

  let stopAnnouncing = () => {};
  const server = ctx.app.listen(ctx.config.port, ctx.config.host, () => {
    stopAnnouncing = announce(ctx.config.port, ctx.config.host);
    const lanIp = getLanIp();
    console.log('');
    console.log(`  Lifelog API listening on http://localhost:${ctx.config.port}/api/v1`);
    if (lanIp) {
      console.log(`  Phone / LAN access:      http://${lanIp}:${ctx.config.port}`);
    }
    console.log(`  Database:                ${ctx.config.dbPath}`);
    console.log('');
  });

  const shutdown = () => {
    stopAnnouncing();
    server.close(() => {
      ctx.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start Lifelog server:', err);
  process.exit(1);
});
