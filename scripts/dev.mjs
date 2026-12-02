// Starts the Cap Court server and the Expo app together: `npm run dev`.
// Extra arguments go to Expo, e.g. `npm run dev -- --web`.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// The server's output is prefixed so it can be told apart from Expo's.
const server = spawn(process.execPath, ['--watch', '--env-file-if-exists=.env.local', 'src/server.ts'], {
  cwd: join(root, 'server'),
  stdio: ['ignore', 'pipe', 'pipe'],
});
for (const stream of [server.stdout, server.stderr]) {
  let rest = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    const lines = (rest + chunk).split(/\r?\n/);
    rest = lines.pop() ?? '';
    for (const line of lines) console.log(`[server] ${line}`);
  });
}

// Expo keeps the keyboard, so its shortcuts (w, a, r...) still work.
const app = spawn(
  process.execPath,
  [join(root, 'node_modules', 'expo', 'bin', 'cli'), 'start', ...process.argv.slice(2)],
  { cwd: root, stdio: 'inherit' },
);

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  server.kill();
  app.kill();
  process.exitCode = code ?? 0;
}

app.on('exit', (code) => stop(code));
server.on('exit', (code) => {
  if (!stopping) console.log(`[server] stopped (exit code ${code}). The app can't validate trades without it.`);
});
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
