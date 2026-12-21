import { config } from './config.js';
import { openDatabase } from './db.js';
import { createIndexer } from './indexer.js';
import { createApp } from './server.js';

const db = openDatabase(config.dbPath);
const indexer = createIndexer({ db, config });
const app = createApp({ db, indexer, config });

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`[api] DGY Vault indexer API listening on http://127.0.0.1:${config.port}`);
  console.log(`[api] deployment: ${config.deploymentFile}`);
  console.log(`[api] sqlite    : ${config.dbPath}`);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[api] ${signal} received, shutting down...`);
  indexer.stop();
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore close errors during shutdown
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await indexer.start();