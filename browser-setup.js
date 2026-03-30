/**
 * Profile thật: launchPersistentContext(User Data) — cookie như khi mở Cốc Cốc tay.
 * Profile tạm: launch + newContext(storageState).
 */

import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { getChromiumLaunchOptions, resolveAuthStatePath, resolveUserDataDir } from './config.js';

/**
 * @param {boolean} headless
 * @returns {{ context: import('playwright').BrowserContext, browser: import('playwright').Browser | null }}
 */
export async function createBrowserContext(headless) {
  const launchOpts = getChromiumLaunchOptions(headless);
  const userDataDir = resolveUserDataDir();

  if (userDataDir) {
    const context = await chromium.launchPersistentContext(userDataDir, {
      ...launchOpts,
      viewport: null,
    });
    return { context, browser: null };
  }

  const browser = await chromium.launch(launchOpts);
  const authPath = resolveAuthStatePath();
  const context = await browser.newContext(
    existsSync(authPath) ? { storageState: authPath } : {},
  );
  return { context, browser };
}

/**
 * @param {{ context: import('playwright').BrowserContext, browser: import('playwright').Browser | null }} param0
 */
export async function closeBrowserContext({ context, browser }) {
  if (browser) {
    await browser.close();
  } else {
    await context.close();
  }
}

export function getInitialPage(context) {
  const pages = context.pages();
  return pages.length > 0 ? pages[0] : null;
}
