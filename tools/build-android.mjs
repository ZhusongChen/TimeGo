import { spawnSync } from 'node:child_process';

const windows = process.platform === 'win32';
const options = { cwd: 'android', stdio: 'inherit' };
const result = windows
  ? spawnSync('gradlew.bat assembleDebug', { ...options, shell: true })
  : spawnSync('./gradlew', ['assembleDebug'], options);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
