/**
 * Chỉ crawl các trang web bạn được phép thu thập; tôn trọng robots.txt và điều khoản dịch vụ.
 *
 * usePersistentProfile (config): dùng profile Cốc Cốc thật — đóng hết Cốc Cốc trước khi chạy.
 * Nếu tắt profile thật: chạy `npm run save-auth` để tạo auth.json.
 */

import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { closeBrowserContext, createBrowserContext, getInitialPage } from './browser-setup.js';
import { CONFIGURATION } from './config.js';

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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

/**
 * @param {import('playwright').Page} page
 */
async function waitForImagesLoaded(page, timeoutMs) {
  await Promise.race([
    page.evaluate(async () => {
      const imgs = Array.from(document.images);
      await Promise.all(
        imgs.map((img) => {
          if (img.complete && img.naturalHeight !== 0) return Promise.resolve();
          return new Promise((res) => {
            img.addEventListener('load', res, { once: true });
            img.addEventListener('error', res, { once: true });
          });
        }),
      );
    }),
    delay(timeoutMs),
  ]);
}

const PRINT_CSS = `
  body { font-family: Georgia, "Times New Roman", serif; font-size: 11pt; line-height: 1.5; color: #111; margin: 0; }
  .export-root { padding: 12mm; }
  .chapter-title { font-size: 14pt; margin: 0 0 0.75em 0; font-weight: bold; }
  .chapter-follow { break-before: page; page-break-before: always; }
  img { max-width: 100%; height: auto; }
  pre, code { font-family: ui-monospace, Consolas, monospace; font-size: 0.9em; white-space: pre-wrap; }
  a { color: #06c; }
  table { border-collapse: collapse; max-width: 100%; }
  th, td { border: 1px solid #ccc; padding: 0.25em 0.5em; }
`;

const url = CONFIGURATION.URL;
const outputPdf = resolve(CONFIGURATION.outputPdf);
const contentSelector = CONFIGURATION.contentRootSelector;
const nextSelector = CONFIGURATION.nextChapterSelector;
const maxChapters = CONFIGURATION.maxChapterIterations;
const waitMs = CONFIGURATION.waitAfterLoadMs;
const pdfImageWaitMs = CONFIGURATION.pdfImageLoadTimeoutMs;

const { context, browser } = await createBrowserContext(CONFIGURATION.crawlHeadless);
try {
  const readerPage = getInitialPage(context) ?? (await context.newPage());
  const pdfPage = await context.newPage();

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

  const docTitle = escapeHtml(chapters[0].title);
  const bodyHtml = chapters
    .map((ch, idx) => {
      const titleBlock = `<h1 class="chapter-title">${escapeHtml(ch.title)}</h1>`;
      const follow = idx > 0 ? ' chapter-follow' : '';
      return `<section class="chapter${follow}">${titleBlock}${ch.html}</section>`;
    })
    .join('\n');

  const doc = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${docTitle}</title><style>${PRINT_CSS}</style></head><body><div class="export-root">${bodyHtml}</div></body></html>`;

  try {
    await pdfPage.goto(new URL(url).origin, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  } catch {
    /* giúp bối cảnh cookie/referrer cùng site trước khi nhúng HTML */
  }

  await pdfPage.setContent(doc, {
    waitUntil: 'load',
    timeout: Math.min(pdfImageWaitMs + 120_000, 600_000),
  });

  await waitForImagesLoaded(pdfPage, pdfImageWaitMs);

  await mkdir(dirname(outputPdf), { recursive: true });
  await pdfPage.pdf({
    path: outputPdf,
    format: 'A4',
    printBackground: true,
    margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' },
  });

  console.error(`Wrote ${outputPdf} (${chapters.length} chương)`);
  if (stoppedReason) {
    console.error(stoppedReason);
  }
} finally {
  await closeBrowserContext({ context, browser });
}
