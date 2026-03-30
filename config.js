import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * loginUrl: trang mở khi chạy `npm run save-auth` (đặt URL trang đăng nhập của site).
 * authStateFile: file JSON cookie/phiên — dùng khi usePersistentProfile = false.
 *
 * Cốc Cốc: useCocCoc = true → executablePath tới browser.exe.
 *
 * usePersistentProfile = true: dùng thư mục User Data thật (đã đăng nhập trên Cốc Cốc).
 * Bắt buộc đóng hết cửa sổ Cốc Cốc (và tiến trình nền nếu có) trước khi chạy crawl/save-auth.
 */
export const CONFIGURATION = {
  URL: 'https://learning.oreilly.com/library/view/micro-frontends-in/9781617296871/OEBPS/Text/full_toc.xhtml',
  loginUrl: 'https://www.oreilly.com',
  /** Một file PDF gộp tất cả chương (mỗi chương bắt đầu trang mới). */
  outputPdf: 'output.pdf',
  authStateFile: 'auth.json',

  useCocCoc: true,
  /** Để trống: tự tìm trên Windows; hoặc ví dụ: C:\\Program Files\\CocCoc\\Browser\\Application\\browser.exe */
  browserExecutablePath: 'C:\\Program Files\\CocCoc\\Browser\\Application\\browser.exe',

  /** true: dùng profile Cốc Cốc đã đăng nhập sẵn (không cần auth.json). false: dùng Chromium tạm + auth.json */
  usePersistentProfile: true,
  /**
   * Thư mục User Data của Cốc Cốc (cùng cấp với thư mục "Default", có file "Local State").
   * Để trống: Windows — %LOCALAPPDATA%\\CocCoc\\Browser\\User Data
   */
  userDataDir: 'C:\\Users\\user\\AppData\\Local\\CocCoc\\Browser\\User Data',

  /** Crawl: headless. Nếu vẫn Access Denied, thử đặt false (mở cửa sổ khi crawl). */
  crawlHeadless: false,

  /** Sau khi domcontentloaded, chờ (ms) rồi mới đọc nội dung (lazy load). */
  waitAfterLoadMs: 10_000,

  /** Selector vùng nội dung chính (O’Reilly reader: #sbo-rt-content). */
  contentRootSelector: '#sbo-rt-content',

  /**
   * Link sang chương tiếp (O’Reilly: thẻ a.orm-Link-root có span caret “next”).
   * Khi không còn phần tử này → coi như chương cuối, dừng lặp.
   */
  nextChapterSelector: 'a.orm-Link-root:has(span[class*="_next_"])',

  /** Tối đa số chương xuất PDF (tránh lặp vô hạn nếu selector lỗi). */
  maxChapterIterations: 20,

  /** Sau setContent PDF: tối đa chờ (ms) để ảnh tải xong trước khi in PDF. */
  pdfImageLoadTimeoutMs: 180_000,
};

export function resolveAuthStatePath() {
  return resolve(process.cwd(), CONFIGURATION.authStateFile);
}

function defaultCocCocCandidates() {
  const list = [];
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) {
      list.push(
        join(process.env.LOCALAPPDATA, 'CocCoc', 'Browser', 'Application', 'browser.exe'),
      );
    }
    list.push('C:\\Program Files\\CocCoc\\Browser\\Application\\browser.exe');
    list.push('C:\\Program Files (x86)\\CocCoc\\Browser\\Application\\browser.exe');
  }
  return list;
}

/**
 * Thư mục User Data để launchPersistentContext, hoặc null nếu không dùng profile thật.
 */
export function resolveUserDataDir() {
  if (!CONFIGURATION.usePersistentProfile) {
    return null;
  }

  const configured = CONFIGURATION.userDataDir?.trim();
  if (configured) {
    const p = resolve(configured);
    if (!existsSync(p)) {
      throw new Error(`userDataDir không tồn tại: ${p}`);
    }
    return p;
  }

  const fromEnv = process.env.COCCOC_USER_DATA?.trim();
  if (fromEnv) {
    const p = resolve(fromEnv);
    if (!existsSync(p)) {
      throw new Error(`COCCOC_USER_DATA không tồn tại: ${p}`);
    }
    return p;
  }

  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const auto = join(process.env.LOCALAPPDATA, 'CocCoc', 'Browser', 'User Data');
    if (existsSync(auto)) {
      return auto;
    }
  }

  throw new Error(
    'usePersistentProfile bật nhưng không tìm thấy User Data Cốc Cốc. Đặt CONFIGURATION.userDataDir hoặc biến COCCOC_USER_DATA trỏ tới thư mục User Data (có file Local State). Hoặc tắt usePersistentProfile và dùng auth.json.',
  );
}

/**
 * @returns {string | undefined} executablePath cho chromium.launch, hoặc undefined nếu dùng Chromium mặc định của Playwright
 */
export function resolveBrowserExecutablePath() {
  if (!CONFIGURATION.useCocCoc) {
    return undefined;
  }

  const configured = CONFIGURATION.browserExecutablePath?.trim();
  if (configured) {
    const p = resolve(configured);
    if (!existsSync(p)) {
      throw new Error(`browserExecutablePath không tồn tại: ${p}`);
    }
    return p;
  }

  const fromEnv = process.env.COCCOC_PATH?.trim();
  if (fromEnv) {
    const p = resolve(fromEnv);
    if (!existsSync(p)) {
      throw new Error(`COCCOC_PATH không tồn tại: ${p}`);
    }
    return p;
  }

  for (const p of defaultCocCocCandidates()) {
    if (p && existsSync(p)) {
      return p;
    }
  }

  throw new Error(
    'Không tìm thấy Cốc Cốc (browser.exe). Cài Cốc Cốc, hoặc đặt CONFIGURATION.browserExecutablePath, hoặc biến môi trường COCCOC_PATH. ' +
      'Để tạm dùng Chromium kèm Playwright, đặt useCocCoc: false trong config.js.',
  );
}

/**
 * @param {boolean} headless
 */
export function getChromiumLaunchOptions(headless) {
  const executablePath = resolveBrowserExecutablePath();
  return {
    headless,
    ...(executablePath ? { executablePath } : {}),
  };
}
