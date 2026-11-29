import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const env = { ...process.env, EXPO_NO_DOTENV: '1' };
delete env.EXPO_PUBLIC_API_BASE_URL;
if (process.argv.includes('--render')) {
  const host = env.WEB_RENDER_API_HOSTNAME?.trim();
  if (!host || !/^[a-z0-9-]+\.onrender\.com$/.test(host))
    throw Error('Set WEB_RENDER_API_HOSTNAME to the Render API hostname.');
  env.EXPO_PUBLIC_API_BASE_URL = 'https://' + host;
}
const expo = require.resolve('expo/bin/cli');
const result = spawnSync(process.execPath, [expo, 'export', '--platform', 'web'], { env, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
