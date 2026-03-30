/**
 * Chỉ crawl các trang web bạn được phép thu thập; tôn trọng robots.txt và điều khoản dịch vụ.
 *
 * usePersistentProfile (config): dùng profile Cốc Cốc thật — đóng hết Cốc Cốc trước khi chạy.
 * Nếu tắt profile thật: chạy `npm run save-auth` để tạo auth.json.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { closeBrowserContext, createBrowserContext, getInitialPage } from './browser-setup.js';
import { CONFIGURATION } from './config.js';

/**
 * Lấy HTML vùng đọc, chuyển src/srcset ảnh sang URL tuyệt đối (theo URL trang hiện tại)
 * để tab PDF vẫn tải được ảnh (cookie cùng browser context).
 * @param {import('playwright').Page} page
 */
async function extractContentHtmlWithAbsoluteAssets(page, selector) {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (!root) return '';

    const base = new URL(window.location.href);

    function absUrl(u) {
      if (!u || u.startsWith('data:') || u.startsWith('blob:')) return u;
      try {
        return new URL(u, base).href;
      } catch {
        return u;
      }
    }

    function fixSrcset(el, attrName) {
      const val = el.getAttribute(attrName);
      if (!val?.trim()) return;
      const next = val
        .split(',')
        .map((part) => {
          const p = part.trim();
          if (!p) return p;
          const sp = p.lastIndexOf(' ');
          const urlPart = sp > 0 ? p.slice(0, sp).trim() : p;
          const rest = sp > 0 ? p.slice(sp) : '';
          if (!urlPart || urlPart.startsWith('data:')) return p;
          return absUrl(urlPart) + rest;
        })
        .join(', ');
      el.setAttribute(attrName, next);
    }

    const clone = root.cloneNode(true);

    clone.querySelectorAll('img').forEach((img) => {
      const lazy =
        img.getAttribute('data-src') ||
        img.getAttribute('data-lazy-src') ||
        img.getAttribute('data-original') ||
        img.getAttribute('data-url');
      const cur = img.getAttribute('src');
      if (lazy && (!cur || cur === '' || cur.startsWith('data:'))) {
        img.setAttribute('src', absUrl(lazy));
      } else if (cur) {
        img.setAttribute('src', absUrl(cur));
      }
      if (img.hasAttribute('srcset')) {
        fixSrcset(img, 'srcset');
      }
    });

    clone.querySelectorAll('source').forEach((s) => {
      if (s.hasAttribute('src')) {
        const v = s.getAttribute('src');
        if (v && !v.startsWith('data:')) s.setAttribute('src', absUrl(v));
      }
      if (s.hasAttribute('srcset')) {
        fixSrcset(s, 'srcset');
      }
    });

    return clone.innerHTML;
  }, selector);
}

const url = CONFIGURATION.URL;
const outputJson = resolve(CONFIGURATION.outputJson);
const contentSelector = CONFIGURATION.contentRootSelector;
const nextSelector = CONFIGURATION.nextChapterSelector;
const maxChapters = CONFIGURATION.maxChapterIterations;
const waitMs = CONFIGURATION.waitAfterLoadMs;

const { context, browser } = await createBrowserContext(CONFIGURATION.crawlHeadless);
try {
  const readerPage = getInitialPage(context) ?? (await context.newPage());

  await readerPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });

  /** @type {{ title: string; html: string }[]} */
  const chapters = [];
  let stoppedReason = '';

  for (let i = 0; i < maxChapters; i++) {
    await delay(waitMs);

    const root = readerPage.locator(contentSelector).first();
    if ((await root.count()) === 0) {
      throw new Error(`Không tìm thấy phần tử: ${contentSelector}`);
    }

    const innerHtml = await extractContentHtmlWithAbsoluteAssets(readerPage, contentSelector);
    if (!innerHtml.trim()) {
      throw new Error(`Phần tử ${contentSelector} không có nội dung (chương ${i + 1})`);
    }

    const pageTitle = await readerPage.title();
    chapters.push({ title: pageTitle, html: innerHtml });
    console.error(`Đã thu thập chương ${chapters.length}: ${pageTitle}`);

    const nextLink = readerPage.locator(nextSelector).first();
    if ((await nextLink.count()) === 0) {
      stoppedReason = 'Không còn link chương tiếp (đã tới chương cuối).';
      break;
    }

    if (i === maxChapters - 1) {
      stoppedReason = `Đã đạt giới hạn maxChapterIterations (${maxChapters}).`;
      break;
    }

    await nextLink.click();
    try {
      await readerPage.waitForLoadState('domcontentloaded', { timeout: 45_000 });
    } catch {
      /* SPA có thể không bắn lại domcontentloaded */
    }
    await readerPage.locator(contentSelector).first().waitFor({
      state: 'attached',
      timeout: 60_000,
    });
  }

  if (chapters.length === 0) {
    throw new Error('Không thu thập được chương nào.');
  }

  const payload = {
    sourceUrl: url,
    chapterCount: chapters.length,
    chapters,
  };

  await mkdir(dirname(outputJson), { recursive: true });
  await writeFile(outputJson, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

  console.error(`Wrote ${outputJson} (${chapters.length} chương)`);
  if (stoppedReason) {
    console.error(stoppedReason);
  }
} finally {
  await closeBrowserContext({ context, browser });
}
