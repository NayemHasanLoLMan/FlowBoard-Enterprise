import fs from 'node:fs';
import path from 'node:path';
import { createServerApp } from './app.js';

const PORT = Number(process.env.PORT || 4000);
const distDir = path.resolve(process.cwd(), 'dist');
const serveStaticDir = fs.existsSync(path.join(distDir, 'index.html')) ? distDir : undefined;

const isProd = process.env.NODE_ENV === 'production';

const { server } = createServerApp({
  dbPath: process.env.DATABASE_PATH || path.resolve(process.cwd(), 'data', 'flowboard.db'),
  uploadsDir: process.env.UPLOADS_DIR || path.resolve(process.cwd(), 'data', 'uploads'),
  allowDemoLogin: isProd ? process.env.ALLOW_DEMO_LOGIN === 'true' : process.env.ALLOW_DEMO_LOGIN !== 'false',
  allowPublicRegistration: process.env.ALLOW_PUBLIC_REGISTRATION === 'true',
  serveStaticDir,
  enableReminderTimer: true,
});

server.listen(PORT, () => {
  console.log(`FlowBoard Enterprise API + WebSocket Server listening on http://localhost:${PORT}`);
  if (serveStaticDir) {
    console.log(`Serving production SPA bundle from ${serveStaticDir}`);
  }
});
