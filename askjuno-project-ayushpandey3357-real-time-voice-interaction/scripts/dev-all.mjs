// ============================================================================
// ASK JUNO — cross-platform dev runner
// ============================================================================
// Starts the Express backend (`npm run server`) and the Vite frontend
// (`npm run dev`) together on Windows, macOS and Linux. The old `a & b` shell
// syntax only worked in POSIX shells; this script spawns both processes and
// shuts them down together.
// ============================================================================
import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const npm = isWindows ? 'npm.cmd' : 'npm';

const children = [
  spawn(npm, ['run', 'server'], { stdio: 'inherit', shell: isWindows }),
  spawn(npm, ['run', 'dev'], { stdio: 'inherit', shell: isWindows }),
];

let shuttingDown = false;

function stop(child) {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (isWindows) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
  }
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) stop(child);
  setTimeout(() => process.exit(code), 150).unref();
}

for (const child of children) {
  child.on('exit', (code) => {
    if (shuttingDown) return;
    console.error(`\n[dev:all] A dev process exited (code ${code ?? 0}). Stopping the other.`);
    shutdown(code ?? 0);
  });
  child.on('error', (error) => {
    console.error('[dev:all] Could not start a dev process:', error.message);
    shutdown(1);
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
