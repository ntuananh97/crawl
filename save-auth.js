/**
 * Mở trình duyệt có giao diện: đăng nhập rồi nhấn Enter để lưu auth.json.
 * Khi bật usePersistentProfile: vẫn mở đúng profile thật; Enter để xuất snapshot cookie ra auth.json (tùy chọn).
 */

import { mkdir } from 'node:fs/promises';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { dirname } from 'node:path';
import { closeBrowserContext, createBrowserContext, getInitialPage } from './browser-setup.js';
import { CONFIGURATION, resolveAuthStatePath } from './config.js';

const authPath = resolveAuthStatePath();
const startUrl = process.argv[2] ?? CONFIGURATION.loginUrl;

await mkdir(dirname(authPath), { recursive: true });

const { context, browser } = await createBrowserContext(false);
const page = getInitialPage(context) ?? (await context.newPage());
await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 120_000 });

const rl = readline.createInterface({ input, output });
console.error(
  'Đăng nhập trong cửa sổ trình duyệt (nếu cần). Khi xong, quay lại đây và nhấn Enter để lưu phiên vào auth.json.',
);
await rl.question('');
await context.storageState({ path: authPath });
console.error(`Đã lưu phiên: ${authPath}`);
rl.close();
await closeBrowserContext({ context, browser });
