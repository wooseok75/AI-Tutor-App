import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const env = { ...process.env, EXPO_NO_DOTENV: '1' };
delete env.EXPO_PUBLIC_API_BASE_URL;
const expo = require.resolve('expo/bin/cli');
const result = spawnSync(process.execPath, [expo, 'export', '--platform', 'web'], { env, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
