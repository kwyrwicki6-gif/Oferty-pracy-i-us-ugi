// Test ścieżki Postgres bez konta i bez serwera: PGlite to prawdziwy
// Postgres skompilowany do WebAssembly, wystawiony przez pglite-socket
// jako serwer TCP, do którego aplikacja łączy się normalnym sterownikiem pg
// (ten sam kod co przy Neonie). Uruchom: npm run test:postgres
//
// Czego ten test NIE sprawdza: SSL, poolera Neona, usypiania/budzenia bazy
// i limitów darmowego planu — to zweryfikuje dopiero pierwsze wdrożenie.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const pg = await PGlite.create();
const socket = new PGLiteSocketServer({ db: pg, port: 0, host: '127.0.0.1' });
await socket.start();
const url = `postgresql://postgres@127.0.0.1:${socket.port}/postgres`;
console.log(`PGlite (Postgres WASM) nasłuchuje na porcie ${socket.port}, uruchamiam testy smoke na Postgresie…`);

try {
  const child = spawn(process.execPath, ['test/smoke.mjs'], {
    cwd: root,
    env: { ...process.env, TEST_DATABASE_URL: url },
    stdio: 'inherit',
  });
  const code = await new Promise((resolve) => child.on('close', resolve));
  if (code !== 0) process.exitCode = code;
} finally {
  await socket.stop();
  await pg.close();
}
