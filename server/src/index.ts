import os from 'node:os';
import { createApp } from './app.js';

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
  const ctx = createApp();
  await ctx.ready;

  const server = ctx.app.listen(ctx.config.port, ctx.config.host, () => {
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
