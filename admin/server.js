/**
 * Al Humam Advanced Contracting — Local Development Server & Bilingual CMS Runner
 * Allows testing the CMS locally with Node.js before uploading PHP files to ProFreeHost / Hostinger!
 * 
 * Features:
 * - Full Bilingual Support: Arabic & English standalone article pages
 * - Synchronous Multi-Page Updates:
 *   * pages/media.html or pages/projects.html (Arabic subpage)
 *   * en/media.html or en/projects.html (English subpage)
 *   * index.html (Arabic root homepage)
 *   * en/index.html (English root homepage)
 * - Automatic Bilingual Sitemap.xml Synchronization on Add / Edit / Delete
 * - Full Arabic RTL Management Dashboard with Edit Mode & Preview Buttons
 * 
 * Usage: node admin/server.js
 * Access: http://localhost:3000/admin/
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const crypto = require('crypto');

const PORT = 3000;
const ROOT = path.resolve(__dirname, '..');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const activeSessions = new Map();

function getConfiguredAdminPassword() {
  if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim()) {
    return process.env.ADMIN_PASSWORD.trim();
  }
  const secretJsonPath = path.join(__dirname, 'secret.json');
  if (fs.existsSync(secretJsonPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(secretJsonPath, 'utf8'));
      if (parsed && typeof parsed.admin_password === 'string' && parsed.admin_password.trim()) {
        return parsed.admin_password.trim();
      }
    } catch (_) {}
  }
  return '';
}

function verifyPasswordSafe(input, expected) {
  if (!input || !expected) return false;
  const a = Buffer.from(String(input), 'utf8');
  const b = Buffer.from(String(expected), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isValidSession(sid) {
  if (!sid || !activeSessions.has(sid)) return false;
  const exp = activeSessions.get(sid);
  if (Date.now() > exp) {
    activeSessions.delete(sid);
    return false;
  }
  return true;
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon'
};

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseCookies(req) {
  const list = {};
  const rc = req.headers.cookie;
  if (rc) {
    rc.split(';').forEach(cookie => {
      const parts = cookie.split('=');
      list[parts.shift().trim()] = decodeURI(parts.join('='));
    });
  }
  return list;
}

function purgeDuplicateCards(filePath, isProject = false) {
  if (!fs.existsSync(filePath)) return;
  let html = fs.readFileSync(filePath, "utf8");
  if (!html || html.length < 500) return;

  const tagPattern = isProject
    ? /<div\b[^>]*class=["'][^"']*\bproject-card\b(?!__)[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi
    : /<article\b[^>]*class=["'][^"']*\bmedia-card\b[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi;

  const seen = new Set();
  const toRemove = [];
  let m;
  while ((m = tagPattern.exec(html)) !== null) {
    const fullBlock = m[0];
    const inner = m[1];
    const hm = inner.match(/href=["']([^"']+)/i);
    if (hm) {
      const slug = path.basename(hm[1], path.extname(hm[1])).toLowerCase();
      if (slug) {
        if (seen.has(slug)) {
          toRemove.push(fullBlock);
        } else {
          seen.add(slug);
        }
      }
    }
  }

  if (toRemove.length > 0) {
    toRemove.forEach(b => { html = html.replace(b, ""); });
    fs.writeFileSync(filePath, html, "utf8");
  }
}

function extractHtmlArticleContent(filePath) {
  if (!fs.existsSync(filePath)) return '';
  const html = fs.readFileSync(filePath, 'utf8');
  if (!html) return '';
  
  const startPos = html.indexOf('class="article-content-wrapper"');
  if (startPos !== -1) {
    const gtPos = html.indexOf('>', startPos);
    if (gtPos !== -1) {
      const sub = html.substring(gtPos + 1);
      let endPos = sub.indexOf('<div class="gallery-section"');
      if (endPos === -1) endPos = sub.indexOf('<div class="article-back"');
      if (endPos === -1) endPos = sub.indexOf('<footer');
      if (endPos === -1) endPos = sub.indexOf('</div>\n        </div>');
      if (endPos === -1) endPos = sub.indexOf('</div>\r\n        </div>');
      let res = endPos !== -1 ? sub.substring(0, endPos) : sub;
      res = res.replace(/(?:\s*<\/div>\s*)+$/i, '').trim();
      return res;
    }
  }
  const m = html.match(/<div\b[^>]*class=["']article-content-wrapper["'][^>]*>([\s\S]*?)<\/div>\s*(?:<div|<footer|<\/div>)/i);
  if (m) {
    return m[1].replace(/(?:\s*<\/div>\s*)+$/i, '').trim();
  }
  return '';
}

function loadData() {
  purgeDuplicateCards(path.join(ROOT, "pages", "media.html"), false);
  purgeDuplicateCards(path.join(ROOT, "en", "media.html"), false);
  purgeDuplicateCards(path.join(ROOT, "pages", "projects.html"), true);
  purgeDuplicateCards(path.join(ROOT, "en", "projects.html"), true);

  const file = path.join(ROOT, 'data', 'content.json');
  if (fs.existsSync(file)) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      let changed = false;
      if (Array.isArray(data.projects)) {
        const cleanProj = [];
        const seen = new Set();
        for (const p of data.projects) {
          const slug = (p.file || p.id || '').replace(/\.html$/i, '').toLowerCase();
          if (!slug.startsWith('article-project-') && (slug.startsWith('article-news-') || slug.includes('innovation'))) {
            changed = true;
            continue;
          }
          if (!seen.has(slug)) {
            seen.add(slug);
            if (p.image && p.image.includes('gov-hq.avif')) { p.image = '../images/project_gov.avif'; changed = true; }
            if (p.image && p.image.includes('residential.avif')) { p.image = '../images/project_resid.avif'; changed = true; }
            if (p.image && p.image.includes('highway.avif')) { p.image = '../images/project_infra.avif'; changed = true; }
            if (p.image && p.image.includes('industrial.avif')) { p.image = '../images/project_indust.avif'; changed = true; }
            cleanProj.push(p);
          }
        }
        data.projects = cleanProj;
      }
      if (Array.isArray(data.articles)) {
        const cleanArt = [];
        const seen = new Set();
        for (const a of data.articles) {
          const slug = (a.file || a.id || '').replace(/\.html$/i, '').toLowerCase();
          if (slug.startsWith('article-project-')) {
            changed = true;
            continue;
          }
          if (!seen.has(slug)) {
            seen.add(slug);
            cleanArt.push(a);
          }
        }
        data.articles = cleanArt;
      }
      // Dynamic refresh: Read latest content and metadata directly from actual HTML files on disk
      const PAGES_DIR = path.join(ROOT, 'pages');
      const EN_DIR = path.join(ROOT, 'en');

      if (Array.isArray(data.articles)) {
        const validArticles = [];
        for (const art of data.articles) {
          const file = art.file || (art.id + '.html');
          const arFile = path.join(PAGES_DIR, file);
          const enFile = path.join(EN_DIR, file);

          if (!fs.existsSync(arFile) && !fs.existsSync(enFile)) {
            changed = true;
            continue;
          }

          const cntAr = extractHtmlArticleContent(arFile);
          const cntEn = extractHtmlArticleContent(enFile);
          if (cntAr && cntAr !== art.content_ar) {
            art.content_ar = cntAr;
            changed = true;
          }
          if (cntEn && cntEn !== art.content_en) {
            art.content_en = cntEn;
            changed = true;
          }

          if (fs.existsSync(arFile)) {
            const htmlAr = fs.readFileSync(arFile, 'utf8');
            const tm = htmlAr.match(/<h1[^>]*id=["']articleTitle["'][^>]*data-ar=["']([^"']+)["']/i) ||
                       htmlAr.match(/<h1[^>]*id=["']articleTitle["'][^>]*data-en=["'][^"']+["'][^>]*data-ar=["']([^"']+)["']/i);
            if (tm && tm[1] && tm[1] !== art.title_ar) {
              art.title_ar = tm[1];
              changed = true;
            }
            const dm = htmlAr.match(/id=["']articleDate["'][^>]*data-ar=["']([^"']+)["']/i) ||
                       htmlAr.match(/id=["']articleDate["'][^>]*data-en=["'][^"']+["'][^>]*data-ar=["']([^"']+)["']/i);
            if (dm && dm[1] && dm[1] !== art.date_ar) {
              art.date_ar = dm[1];
              changed = true;
            }
          }

          if (fs.existsSync(enFile)) {
            const htmlEn = fs.readFileSync(enFile, 'utf8');
            const tmEn = htmlEn.match(/<h1[^>]*id=["']articleTitle["'][^>]*data-en=["']([^"']+)["']/i) ||
                         htmlEn.match(/<h1[^>]*id=["']articleTitle["'][^>]*data-ar=["'][^"']+["'][^>]*data-en=["']([^"']+)["']/i);
            if (tmEn && tmEn[1] && tmEn[1] !== art.title_en) {
              art.title_en = tmEn[1];
              changed = true;
            }
            const dmEn = htmlEn.match(/id=["']articleDate["'][^>]*data-en=["']([^"']+)["']/i) ||
                         htmlEn.match(/id=["']articleDate["'][^>]*data-ar=["'][^"']+["'][^>]*data-en=["']([^"']+)["']/i);
            if (dmEn && dmEn[1] && dmEn[1] !== art.date_en) {
              art.date_en = dmEn[1];
              changed = true;
            }
          }

          validArticles.push(art);
        }
        data.articles = validArticles;
      }

      if (Array.isArray(data.projects)) {
        const validProjects = [];
        for (const proj of data.projects) {
          const file = proj.file || (proj.id + '.html');
          const arFile = path.join(PAGES_DIR, file);
          const enFile = path.join(EN_DIR, file);

          if (!fs.existsSync(arFile) && !fs.existsSync(enFile)) {
            changed = true;
            continue;
          }

          const cntAr = extractHtmlArticleContent(arFile);
          const cntEn = extractHtmlArticleContent(enFile);
          if (cntAr && cntAr !== proj.content_ar) {
            proj.content_ar = cntAr;
            changed = true;
          }
          if (cntEn && cntEn !== proj.content_en) {
            proj.content_en = cntEn;
            changed = true;
          }

          validProjects.push(proj);
        }
        data.projects = validProjects;
      }

      if (changed) {
        fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
      }
      return data;
    } catch(e) {}
  }
  return { articles: [], projects: [] };
}

function saveData(data) {
  const file = path.join(ROOT, 'data', 'content.json');
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function updateSitemap(fileName, action = 'add') {
  const sitemapPath = path.join(ROOT, 'sitemap.xml');
  if (!fs.existsSync(sitemapPath)) return;
  let sitemap = fs.readFileSync(sitemapPath, 'utf8');
  const locAr = 'https://www.alhumam.com.sa/pages/' + fileName;
  const locEn = 'https://www.alhumam.com.sa/en/' + fileName;
  const today = new Date().toISOString().split('T')[0];

  if (action === 'delete') {
    const regexAr = new RegExp(`[\\t ]*<url>\\s*<loc>${escapeRegex(locAr)}<\\/loc>[\\s\\S]*?<\\/url>\\s*`, 'gi');
    const regexEn = new RegExp(`[\\t ]*<url>\\s*<loc>${escapeRegex(locEn)}<\\/loc>[\\s\\S]*?<\\/url>\\s*`, 'gi');
    sitemap = sitemap.replace(regexAr, '').replace(regexEn, '');
    fs.writeFileSync(sitemapPath, sitemap, 'utf8');
    return;
  }

  if (sitemap.includes(`<loc>${locAr}</loc>`)) {
    const regexAr = new RegExp(`(<loc>${escapeRegex(locAr)}<\\/loc>[\\s\\S]*?<lastmod>)[^<]+(<\\/lastmod>)`, 'i');
    sitemap = sitemap.replace(regexAr, `$1${today}$2`);
  }
  if (sitemap.includes(`<loc>${locEn}</loc>`)) {
    const regexEn = new RegExp(`(<loc>${escapeRegex(locEn)}<\\/loc>[\\s\\S]*?<lastmod>)[^<]+(<\\/lastmod>)`, 'i');
    sitemap = sitemap.replace(regexEn, `$1${today}$2`);
  }
  if (!sitemap.includes(`<loc>${locAr}</loc>`) && !sitemap.includes(`<loc>${locEn}</loc>`)) {
    const newBlock = `  <url>\r\n    <loc>${locAr}</loc>\r\n    <xhtml:link rel="alternate" hreflang="ar" href="${locAr}"/>\r\n    <xhtml:link rel="alternate" hreflang="en" href="${locEn}"/>\r\n    <xhtml:link rel="alternate" hreflang="x-default" href="${locAr}"/>\r\n    <lastmod>${today}</lastmod>\r\n    <changefreq>monthly</changefreq>\r\n    <priority>0.8</priority>\r\n  </url>\r\n  <url>\r\n    <loc>${locEn}</loc>\r\n    <xhtml:link rel="alternate" hreflang="en" href="${locEn}"/>\r\n    <xhtml:link rel="alternate" hreflang="ar" href="${locAr}"/>\r\n    <xhtml:link rel="alternate" hreflang="x-default" href="${locAr}"/>\r\n    <lastmod>${today}</lastmod>\r\n    <changefreq>monthly</changefreq>\r\n    <priority>0.8</priority>\r\n  </url>\r\n</urlset>`;
    sitemap = sitemap.replace('</urlset>', newBlock);
  }
  fs.writeFileSync(sitemapPath, sitemap, 'utf8');
}

function removeCardFromListing(pagePath, fileName, type) {
  if (!fs.existsSync(pagePath)) return false;
  let html = fs.readFileSync(pagePath, 'utf8');
  if (!html || html.length < 500) return false;

  const baseSlug = path.basename(fileName, '.html');
  if (!baseSlug) return false;

  html = html.replace(/\\n/g, '').replace(/\n/g, '');
  const hrefRegex = new RegExp('href=["\x27](?:[^"\x27\/>]*\/)?' + escapeRegex(baseSlug) + '(?:\.html)?["\x27]', 'i');

  const isProject = (type === 'project');
  const cardStartRegex = isProject
    ? /<div\b[^>]*class=["\x27][^"\x27]*\bproject-card\b(?!__)[^"\x27]*["\x27][^>]*>/gi
    : /<article\b[^>]*class=["\x27][^"\x27]*\bmedia-card\b[^"\x27]*["\x27][^>]*>/gi;

  let result = '';
  let lastIndex = 0;
  let match;

  while ((match = cardStartRegex.exec(html)) !== null) {
    result += html.substring(lastIndex, match.index);
    const startIndex = match.index;
    let endIndex = -1;

    if (isProject) {
      let depth = 0;
      const tagRegex = /<\/?div\b[^>]*>/gi;
      tagRegex.lastIndex = startIndex;
      let tagMatch;
      while ((tagMatch = tagRegex.exec(html)) !== null) {
        if (tagMatch[0].startsWith('</')) {
          depth--;
          if (depth === 0) {
            endIndex = tagRegex.lastIndex;
            break;
          }
        } else if (!tagMatch[0].endsWith('/>')) {
          depth++;
        }
      }
    } else {
      const endArticle = /<\/article>/gi;
      endArticle.lastIndex = startIndex;
      const endMatch = endArticle.exec(html);
      if (endMatch) {
        endIndex = endArticle.lastIndex;
      }
    }

    if (endIndex !== -1) {
      const cardBlock = html.substring(startIndex, endIndex);
      if (hrefRegex.test(cardBlock)) {
        // Target card found and removed (skip appending it)
      } else {
        result += cardBlock;
      }
      lastIndex = endIndex;
      cardStartRegex.lastIndex = endIndex;
    } else {
      result += match[0];
      lastIndex = startIndex + match[0].length;
    }
  }

  result += html.substring(lastIndex);

  if (result !== html && result.length >= (html.length - 35000)) {
    fs.writeFileSync(pagePath, result, 'utf8');
    return true;
  }
  return false;
}

/**
 * Sanitizes and formats article body HTML safely while preserving rich formatting
 * (h2, h3, h4, strong, b, em, i, span.gold-text, blockquote, ul, ol, li, p, br, a).
 * If plain text without tags is provided, converts paragraphs to <p> tags.
 */
function extractAndSaveInlineImages(content, prefix = 'inline') {
  if (!content) return content;
  return content.replace(/src=["'](data:image\/([a-zA-Z0-9+]+);base64,([^"']+))["']/gi, (match, fullData, extRaw, b64) => {
    let ext = extRaw.toLowerCase();
    if (ext === 'jpeg') ext = 'jpg';
    try {
      const buffer = Buffer.from(b64, 'base64');
      const safeName = `${prefix}_${Date.now()}_${Math.floor(Math.random() * 9000 + 1000)}.${ext}`;
      const targetDir = path.join(ROOT, 'images', 'articles');
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      fs.writeFileSync(path.join(targetDir, safeName), buffer);
      return `src="../images/articles/${safeName}"`;
    } catch(e) {
      return match;
    }
  });
}

function sanitizeArticleHtml(content) {
  if (!content) return '';
  const hasTags = /<[a-z][\s\S]*>/i.test(content);
  if (hasTags) {
    let clean = content.replace(/<\s*(script|iframe|object|embed|applet|meta|link|style|form|input|button|select)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    clean = clean.replace(/<\s*(script|iframe|object|embed|applet|meta|link|style|form|input|button|select)[^>]*\/?>/gi, '');
    clean = clean.replace(/\s*on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    clean = clean.replace(/href\s*=\s*["']\s*javascript:[^"']*["']/gi, 'href="#"');

    const lines = clean.split(/\r?\n/);
    const result = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/^<(h[1-6]|p|ul|ol|li|blockquote|div|figure|figcaption|img)\b/i.test(trimmed) || /^<\/(figure|figcaption|ul|ol|div|blockquote)>/i.test(trimmed)) {
        result.push('                ' + trimmed);
      } else {
        result.push('                <p>' + trimmed + '</p>');
      }
    }
    return result.join('\r\n');
  } else {
    const paras = content.trim().split(/\r?\n\s*\r?\n/);
    const result = [];
    for (const para of paras) {
      const trimmed = para.trim();
      if (trimmed) {
        const withBr = escapeHtml(trimmed).replace(/\r?\n/g, '<br>');
        result.push('                <p>' + withBr + '</p>');
      }
    }
    return result.join('\r\n');
  }
}

function _oldSanitize(content) {
  if (!content) return '';
  const hasTags = /<[a-z][\s\S]*>/i.test(content);
  if (hasTags) {
    let clean = content.replace(/<\s*(script|iframe|object|embed|applet|meta|link|style|form|input|button|select)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    clean = clean.replace(/<\s*(script|iframe|object|embed|applet|meta|link|style|form|input|button|select)[^>]*\/?>/gi, '');
    clean = clean.replace(/\s*on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    clean = clean.replace(/href\s*=\s*["']\s*javascript:[^"']*["']/gi, 'href="#"');

    const lines = clean.split('\r\n');
    const result = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/^<(h[1-6]|p|ul|ol|li|blockquote|div)\b/i.test(trimmed)) {
        result.push('                ' + trimmed);
      } else {
        result.push('                <p>' + trimmed + '</p>');
      }
    }
    return result.join('\r\n');
  } else {
    const paras = content.trim().split(/\r?\r\n\s*\r?\r\n/);
    const result = [];
    for (const para of paras) {
      const trimmed = para.trim();
      if (trimmed) {
        const withBr = escapeHtml(trimmed).replace(/\r?\r\n/g, '<br>');
        result.push('                <p>' + withBr + '</p>');
      }
    }
    return result.join('\r\n');
  }
}

function injectCardIntoGrid(pagePath, gridClass, cardHtml, fileName = '', type = 'article', maxCards = null) {
  if (!fs.existsSync(pagePath)) return false;

  // Clean any pre-existing card for this file/slug FIRST to guarantee 0 duplicates
  if (fileName) {
    removeCardFromListing(pagePath, fileName, type);
  }

  let content = fs.readFileSync(pagePath, 'utf8');
  if (!content || content.length < 500) return false;

  // Clean stray literal \n
  content = content.replace(/\\n/g, '');

  const pattern = new RegExp(`(<div\\b[^>]*class="[^"]*\\b${escapeRegex(gridClass)}\\b[^"]*"[^>]*>)`, 'i');
  if (pattern.test(content)) {
    let updated = content.replace(pattern, `$1\r\n${cardHtml}`);
    if (updated && updated.length > content.length) {
      if (maxCards && maxCards > 0) {
        if (type === 'article') {
          const cards = updated.match(/<article\b[^>]*class="[^"]*\bmedia-card\b[^"]*"[\s\S]*?<\/article>/gi) || [];
          if (cards.length > maxCards) {
            const keptCards = cards.slice(0, maxCards);
            const newInner = '\n' + keptCards.join('\n');
            const sectionPattern = new RegExp(`(<div\\b[^>]*class="[^"]*\\b${escapeRegex(gridClass)}\\b[^"]*"[^>]*>)[\\s\\S]*?(<\\/section>)`, 'i');
            if (sectionPattern.test(updated)) {
              updated = updated.replace(sectionPattern, `$1${newInner}\n            </div>\n        </div>\n    $2`);
            }
          }
        } else if (type === 'project') {
          const cards = updated.match(/<div\b[^>]*class="[^"]*\bproject-card\b(?!__)[^"]*"[^>]*>[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/gi) || [];
          const effectiveMax = 12; // Projects slider supports multi-card carousel navigation
          if (cards.length > effectiveMax) {
            const keptCards = cards.slice(0, maxCards);
            const newInner = '\n' + keptCards.join('\n');
            const sectionPattern = /(<div\b[^>]*id=["']projectsSlider["'][^>]*>)[\s\S]*?(<\/section>)/i;
            if (sectionPattern.test(updated)) {
              updated = updated.replace(sectionPattern, `$1${newInner}\n                </div>\n            </div>\n        </div>\n    $2`);
            }
          }
        }
      }
      fs.writeFileSync(pagePath, updated, 'utf8');
      return true;
    }
  }
  return false;
}

function syncHomepageCards(type = 'article', pool = []) {
  try {
    const homeAr = path.join(ROOT, 'index.html');
    const homeEn = path.join(ROOT, 'en', 'index.html');
    if (!fs.existsSync(homeAr) || !fs.existsSync(homeEn)) return false;

    let contentAr = fs.readFileSync(homeAr, 'utf8');
    let contentEn = fs.readFileSync(homeEn, 'utf8');
    if (!contentAr || !contentEn) return false;

    const filteredPool = pool.filter(item => {
      const slug = path.basename(item.file || `${item.id}.html`, '.html').toLowerCase();
      if (type === 'project') {
        return slug.startsWith('article-project-') || item.type === 'project';
      } else {
        return !slug.startsWith('article-project-');
      }
    });

    const topItems = filteredPool.slice(0, 3);
    if (!topItems.length) return false;

    if (type === 'article') {
      let arCards = '';
      let enCards = '';

      topItems.forEach((art, idx) => {
        const delayAttr = idx > 0 ? ` data-aos-delay="${idx * 100}"` : '';
        const titleAr = art.title_ar || '';
        const titleEn = art.title_en || titleAr;
        const dateAr = art.date_ar || 'أكتوبر 2026';
        const dateEn = art.date_en || 'October 2026';
        const file = art.file || '';

        const imgRaw = art.image || 'images/articles/news-gov.jpg';
        const imgAr = imgRaw.replace(/^\.\.\//, '');
        const imgEn = (imgRaw.startsWith('http') || imgRaw.startsWith('../')) ? imgRaw : '../' + imgRaw;

        arCards += `\n                <article class="media-card" data-aos="fade-up"${delayAttr}>\n` +
          `                    <div class="media-card__img" style="background-image: url('${escapeHtml(imgAr)}');"></div>\n` +
          `                    <div class="media-card__body">\n` +
          `                        <h3 class="media-card__title" data-en="${escapeHtml(titleEn)}" data-ar="${escapeHtml(titleAr)}">${escapeHtml(titleAr)}</h3>\n` +
          `                        <div class="media-card__footer">\n` +
          `                            <span class="media-card__date" data-en="${escapeHtml(dateEn)}" data-ar="${escapeHtml(dateAr)}">${escapeHtml(dateAr)}</span>\n` +
          `                            <a href="pages/${escapeHtml(file)}" class="media-card__link" data-en="Read More →" data-ar="اقرأ المزيد ←">اقرأ المزيد ←</a>\n` +
          `                        </div>\n` +
          `                    </div>\n` +
          `                </article>`;

        enCards += `\n                <article class="media-card" data-aos="fade-up"${delayAttr}>\n` +
          `                    <div class="media-card__img" style="background-image: url('${escapeHtml(imgEn)}');"></div>\n` +
          `                    <div class="media-card__body">\n` +
          `                        <h3 class="media-card__title" data-en="${escapeHtml(titleEn)}" data-ar="${escapeHtml(titleAr)}">${escapeHtml(titleEn)}</h3>\n` +
          `                        <div class="media-card__footer">\n` +
          `                            <span class="media-card__date" data-en="${escapeHtml(dateEn)}" data-ar="${escapeHtml(dateAr)}">${escapeHtml(dateEn)}</span>\n` +
          `                            <a href="${escapeHtml(file)}" class="media-card__link" data-en="Read More →" data-ar="اقرأ المزيد ←">Read More →</a>\n` +
          `                        </div>\n` +
          `                    </div>\n` +
          `                </article>`;
      });
      arCards += '\n            ';
      enCards += '\n            ';

      const pattern = /(<div\b[^>]*class=["'][^"']*\bmedia__grid\b[^"']*["'][^>]*>)[\s\S]*?(<\/section>)/i;
      if (pattern.test(contentAr)) {
        contentAr = contentAr.replace(pattern, `$1${arCards}\n            </div>\n        </div>\n    $2`);
        fs.writeFileSync(homeAr, contentAr, 'utf8');
      }
      if (pattern.test(contentEn)) {
        contentEn = contentEn.replace(pattern, `$1${enCards}\n            </div>\n        </div>\n    $2`);
        fs.writeFileSync(homeEn, contentEn, 'utf8');
      }
      return true;
    } else {
      let arCards = '';
      let enCards = '';

      topItems.forEach((proj, idx) => {
        const delayAttr = idx > 0 ? ` data-aos-delay="${idx * 50}"` : ' data-aos-delay="50"';
        const titleAr = proj.title_ar || '';
        const titleEn = proj.title_en || titleAr;
        const catAr = proj.category_ar || 'حكومي';
        const catEn = proj.category_en || 'Government';
        const scopeAr = proj.scope_ar || '';
        const scopeEn = proj.scope_en || '';
        const file = proj.file || '';

        const imgRaw = proj.image || 'images/project_gov.avif';
        const imgAr = imgRaw.replace(/^\.\.\//, '');
        const imgEn = (imgRaw.startsWith('http') || imgRaw.startsWith('../')) ? imgRaw : '../' + imgRaw;

        arCards += `\n                    <div class="project-card" data-aos="fade-up"${delayAttr}>\n` +
          `                        <div class="project-card__img" style="background-image: linear-gradient(to bottom, rgba(0,0,0,0.15), rgba(0,0,0,0.85)), url('${escapeHtml(imgAr)}'); background-size: cover; background-position: center;">\n` +
          `                            <div class="project-card__content">\n` +
          `                                <span class="project-card__tag" data-en="${escapeHtml(catEn)}" data-ar="${escapeHtml(catAr)}">${escapeHtml(catAr)}</span>\n` +
          `                                <h3 data-en="${escapeHtml(titleEn)}" data-ar="${escapeHtml(titleAr)}">${escapeHtml(titleAr)}</h3>\n` +
          `                                <p data-en="${escapeHtml(scopeEn)}" data-ar="${escapeHtml(scopeAr)}">${escapeHtml(scopeAr)}</p>\n` +
          `                            </div>\n` +
          `                            <a href="pages/${escapeHtml(file)}" class="project-card__link" data-en="Read More" data-ar="اقرأ المزيد">اقرأ المزيد</a>\n` +
          `                        </div>\n` +
          `                    </div>`;

        enCards += `\n                    <div class="project-card" data-aos="fade-up"${delayAttr}>\n` +
          `                        <div class="project-card__img" style="background-image: linear-gradient(to bottom, rgba(0,0,0,0.15), rgba(0,0,0,0.85)), url('${escapeHtml(imgEn)}'); background-size: cover; background-position: center;">\n` +
          `                            <div class="project-card__content">\n` +
          `                                <span class="project-card__tag" data-en="${escapeHtml(catEn)}" data-ar="${escapeHtml(catAr)}">${escapeHtml(catAr)}</span>\n` +
          `                                <h3 data-en="${escapeHtml(titleEn)}" data-ar="${escapeHtml(titleAr)}">${escapeHtml(titleEn)}</h3>\n` +
          `                                <p data-en="${escapeHtml(scopeEn)}" data-ar="${escapeHtml(scopeAr)}">${escapeHtml(scopeEn)}</p>\n` +
          `                            </div>\n` +
          `                            <a href="${escapeHtml(file)}" class="project-card__link" data-en="Read More" data-ar="اقرأ المزيد">Read More</a>\n` +
          `                        </div>\n` +
          `                    </div>`;
      });
      arCards += '\n                ';
      enCards += '\n                ';

      const sliderPattern = /(<div\b[^>]*id=["']projectsSlider["'][^>]*>)[\s\S]*?(<\/section>)/i;
      if (sliderPattern.test(contentAr)) {
        contentAr = contentAr.replace(sliderPattern, `$1${arCards}\n                </div>\n            </div>\n        </div>\n    $2`);
        fs.writeFileSync(homeAr, contentAr, 'utf8');
      }
      if (sliderPattern.test(contentEn)) {
        contentEn = sliderPattern.test(contentEn) ? contentEn.replace(sliderPattern, `$1${enCards}\n                </div>\n            </div>\n        </div>\n    $2`) : contentEn;
        fs.writeFileSync(homeEn, contentEn, 'utf8');
      }
      return true;
    }
  } catch (err) {
    console.error('syncHomepageCards error:', err);
    return false;
  }
}

function syncSubpageCards(type = 'project', pool = [], force = false) {
  try {
    if (!Array.isArray(pool) || pool.length === 0) return false;

    const subAr = path.join(ROOT, 'pages', type === 'project' ? 'projects.html' : 'media.html');
    const subEn = path.join(ROOT, 'en', type === 'project' ? 'projects.html' : 'media.html');
    if (!fs.existsSync(subAr) || !fs.existsSync(subEn)) return false;

    let contentAr = fs.readFileSync(subAr, 'utf8');
    let contentEn = fs.readFileSync(subEn, 'utf8');
    if (!contentAr || !contentEn) return false;

    if (type === 'project') {
      const cardRegex = /<div\b[^>]*class=["\x27][^"\x27]*\bproject-card\b(?!__)[^"\x27]*["\x27][^>]*>/gi;
      const mAr = contentAr.match(cardRegex) || [];
      const mEn = contentEn.match(cardRegex) || [];

      if (force || mAr.length === 0 || mAr.length < pool.length || mEn.length === 0 || mEn.length < pool.length) {
        let arCards = '';
        let enCards = '';

        pool.forEach((proj, idx) => {
          const delay = (idx % 5) * 100;
          const delayAttr = delay > 0 ? ` data-aos-delay="${delay}"` : '';
          const titleAr = proj.title_ar || '';
          const titleEn = proj.title_en || titleAr;
          const catAr = proj.category_ar || 'حكومي';
          const catEn = proj.category_en || 'Government';
          const scopeAr = proj.scope_ar || '';
          const scopeEn = proj.scope_en || '';
          const file = proj.file || '';

          const imgRaw = proj.image || '../images/project_gov.avif';
          const imgRel = (imgRaw.startsWith('http') || imgRaw.startsWith('../')) ? imgRaw : '../' + imgRaw;

          arCards += `\n                <div class="project-card" data-aos="fade-up"${delayAttr}>\n` +
            `                    <div class="project-card__img" style="background-image: linear-gradient(to bottom, rgba(0,0,0,0.15), rgba(0,0,0,0.85)), url('${escapeHtml(imgRel)}'); background-size: cover; background-position: center;">\n` +
            `                        <div class="project-card__content">\n` +
            `                            <span class="project-card__tag" data-en="${escapeHtml(catEn)}" data-ar="${escapeHtml(catAr)}">${escapeHtml(catAr)}</span>\n` +
            `                            <h3 data-en="${escapeHtml(titleEn)}" data-ar="${escapeHtml(titleAr)}">${escapeHtml(titleAr)}</h3>\n` +
            `                            <p data-en="${escapeHtml(scopeEn)}" data-ar="${escapeHtml(scopeAr)}">${escapeHtml(scopeAr)}</p>\n` +
            `                        </div>\n` +
            `                        <a href="${escapeHtml(file)}" class="project-card__link" data-en="Read More" data-ar="اقرأ المزيد">اقرأ المزيد</a>\n` +
            `                    </div>\n` +
            `                </div>`;

          enCards += `\n                <div class="project-card" data-aos="fade-up"${delayAttr}>\n` +
            `                    <div class="project-card__img" style="background-image: linear-gradient(to bottom, rgba(0,0,0,0.15), rgba(0,0,0,0.85)), url('${escapeHtml(imgRel)}'); background-size: cover; background-position: center;">\n` +
            `                        <div class="project-card__content">\n` +
            `                            <span class="project-card__tag" data-en="${escapeHtml(catEn)}" data-ar="${escapeHtml(catAr)}">${escapeHtml(catEn)}</span>\n` +
            `                            <h3 data-en="${escapeHtml(titleEn)}" data-ar="${escapeHtml(titleAr)}">${escapeHtml(titleEn)}</h3>\n` +
            `                            <p data-en="${escapeHtml(scopeEn)}" data-ar="${escapeHtml(scopeAr)}">${escapeHtml(scopeEn)}</p>\n` +
            `                        </div>\n` +
            `                        <a href="${escapeHtml(file)}" class="project-card__link" data-en="Read More" data-ar="اقرأ المزيد">Read More</a>\n` +
            `                    </div>\n` +
            `                </div>`;
        });

        arCards += '\n            ';
        enCards += '\n            ';

        const gridPattern = /(<div\b[^>]*class=["']projects__grid["'][^>]*>)[\s\S]*?(<\/section>)/i;
        if (gridPattern.test(contentAr)) {
          contentAr = contentAr.replace(gridPattern, `$1${arCards}</div>\n        </div>\n    $2`);
          fs.writeFileSync(subAr, contentAr, 'utf8');
        }
        if (gridPattern.test(contentEn)) {
          contentEn = contentEn.replace(gridPattern, `$1${enCards}</div>\n        </div>\n    $2`);
          fs.writeFileSync(subEn, contentEn, 'utf8');
        }
      }
    } else if (type === 'article') {
      const cardRegex = /<article\b[^>]*class=["\x27][^"\x27]*\bmedia-card\b[^"\x27]*["\x27][^>]*>/gi;
      const mAr = contentAr.match(cardRegex) || [];
      const mEn = contentEn.match(cardRegex) || [];

      if (force || mAr.length === 0 || mAr.length < pool.length || mEn.length === 0 || mEn.length < pool.length) {
        let arCards = '';
        let enCards = '';

        pool.forEach(art => {
          const titleAr = art.title_ar || '';
          const titleEn = art.title_en || titleAr;
          const dateAr = art.date_ar || 'أكتوبر 2026';
          const dateEn = art.date_en || 'October 2026';
          const file = art.file || '';

          const imgRaw = art.image || '../images/articles/news-gov.jpg';
          const imgRel = (imgRaw.startsWith('http') || imgRaw.startsWith('../')) ? imgRaw : '../' + imgRaw;

          arCards += `\n                <article class="media-card" data-aos="fade-up">\n` +
            `                    <div class="media-card__img" style="background-image: url('${escapeHtml(imgRel)}');"></div>\n` +
            `                    <div class="media-card__body">\n` +
            `                        <h3 class="media-card__title" data-en="${escapeHtml(titleEn)}" data-ar="${escapeHtml(titleAr)}">${escapeHtml(titleAr)}</h3>\n` +
            `                        <div class="media-card__footer">\n` +
            `                            <span class="media-card__date" data-en="${escapeHtml(dateEn)}" data-ar="${escapeHtml(dateAr)}">${escapeHtml(dateAr)}</span>\n` +
            `                            <a href="${escapeHtml(file)}" class="media-card__link" data-en="Read More →" data-ar="اقرأ المزيد ←">اقرأ المزيد ←</a>\n` +
            `                        </div>\n` +
            `                    </div>\n` +
            `                </article>`;

          enCards += `\n                <article class="media-card" data-aos="fade-up">\n` +
            `                    <div class="media-card__img" style="background-image: url('${escapeHtml(imgRel)}');"></div>\n` +
            `                    <div class="media-card__body">\n` +
            `                        <h3 class="media-card__title" data-en="${escapeHtml(titleEn)}" data-ar="${escapeHtml(titleAr)}">${escapeHtml(titleEn)}</h3>\n` +
            `                        <div class="media-card__footer">\n` +
            `                            <span class="media-card__date" data-en="${escapeHtml(dateEn)}" data-ar="${escapeHtml(dateAr)}">${escapeHtml(dateEn)}</span>\n` +
            `                            <a href="${escapeHtml(file)}" class="media-card__link" data-en="Read More →" data-ar="اقرأ المزيد ←">Read More →</a>\n` +
            `                        </div>\n` +
            `                    </div>\n` +
            `                </article>`;
        });

        arCards += '\n            ';
        enCards += '\n            ';

        const gridPattern = /(<div\b[^>]*class=["']media__grid["'][^>]*>)[\s\S]*?(<\/section>)/i;
        if (gridPattern.test(contentAr)) {
          contentAr = contentAr.replace(gridPattern, `$1${arCards}</div>\n        </div>\n    $2`);
          fs.writeFileSync(subAr, contentAr, 'utf8');
        }
        if (gridPattern.test(contentEn)) {
          contentEn = contentEn.replace(gridPattern, `$1${enCards}</div>\n        </div>\n    $2`);
          fs.writeFileSync(subEn, contentEn, 'utf8');
        }
      }
    }
    return true;
  } catch (err) {
    console.error('syncSubpageCards error:', err);
    return false;
  }
}

function applySiteTemplate(pageHtml, templatePath, altDir, fileName, type) {
  try {
    if (!fs.existsSync(templatePath)) return pageHtml;
    const tpl = fs.readFileSync(templatePath, 'utf8');
    if (!tpl || tpl.length < 5000) return pageHtml;
    const hStart = tpl.indexOf('<div class="site-main-bg"></div>');
    const hEnd = tpl.indexOf('</header>');
    const fStart = tpl.indexOf('<!-- ============ FOOTER ============ -->');
    const fEnd = tpl.lastIndexOf('</body>');
    if (hStart < 0 || hEnd < hStart || fStart < 0 || fEnd < fStart) return pageHtml;
    let header = tpl.slice(hStart, hEnd + 9);
    let footer = tpl.slice(fStart, fEnd);
    header = header.replace(/href="\.\.\/(en|pages)\/article-[^"]+"/, 'href="../' + altDir + '/' + fileName + '"');
    header = header.split(' nav__link--active').join('');
    const activeHref = type === 'project' ? 'projects\\.html' : 'media\\.html';
    header = header.replace(new RegExp('(<a href="' + activeHref + '"[^>]*class="nav__link)"'), '$1 nav__link--active"');
    footer = footer.replace(/\s*<script src="\.\.\/(script|article)\.js[^"]*"><\/script>/g, '').trimEnd()
      + '\r\n    <script src="../script.js?v=13.9"></script>\r\n    <script src="../article.js?v=14.0"></script>\r\n';
    // Back link identical to static pages
    let page = pageHtml.replace(/\s*<div style="margin-top: 45px;[^"]*">\s*<a href="([^"]+)" class="btn-primary"[^>]*data-en="([^"]*)" data-ar="([^"]*)">([^<]*)<\/a>\s*<\/div>\s*<\/div>\s*<\/div>/,
      (m, href, en, ar, txt) => {
        const isAr = /[\u0600-\u06FF]/.test(txt);
        const backEn = href.indexOf('projects') === 0 ? 'BACK TO PROJECTS' : 'BACK TO MEDIA CENTER';
        const backAr = href.indexOf('projects') === 0 ? 'العودة للمشاريع' : 'العودة للمركز الإعلامي';
        return '\r\n        </div>\r\n        <div class="article-back">\r\n            <a href="' + href + '" class="svc-cta__btn" data-en="' + backEn + '" data-ar="' + backAr + '">' + (isAr ? backAr : backEn) + '</a>\r\n        </div>\r\n    </div>';
      });
    const pStart = page.indexOf('<div class="site-main-bg"></div>');
    const pHeaderEnd = page.indexOf('</header>');
    const pFooterStart = page.indexOf('<!-- ============ FOOTER ============ -->');
    const pEnd = page.lastIndexOf('</body>');
    if (pStart < 0 || pHeaderEnd < 0 || pFooterStart < 0 || pEnd < 0) return pageHtml;
    const result = page.slice(0, pStart) + header + page.slice(pHeaderEnd + 9, pFooterStart) + footer + page.slice(pEnd);
    return result.length > 3000 ? result : pageHtml;
  } catch (e) { return pageHtml; }
}

function generateArabicArticlePage({ fileName, title_ar, title_en, category_ar, date_ar, date_en, author_ar, author_en, scope_ar, image, excerpt_ar, paragraphsHtmlAr, type, gallery = [] }) {
  const backUrl = type === 'project' ? 'projects.html' : 'media.html';
  const backTextAr = type === 'project' ? '← العودة إلى قائمة مشاريعنا' : '← العودة إلى المركز الإعلامي';
  const backTextEn = type === 'project' ? '← Back to Featured Projects' : '← Back to Media Center';

  let galleryHtmlAr = '';
  if (gallery && Array.isArray(gallery) && gallery.length > 0) {
    galleryHtmlAr = `
            <div class="gallery-section">
                <div class="gallery-header">
                    <h3 class="gallery-title" data-en="Project Gallery" data-ar="معرض صور المشروع">معرض صور المشروع</h3>
                    <div class="gallery-nav-controls">
                        <button type="button" class="gallery-slider-btn gallery-slider-btn--prev" aria-label="Previous Slide">
                            <svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6"></polyline></svg>
                        </button>
                        <button type="button" class="gallery-slider-btn gallery-slider-btn--next" aria-label="Next Slide">
                            <svg viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"></polyline></svg>
                        </button>
                    </div>
                </div>
                <div class="gallery-slider-wrapper">
                    <div class="gallery-slider">` +
      gallery.map((gImg, idx) => `
                        <div class="gallery-slide gallery-item" data-gallery-index="${idx}">
                            <img src="${escapeHtml(gImg)}" loading="lazy" alt="${escapeHtml(title_ar)} - صورة ${idx + 1}">
                            <div class="gallery-item__badge" title="تكبير الصورة"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line><line x1="11" y1="8" x2="11" y2="14"></line><line x1="8" y1="11" x2="14" y2="11"></line></svg></div>
                        </div>`).join('') + `
                    </div>
                </div>
            </div>`;
  }

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="icon" type="image/x-icon" href="../favicon.ico">
    <link rel="icon" type="image/png" sizes="32x32" href="../images/favicon-32x32.png">
    <link rel="icon" type="image/png" sizes="16x16" href="../images/favicon-16x16.png">
    <link rel="apple-touch-icon" sizes="180x180" href="../apple-touch-icon.png">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&family=Outfit:wght@300;400;500;600&family=Rajdhani:wght@300;400;500;600;700&family=Tajawal:wght@300;400;500;700;800;900&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="../style.css?v=13.9">
    <link rel="stylesheet" href="../article.css">
    <!-- Google Tag Manager -->
    <script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
    new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
    j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
    'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
    })(window,document,'script','dataLayer','GTM-TFXX823L');</script>
    <!-- End Google Tag Manager -->
    <title>${escapeHtml(title_ar)} | شركة الهمام المتقدمة</title>
    <meta name="description" content="${escapeHtml(excerpt_ar)}">
    <link rel="canonical" href="https://www.alhumam.com.sa/pages/${fileName}">
    <link rel="alternate" hreflang="ar" href="https://www.alhumam.com.sa/pages/${fileName}">
    <link rel="alternate" hreflang="en" href="https://www.alhumam.com.sa/en/${fileName}">
    <link rel="alternate" hreflang="x-default" href="https://www.alhumam.com.sa/pages/${fileName}">
    <meta property="og:type" content="article">
    <meta property="og:title" content="${escapeHtml(title_ar)} | شركة الهمام المتقدمة">
    <meta property="og:description" content="${escapeHtml(excerpt_ar)}">
    <meta property="og:url" content="https://www.alhumam.com.sa/pages/${fileName}">
    <meta property="og:site_name" content="شركة الهمام المتقدمة للمقاولات | Al Humam Advanced">
    <meta property="og:image" content="${escapeHtml(image)}">
</head>
<body>
    <!-- Google Tag Manager (noscript) -->
    <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-TFXX823L"
    height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
    <!-- End Google Tag Manager (noscript) -->

    <div class="site-main-bg"></div>

    <!-- ============ TOP UTILITY BAR ============ -->
    <div class="top-utility-bar" id="topUtilityBar" aria-hidden="true">
        <div class="utility-bar__clock">
            <svg class="utility-bar__clock-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            <time class="utility-bar__time" id="utilityClockTime">00:00</time>
        </div>
        <div class="utility-bar__label">
            <span class="utility-bar__dot"></span>
            <span class="utility-bar__label-en">RIYADH, KSA</span>
            <span class="utility-bar__label-ar">الرياض، السعودية</span>
        </div>
    </div>

    <!-- ============ HEADER ============ -->
    <header class="header" id="header">
        <div class="header__container">
            <a href="../index.html" class="header__logo">
                <span class="logo-text logo-text--en">AL HUMAM<span class="logo-accent"> ADVANCED</span></span>
                <span class="logo-text logo-text--ar">الهمام المتقدمة<span class="logo-accent"> للمقاولات</span></span>
            </a>
            <nav class="header__nav" id="mainNav">
                <ul class="nav__list">
                    <li><a href="about.html" class="nav__link" data-en="ABOUT US" data-ar="من نحن">من نحن</a></li>
                    <li><a href="sustainability.html" class="nav__link" data-en="SUSTAINABILITY" data-ar="الاستدامة">الاستدامة</a></li>
                    <li><a href="services.html" class="nav__link" data-en="SERVICES" data-ar="خدماتنا">خدماتنا</a></li>
                    <li><a href="projects.html" class="nav__link ${type === 'project' ? 'nav__link--active' : ''}" data-en="PROJECTS" data-ar="مشاريعنا">مشاريعنا</a></li>
                    <li><a href="innovation.html" class="nav__link" data-en="INNOVATION" data-ar="الابتكار">الابتكار</a></li>
                    <li><a href="media.html" class="nav__link ${type === 'article' ? 'nav__link--active' : ''}" data-en="MEDIA CENTER" data-ar="المركز الإعلامي">المركز الإعلامي</a></li>
                    <li><a href="careers.html" class="nav__link" data-en="CAREERS" data-ar="التوظيف">التوظيف</a></li>
                    <li><a href="contact.html" class="nav__link" data-en="CONTACT" data-ar="اتصل بنا">اتصل بنا</a></li>
                </ul>
            </nav>
            <div class="header__actions">
                <a href="../en/${fileName}" class="lang-toggle" aria-label="Switch to English">EN</a>
                <button class="hamburger" id="hamburger" aria-label="Toggle Menu"><span></span><span></span><span></span></button>
            </div>
        </div>
    </header>

    <!-- ============ ARTICLE HERO ============ -->
    <div class="article-hero" id="articleHero" style="background-image: linear-gradient(rgba(0,0,0,0.55), rgba(0,0,0,0.85)), url('${escapeHtml(image)}'); background-size: cover; background-position: center;">
        <div class="article-header" id="articleHeader">
            <span class="badge-tag" style="display:inline-block; margin-bottom:12px; font-size:1rem; padding:4px 14px;">${escapeHtml(category_ar)}</span>
            <h1 class="article-title" id="articleTitle" data-en="${escapeHtml(title_en)}" data-ar="${escapeHtml(title_ar)}">${escapeHtml(title_ar)}</h1>
            <div class="article-meta">
                <span id="articleDate" data-en="${escapeHtml(date_en)}" data-ar="${escapeHtml(date_ar)}">${escapeHtml(date_ar)}</span>
                ${author_ar ? `<span id="articleAuthor" data-en="${escapeHtml(author_en)}" data-ar="${escapeHtml(author_ar)}">${escapeHtml(author_ar)}</span>` : ''}
                ${scope_ar ? `<span class="article-scope">${escapeHtml(scope_ar)}</span>` : ''}
            </div>
        </div>
    </div>

    <!-- ============ ARTICLE CONTENT ============ -->
    <div class="article-container">
        <div class="article-body" id="articleBody">
            <div class="article-content-wrapper">
${paragraphsHtmlAr}
            </div>${galleryHtmlAr}
            <div style="margin-top: 45px; padding-top: 25px; border-top: 1px solid rgba(255,255,255,0.1);">
                <a href="${backUrl}" class="btn-primary" style="display:inline-block; padding:10px 24px; text-decoration:none;" data-en="${backTextEn}" data-ar="${backTextAr}">${backTextAr}</a>
            </div>
        </div>
    </div>

    <!-- ============ FOOTER ============ -->
    <footer class="footer">
        <div class="container">
            <div class="footer__bottom">
                <p data-en="All Rights Reserved for © 2026 Al Humam Advanced" data-ar="جميع الحقوق محفوظة © 2026 شركة الهمام المتقدمة للمقاولات">جميع الحقوق محفوظة © 2026 شركة الهمام المتقدمة للمقاولات</p>
            </div>
        </div>
    </footer>

    <!-- WhatsApp Floating -->
    <a href="https://wa.me/966115077478" class="whatsapp-float" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp"><svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28"><path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/></svg></a>

    <script src="../article.js?v=14.0"></script>
    <script src="../script.js?v=13.9"></script>
</body>
</html>`;
}

function generateEnglishArticlePage({ fileName, title_ar, title_en, category_en, date_ar, date_en, author_ar, author_en, scope_en, image, excerpt_en, paragraphsHtmlEn, type, gallery = [] }) {
  const backUrl = type === 'project' ? 'projects.html' : 'media.html';
  const backTextEn = type === 'project' ? '← Back to Featured Projects' : '← Back to Media Center';

  let galleryHtmlEn = '';
  if (gallery && Array.isArray(gallery) && gallery.length > 0) {
    galleryHtmlEn = `
            <div class="gallery-section">
                <div class="gallery-header">
                    <h3 class="gallery-title" data-en="Project Gallery" data-ar="معرض صور المشروع">Project Gallery</h3>
                    <div class="gallery-nav-controls">
                        <button type="button" class="gallery-slider-btn gallery-slider-btn--prev" aria-label="Previous Slide">
                            <svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6"></polyline></svg>
                        </button>
                        <button type="button" class="gallery-slider-btn gallery-slider-btn--next" aria-label="Next Slide">
                            <svg viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"></polyline></svg>
                        </button>
                    </div>
                </div>
                <div class="gallery-slider-wrapper">
                    <div class="gallery-slider">` +
      gallery.map((gImg, idx) => `
                        <div class="gallery-slide gallery-item" data-gallery-index="${idx}">
                            <img src="${escapeHtml(gImg)}" loading="lazy" alt="${escapeHtml(title_en)} - Image ${idx + 1}">
                            <div class="gallery-item__badge" title="Enlarge image"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line><line x1="11" y1="8" x2="11" y2="14"></line><line x1="8" y1="11" x2="14" y2="11"></line></svg></div>
                        </div>`).join('') + `
                    </div>
                </div>
            </div>`;
  }

  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="icon" type="image/x-icon" href="../favicon.ico">
    <link rel="icon" type="image/png" sizes="32x32" href="../images/favicon-32x32.png">
    <link rel="icon" type="image/png" sizes="16x16" href="../images/favicon-16x16.png">
    <link rel="apple-touch-icon" sizes="180x180" href="../apple-touch-icon.png">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&family=Outfit:wght@300;400;500;600&family=Rajdhani:wght@300;400;500;600;700&family=Tajawal:wght@300;400;500;700;800;900&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="../style.css?v=13.9">
    <link rel="stylesheet" href="../article.css">
    <!-- Google Tag Manager -->
    <script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
    new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
    j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
    'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
    })(window,document,'script','dataLayer','GTM-TFXX823L');</script>
    <!-- End Google Tag Manager -->
    <title>${escapeHtml(title_en)} | Al Humam Advanced Contracting</title>
    <meta name="description" content="${escapeHtml(excerpt_en)}">
    <link rel="canonical" href="https://www.alhumam.com.sa/en/${fileName}">
    <link rel="alternate" hreflang="ar" href="https://www.alhumam.com.sa/pages/${fileName}">
    <link rel="alternate" hreflang="en" href="https://www.alhumam.com.sa/en/${fileName}">
    <link rel="alternate" hreflang="x-default" href="https://www.alhumam.com.sa/pages/${fileName}">
    <meta property="og:type" content="article">
    <meta property="og:title" content="${escapeHtml(title_en)} | Al Humam Advanced Contracting">
    <meta property="og:description" content="${escapeHtml(excerpt_en)}">
    <meta property="og:url" content="https://www.alhumam.com.sa/en/${fileName}">
    <meta property="og:site_name" content="Al Humam Advanced Contracting">
    <meta property="og:image" content="${escapeHtml(image)}">
</head>
<body>
    <!-- Google Tag Manager (noscript) -->
    <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-TFXX823L"
    height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
    <!-- End Google Tag Manager (noscript) -->

    <div class="site-main-bg"></div>

    <!-- ============ TOP UTILITY BAR ============ -->
    <div class="top-utility-bar" id="topUtilityBar" aria-hidden="true">
        <div class="utility-bar__clock">
            <svg class="utility-bar__clock-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            <time class="utility-bar__time" id="utilityClockTime">00:00</time>
        </div>
        <div class="utility-bar__label">
            <span class="utility-bar__dot"></span>
            <span class="utility-bar__label-en">RIYADH, KSA</span>
            <span class="utility-bar__label-ar">الرياض، السعودية</span>
        </div>
    </div>

    <!-- ============ HEADER ============ -->
    <header class="header" id="header">
        <div class="header__container">
            <a href="index.html" class="header__logo">
                <span class="logo-text logo-text--en">AL HUMAM<span class="logo-accent"> ADVANCED</span></span>
                <span class="logo-text logo-text--ar">الهمام المتقدمة<span class="logo-accent"> للمقاولات</span></span>
            </a>
            <nav class="header__nav" id="mainNav">
                <ul class="nav__list">
                    <li><a href="about.html" class="nav__link" data-en="ABOUT US" data-ar="من نحن">ABOUT US</a></li>
                    <li><a href="sustainability.html" class="nav__link" data-en="SUSTAINABILITY" data-ar="الاستدامة">SUSTAINABILITY</a></li>
                    <li><a href="services.html" class="nav__link" data-en="SERVICES" data-ar="خدماتنا">SERVICES</a></li>
                    <li><a href="projects.html" class="nav__link ${type === 'project' ? 'nav__link--active' : ''}" data-en="PROJECTS" data-ar="مشاريعنا">PROJECTS</a></li>
                    <li><a href="innovation.html" class="nav__link" data-en="INNOVATION" data-ar="الابتكار">INNOVATION</a></li>
                    <li><a href="media.html" class="nav__link ${type === 'article' ? 'nav__link--active' : ''}" data-en="MEDIA CENTER" data-ar="المركز الإعلامي">MEDIA CENTER</a></li>
                    <li><a href="careers.html" class="nav__link" data-en="CAREERS" data-ar="التوظيف">CAREERS</a></li>
                    <li><a href="contact.html" class="nav__link" data-en="CONTACT" data-ar="اتصل بنا">CONTACT</a></li>
                </ul>
            </nav>
            <div class="header__actions">
                <a href="../pages/${fileName}" class="lang-toggle" aria-label="التحويل إلى العربية">عربي</a>
                <button class="hamburger" id="hamburger" aria-label="Toggle Menu"><span></span><span></span><span></span></button>
            </div>
        </div>
    </header>

    <!-- ============ ARTICLE HERO ============ -->
    <div class="article-hero" id="articleHero" style="background-image: linear-gradient(rgba(0,0,0,0.55), rgba(0,0,0,0.85)), url('${escapeHtml(image)}'); background-size: cover; background-position: center;">
        <div class="article-header" id="articleHeader">
            <span class="badge-tag" style="display:inline-block; margin-bottom:12px; font-size:1rem; padding:4px 14px;">${escapeHtml(category_en)}</span>
            <h1 class="article-title" id="articleTitle" data-en="${escapeHtml(title_en)}" data-ar="${escapeHtml(title_ar)}">${escapeHtml(title_en)}</h1>
            <div class="article-meta">
                <span id="articleDate" data-en="${escapeHtml(date_en)}" data-ar="${escapeHtml(date_ar)}">${escapeHtml(date_en)}</span>
                ${author_en ? `<span id="articleAuthor" data-en="${escapeHtml(author_en)}" data-ar="${escapeHtml(author_ar)}">${escapeHtml(author_en)}</span>` : ''}
                ${scope_en ? `<span class="article-scope">${escapeHtml(scope_en)}</span>` : ''}
            </div>
        </div>
    </div>

    <!-- ============ ARTICLE CONTENT ============ -->
    <div class="article-container">
        <div class="article-body" id="articleBody">
            <div class="article-content-wrapper">
${paragraphsHtmlEn}
            </div>${galleryHtmlEn}
            <div style="margin-top: 45px; padding-top: 25px; border-top: 1px solid rgba(255,255,255,0.1);">
                <a href="${backUrl}" class="btn-primary" style="display:inline-block; padding:10px 24px; text-decoration:none;" data-en="${backTextEn}" data-ar="${backTextEn}">${backTextEn}</a>
            </div>
        </div>
    </div>

    <!-- ============ FOOTER ============ -->
    <footer class="footer">
        <div class="container">
            <div class="footer__bottom">
                <p data-en="All Rights Reserved for © 2026 Al Humam Advanced" data-ar="جميع الحقوق محفوظة © 2026 شركة الهمام المتقدمة للمقاولات">All Rights Reserved for © 2026 Al Humam Advanced</p>
            </div>
        </div>
    </footer>

    <!-- WhatsApp Floating -->
    <a href="https://wa.me/966115077478" class="whatsapp-float" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp"><svg viewBox="0 0 24 24" fill="currentColor" width="28" height="28"><path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/></svg></a>

    <script src="../article.js?v=14.0"></script>
    <script src="../script.js?v=13.9"></script>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true);
  let pathname = decodeURI(parsedUrl.pathname);

  // Authentication check (Server-side session only; no token bypass or static cookie)
  const cookies = parseCookies(req);
  const sid = cookies['alhumam_sid'] || '';
  const isLogged = isValidSession(sid);

  // Handle Logout
  if (pathname === '/admin/logout' || (pathname === '/admin/' && parsedUrl.query.action === 'logout')) {
    if (sid) activeSessions.delete(sid);
    res.writeHead(302, {
      'Set-Cookie': 'alhumam_sid=; Max-Age=0; Path=/admin; HttpOnly; SameSite=Lax',
      'Location': '/admin/'
    });
    res.end();
    return;
  }

  // Handle Login Post
  if ((pathname === '/admin/' || pathname === '/admin/index.php') && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
      const params = new URLSearchParams(body);
      const expectedPassword = getConfiguredAdminPassword();
      if (!expectedPassword) {
        res.writeHead(302, { 'Location': '/admin/?error=not_configured' });
        res.end();
        return;
      }
      if (verifyPasswordSafe(params.get('login_password'), expectedPassword)) {
        const newSid = crypto.randomBytes(32).toString('hex');
        activeSessions.set(newSid, Date.now() + SESSION_TTL_MS);
        res.writeHead(302, {
          'Set-Cookie': `alhumam_sid=${newSid}; Path=/admin; HttpOnly; SameSite=Lax`,
          'Location': '/admin/'
        });
        res.end();
      } else {
        res.writeHead(302, {
          'Location': '/admin/?error=invalid_password'
        });
        res.end();
      }
    });
    return;
  }

  // ================= HANDLE DELETE ACTION =================
  if (
    (pathname === '/admin/publish.php' && parsedUrl.query.action === 'delete') ||
    (pathname === '/admin/' && parsedUrl.query.action === 'delete') ||
    (pathname === '/admin/api/delete')
  ) {
    if (!isLogged) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
      return;
    }

    const deleteId = (parsedUrl.query.id || '').trim();
    const type = parsedUrl.query.type === 'project' ? 'project' : 'article';

    if (!deleteId) {
      res.writeHead(302, { 'Location': '/admin/?error=' + encodeURIComponent('معرف المقال غير موجود') });
      res.end();
      return;
    }

    const data = loadData();
    const targetCollection = type === 'project' ? 'projects' : 'articles';
    const foundIndex = data[targetCollection].findIndex(item => item.id === deleteId);

    if (foundIndex !== -1) {
      const itemToDelete = data[targetCollection][foundIndex];
      const fileToDelete = itemToDelete.file || '';

      // 1. Remove HTML files (strictly protect baseline pages)
      const protectedFiles = ['index.html', 'about.html', 'services.html', 'projects.html', 'media.html', 'careers.html', 'contact.html', 'innovation.html', 'sustainability.html'];
      if (fileToDelete && !protectedFiles.includes(fileToDelete.toLowerCase())) {
        const arPath = path.join(ROOT, 'pages', fileToDelete);
        const enPath = path.join(ROOT, 'en', fileToDelete);
        if (fs.existsSync(arPath)) { try { fs.unlinkSync(arPath); } catch(e) {} }
        if (fs.existsSync(enPath)) { try { fs.unlinkSync(enPath); } catch(e) {} }
      }

      // 2. Remove from JSON storage pool
      data[targetCollection].splice(foundIndex, 1);
      saveData(data);

      // 3. Remove both URLs from sitemap.xml
      if (fileToDelete) {
        updateSitemap(fileToDelete, 'delete');
      }

      // 4. Deterministically rebuild Homepage (top 3) and Subpages (all remaining)
      syncHomepageCards(type, data[targetCollection]);
      syncSubpageCards(type, data[targetCollection], true);

      if (pathname === '/admin/api/delete') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, deleted: fileToDelete }));
      } else {
        res.writeHead(302, { 'Location': `/admin/?success=deleted&type=${type}` });
        res.end();
      }
      return;
    } else {
      res.writeHead(302, { 'Location': '/admin/?error=' + encodeURIComponent('لم يتم العثور على العنصر المطلوب حذفه') });
      res.end();
      return;
    }
  }

  // ================= HANDLE INLINE IMAGE UPLOAD =================
  if ((pathname === '/admin/upload-inline.php' || pathname === '/admin/upload-inline' || pathname === '/admin/api/upload-inline') && req.method === 'POST') {
    if (!isLogged) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
      return;
    }

    let body = '';
    req.on('data', chunk => { body += chunk.toString('utf8'); });
    req.on('end', () => {
      try {
        let jsonData = {};
        if (body.startsWith('{')) {
          jsonData = JSON.parse(body);
        } else {
          const p = new URLSearchParams(body);
          jsonData = { base64: p.get('base64'), name: p.get('name') };
        }

        if (jsonData.base64) {
          const match = jsonData.base64.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
          if (match) {
            let ext = match[1].toLowerCase();
            if (ext === 'jpeg') ext = 'jpg';
            const buffer = Buffer.from(match[2], 'base64');
            const origName = jsonData.name || 'image.jpg';
            const cleanBase = path.basename(origName, path.extname(origName)).replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 30) || 'img';
            const safeFileName = `inline_${Date.now()}_${Math.floor(Math.random() * 900 + 100)}_${cleanBase}.${ext}`;
            const targetDir = path.join(ROOT, 'images', 'articles');
            if (!fs.existsSync(targetDir)) {
              fs.mkdirSync(targetDir, { recursive: true });
            }
            fs.writeFileSync(path.join(targetDir, safeFileName), buffer);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              success: true,
              url: `../images/articles/${safeFileName}`,
              fileName: safeFileName
            }));
            return;
          }
        }
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid image data' }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  // ================= HANDLE PUBLISH / EDIT POST =================
  if ((pathname === '/admin/api/publish' || pathname === '/admin/publish.php') && req.method === 'POST') {
    if (!isLogged) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
      return;
    }

    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
      try {
        let payload = {};
        const contentType = req.headers['content-type'] || '';
        if (contentType.includes('application/json')) {
          payload = JSON.parse(body);
        } else {
          const params = new URLSearchParams(body);
          params.forEach((val, key) => { payload[key] = val; });
        }

        const edit_id = (payload.edit_id || '').trim();
        const existing_file = (payload.existing_file || '').trim();
        const is_edit = Boolean(edit_id || existing_file);
        const type = payload.type === 'project' ? 'project' : 'article';

        // Bilingual Form Fields
        const title_ar = (payload.title_ar || '').trim();
        let title_en = (payload.title_en || '').trim();
        const category_ar = (payload.category_ar || (type === 'project' ? 'حكومي' : 'مشاريع حكومية')).trim();
        const category_en = (payload.category_en || (type === 'project' ? 'Government' : 'Government Projects')).trim();
        const arMonths = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
        const enMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const now = new Date();
        const defaultDateAr = arMonths[now.getMonth()] + ' ' + now.getFullYear();
        const defaultDateEn = enMonths[now.getMonth()] + ' ' + now.getFullYear();

        const date_ar = (fields.date_ar || '').trim() || (existingItem && existingItem.date_ar) || defaultDateAr;
        const date_en = (fields.date_en || '').trim() || (existingItem && existingItem.date_en) || defaultDateEn;
        const author_ar = (payload.author_ar || 'المكتب الإعلامي لشركة الهمام المتقدمة').trim();
        const author_en = (payload.author_en || 'Al Humam Press Office').trim();
        const scope_ar = (payload.scope_ar || '').trim();
        let scope_en = (payload.scope_en || '').trim();
        let excerpt_ar = (payload.excerpt_ar || '').trim();
        let excerpt_en = (payload.excerpt_en || '').trim();
        let content_ar = (payload.content_ar || '').trim();
        let content_en = (payload.content_en || '').trim();
        let uploadedImagePath = "";
        if (payload.image_file_data && typeof payload.image_file_data === "string" && payload.image_file_data.startsWith("data:image/")) {
          const match = payload.image_file_data.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
          if (match) {
            let ext = match[1].toLowerCase();
            if (ext === "jpeg") ext = "jpg";
            const buffer = Buffer.from(match[2], "base64");
            const cleanPrefix = type === "project" ? "proj_" : "news_";
            const cleanName = cleanPrefix + Date.now() + "_" + Math.floor(Math.random() * 1000) + "." + ext;
            const targetDir = path.join(ROOT, "images", "articles");
            if (!fs.existsSync(targetDir)) {
              fs.mkdirSync(targetDir, { recursive: true });
            }
            fs.writeFileSync(path.join(targetDir, cleanName), buffer);
            uploadedImagePath = "../images/articles/" + cleanName;
          }
        }

        const image = uploadedImagePath || (payload.image || "").trim() || (is_edit ? "" : "https://images.unsplash.com/photo-1541888946425-d81bb19240f5?w=1200&q=80");

          // Process Project Gallery photos
          let gallery = [];
          if (payload.gallery_data) {
            try {
              let parsedGallery = typeof payload.gallery_data === 'string' ? JSON.parse(payload.gallery_data) : payload.gallery_data;
              if (Array.isArray(parsedGallery)) {
                parsedGallery.forEach((item, idx) => {
                  if (typeof item === 'object' && item && item.data && item.data.startsWith('data:image/')) {
                    const match = item.data.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
                    if (match) {
                      let ext = match[1].toLowerCase();
                      if (ext === 'jpeg') ext = 'jpg';
                      const buffer = Buffer.from(match[2], 'base64');
                      const cleanName = 'gallery_' + Date.now() + '_' + idx + '_' + Math.floor(Math.random() * 1000) + '.' + ext;
                      const targetDir = path.join(ROOT, 'images', 'articles');
                      if (!fs.existsSync(targetDir)) {
                        fs.mkdirSync(targetDir, { recursive: true });
                      }
                      fs.writeFileSync(path.join(targetDir, cleanName), buffer);
                      gallery.push('../images/articles/' + cleanName);
                    }
                  } else if (typeof item === 'string' && item.trim()) {
                    gallery.push(item.trim());
                  }
                });
              }
            } catch(e) {}
          }

        if (!title_ar) {
          throw new Error('يرجى إدخال عنوان المقال أو المشروع بالعربية');
        }
        if (!title_en) title_en = title_ar;
        if (!excerpt_ar) excerpt_ar = title_ar;
        if (!excerpt_en) excerpt_en = excerpt_ar;
        if (!content_ar) content_ar = excerpt_ar;
        if (!content_en) content_en = content_ar;
        if (!scope_en) scope_en = scope_ar;

        const data = loadData();
        const targetCollection = type === 'project' ? 'projects' : 'articles';
        let existingItem = null;
        let existingIndex = -1;

        const editIdBase = edit_id ? path.basename(edit_id, '.html') : '';
        const existingFileBase = existing_file ? path.basename(existing_file, '.html') : '';

        if (is_edit) {
          existingIndex = data[targetCollection].findIndex(item => {
            const itemId = item.id || '';
            const itemFile = item.file || '';
            const itemFileBase = path.basename(itemFile, '.html');
            return (
              (edit_id && itemId === edit_id) ||
              (existing_file && itemFile === existing_file) ||
              (editIdBase && (itemId === editIdBase || itemFileBase === editIdBase)) ||
              (existingFileBase && (itemId === existingFileBase || itemFileBase === existingFileBase))
            );
          });
          if (existingIndex !== -1) {
            existingItem = data[targetCollection][existingIndex];
          }
        }

        // Determine final image
        const finalImageHome = (image || (existingItem && existingItem.image) || '').replace(/^\.\.\//, '');
        const finalImage = (uploadedImagePath || image || (existingItem && existingItem.image) || 'https://images.unsplash.com/photo-1541888946425-d81bb19240f5?w=1200&q=80').trim();

        // Determine file name
        let fileName = '';
        if (is_edit) {
          if (existingItem && existingItem.file) {
            fileName = existingItem.file;
          } else if (existing_file) {
            fileName = existing_file;
          } else if (edit_id) {
            fileName = edit_id.endsWith('.html') ? edit_id : `${edit_id}.html`;
          }
        }
        if (!fileName) {
          let cleanSlug = title_en.toLowerCase().replace(/[^a-z0-9\-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || (type === 'project' ? 'custom-project' : 'custom-news');
          if (cleanSlug.length < 3) cleanSlug = type === 'project' ? 'custom-project' : 'custom-news';
          fileName = (type === 'project' ? 'article-project-' : 'article-news-') + cleanSlug + '-' + Date.now() + '.html';
        }

        const arFilePath = path.join(ROOT, 'pages', fileName);
        const enFilePath = path.join(ROOT, 'en', fileName);

        // Build formatted paragraphs for both languages independently
        content_ar = extractAndSaveInlineImages(content_ar, 'inline_ar');
        content_en = extractAndSaveInlineImages(content_en, 'inline_en');

        const paragraphsHtmlAr = (sanitizeArticleHtml(content_ar) || `                <p>${escapeHtml(excerpt_ar)}</p>`).replace(/(?:\s*<\/div>\s*)+$/i, '').trim();
        const paragraphsHtmlEn = (sanitizeArticleHtml(content_en) || `                <p>${escapeHtml(excerpt_en || title_en || 'Official company publication and details.')}</p>`).replace(/(?:\s*<\/div>\s*)+$/i, '').trim();

        // Generate Standalone Arabic and English Pages
        const arPageHtml = generateArabicArticlePage({
          fileName,
          title_ar,
          title_en,
          category_ar,
          date_ar,
          date_en,
          author_ar,
          author_en,
          scope_ar,
          image: finalImage,
          excerpt_ar,
          paragraphsHtmlAr,
          type,
          gallery
        });

        const enPageHtml = generateEnglishArticlePage({
          fileName,
          title_ar,
          title_en,
          category_en,
          date_ar,
          date_en,
          author_ar,
          author_en,
          scope_en,
          image: finalImage,
          excerpt_en,
          paragraphsHtmlEn,
          type,
          gallery
        });

        fs.writeFileSync(arFilePath, applySiteTemplate(arPageHtml, path.join(ROOT, 'pages', 'article-news-gov.html'), 'en', fileName, type), 'utf8');
        fs.writeFileSync(enFilePath, applySiteTemplate(enPageHtml, path.join(ROOT, 'en', 'article-news-gov.html'), 'pages', fileName, type), 'utf8');

        // Multi-Page Synchronous Card Injection (Subpages ONLY, Homepage isolated)
        const subpageAr = path.join(ROOT, 'pages', type === 'project' ? 'projects.html' : 'media.html');
        const subpageEn = path.join(ROOT, 'en', type === 'project' ? 'projects.html' : 'media.html');
        const homeAr = path.join(ROOT, 'index.html');
        const homeEn = path.join(ROOT, 'en', 'index.html');

        if (is_edit) {
          removeCardFromListing(subpageAr, fileName, type);
          removeCardFromListing(subpageEn, fileName, type);
        }

        if (type === 'article') {
          // Cards
          const cardArSub = `
                <article class="media-card" data-aos="fade-up">
                    <div class="media-card__img" style="background-image: url('${escapeHtml(finalImage)}');"></div>
                    <div class="media-card__body">
                        <h3 class="media-card__title" data-en="${escapeHtml(title_en)}" data-ar="${escapeHtml(title_ar)}">${escapeHtml(title_ar)}</h3>
                        <div class="media-card__footer">
                            <span class="media-card__date" data-en="${escapeHtml(date_en)}" data-ar="${escapeHtml(date_ar)}">${escapeHtml(date_ar)}</span>
                            <a href="${fileName}" class="media-card__link" data-en="Read More →" data-ar="اقرأ المزيد ←">اقرأ المزيد ←</a>
                        </div>
                    </div>
                </article>`;

          const cardEnSub = `
                <article class="media-card" data-aos="fade-up">
                    <div class="media-card__img" style="background-image: url('${escapeHtml(finalImage)}');"></div>
                    <div class="media-card__body">
                        <h3 class="media-card__title" data-en="${escapeHtml(title_en)}" data-ar="${escapeHtml(title_ar)}">${escapeHtml(title_en)}</h3>
                        <div class="media-card__footer">
                            <span class="media-card__date" data-en="${escapeHtml(date_en)}" data-ar="${escapeHtml(date_ar)}">${escapeHtml(date_en)}</span>
                            <a href="${fileName}" class="media-card__link" data-en="Read More →" data-ar="اقرأ المزيد ←">Read More →</a>
                        </div>
                    </div>
                </article>`;

          const cardArHome = `
                <article class="media-card" data-aos="fade-up">
                    <div class="media-card__img" style="background-image: url('${escapeHtml(finalImageHome)}');"></div>
                    <div class="media-card__body">
                        <h3 class="media-card__title" data-en="${escapeHtml(title_en)}" data-ar="${escapeHtml(title_ar)}">${escapeHtml(title_ar)}</h3>
                        <div class="media-card__footer">
                            <span class="media-card__date" data-en="${escapeHtml(date_en)}" data-ar="${escapeHtml(date_ar)}">${escapeHtml(date_ar)}</span>
                            <a href="pages/${fileName}" class="media-card__link" data-en="Read More →" data-ar="اقرأ المزيد ←">اقرأ المزيد ←</a>
                        </div>
                    </div>
                </article>`;

          const cardEnHome = `
                <article class="media-card" data-aos="fade-up">
                    <div class="media-card__img" style="background-image: url('${escapeHtml(finalImage)}');"></div>
                    <div class="media-card__body">
                        <h3 class="media-card__title" data-en="${escapeHtml(title_en)}" data-ar="${escapeHtml(title_ar)}">${escapeHtml(title_en)}</h3>
                        <div class="media-card__footer">
                            <span class="media-card__date" data-en="${escapeHtml(date_en)}" data-ar="${escapeHtml(date_ar)}">${escapeHtml(date_en)}</span>
                            <a href="${fileName}" class="media-card__link" data-en="Read More →" data-ar="اقرأ المزيد ←">Read More →</a>
                        </div>
                    </div>
                </article>`;

          // Handled deterministically below via syncHomepageCards and syncSubpageCards
        } else {
          // Project Cards
          // Handled deterministically below via syncHomepageCards and syncSubpageCards
        }

        // Update sitemap.xml
        updateSitemap(fileName, is_edit ? 'edit' : 'add');

        // Save entry in JSON
        const entry = {
          id: is_edit ? edit_id : path.basename(fileName, '.html'),
          type,
          title_ar,
          title_en,
          category_ar,
          category_en,
          date_ar,
          date_en,
          author_ar,
          author_en,
          scope_ar,
          scope_en,
          image: finalImage,
          gallery: gallery,
          excerpt_ar,
          excerpt_en,
          content_ar,
          content_en,
          file: fileName
        };

        if (is_edit && existingIndex !== -1) {
          data[targetCollection][existingIndex] = entry;
        } else {
          data[targetCollection].unshift(entry);
        }
        saveData(data);

        // Deterministically Synchronize Homepage (exact 3 cards) and Subpages (all cards)
        syncHomepageCards(type, data[targetCollection]);
        syncSubpageCards(type, data[targetCollection], true);

        if (contentType.includes('application/json')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, file: fileName, type, is_edit }));
        } else {
          const msg = is_edit ? 'updated' : 'published';
          res.writeHead(302, { 'Location': `/admin/?success=${msg}&file=${encodeURIComponent(fileName)}&type=${type}` });
          res.end();
        }
      } catch (err) {
        if ((req.headers['content-type'] || '').includes('application/json')) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: err.message }));
        } else {
          res.writeHead(302, { 'Location': '/admin/?error=' + encodeURIComponent(err.message) });
          res.end();
        }
      }
    });
    return;
  }

  // ================= SERVE ADMIN UI & STATIC FILES =================
  let reqPath = pathname === '/' ? '/index.html' : pathname;
  if (reqPath === '/admin' || reqPath === '/admin/' || reqPath === '/admin/index.php') {
    // Serve admin UI
    if (!isLogged) {
      // Login HTML
      const loginHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>لوحة إدارة المحتوى | شركة الهمام المتقدمة</title>
    <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/admin/style.css">
</head>
<body>
    <div class="auth-wrapper">
        <div class="auth-card">
            <div style="margin-bottom: 20px;"><span class="brand-badge">AL HUMAM ADVANCED</span></div>
            <h2>لوحة إدارة المحتوى ثنائي اللغة</h2>
            <p>سجّل الدخول لإضافة، تعديل، وحذف المقالات والمشاريع لكافة الصفحات</p>
            ${parsedUrl.query.error ? '<div class="alert alert-error">كلمة المرور غير صحيحة، حاول مجدداً.</div>' : ''}
            <form method="POST" action="/admin/">
                <div class="form-group" style="text-align: right; margin-bottom: 20px;">
                    <label for="pwd">كلمة مرور الإدارة:</label>
                    <input type="password" id="pwd" name="login_password" placeholder="أدخل كلمة المرور" required autofocus>
                    <small style="color: #6c757d; font-size: 0.78rem; margin-top: 4px;">كلمة المرور الافتراضية: <code>alhumam2026</code></small>
                </div>
                <button type="submit" class="btn-primary" style="width: 100%; justify-content: center;">تسجيل الدخول</button>
            </form>
        </div>
    </div>
</body>
</html>`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(loginHtml);
      return;
    }

    // Dashboard HTML
    const contentData = loadData();
    const edit_id = parsedUrl.query.edit_id || '';
    const edit_type = parsedUrl.query.type || 'article';
    const is_editing = Boolean(edit_id);
    const activeTab = parsedUrl.query.tab === 'projects' || (is_editing && edit_type === 'project') ? 'projects' : 'media';
    let edit_item = {};

    if (is_editing) {
      const col = edit_type === 'project' ? contentData.projects : contentData.articles;
      const editBase = path.basename(edit_id, '.html').toLowerCase();
      edit_item = col.find(i => {
        const iId = (i.id || '').toLowerCase();
        const iFile = path.basename(i.file || '', '.html').toLowerCase();
        return iId === edit_id.toLowerCase() || iId === editBase || iFile === editBase;
      }) || {};

      const fName = edit_item.file || (edit_item.id + '.html');
      if (!edit_item.content_ar) {
        const arPath = path.join(ROOT, 'pages', fName);
        if (fs.existsSync(arPath)) {
          const arHtml = fs.readFileSync(arPath, 'utf8');
          const m = arHtml.match(/<div\b[^>]*class=["']article-content-wrapper["'][^>]*>([\s\S]*?)<\/div>\s*(?:<div class="gallery-section"|<div class="article-back"|<\/div>)/i) || arHtml.match(/<div\b[^>]*id=["']articleBody["'][^>]*>([\s\S]*?)<\/div>\s*(?:<div class="article-back"|<\/div>)/i);
          if (m) edit_item.content_ar = m[1].trim();
        }
      }
      if (!edit_item.content_en) {
        const enPath = path.join(ROOT, 'en', fName);
        if (fs.existsSync(enPath)) {
          const enHtml = fs.readFileSync(enPath, 'utf8');
          const m = enHtml.match(/<div\b[^>]*class=["']article-content-wrapper["'][^>]*>([\s\S]*?)<\/div>\s*(?:<div class="gallery-section"|<div class="article-back"|<\/div>)/i) || enHtml.match(/<div\b[^>]*id=["']articleBody["'][^>]*>([\s\S]*?)<\/div>\s*(?:<div class="article-back"|<\/div>)/i);
          if (m) edit_item.content_en = m[1].trim();
        }
      }
      if (!edit_item.gallery || edit_item.gallery.length === 0) {
        const arPath = path.join(ROOT, 'pages', fName);
        if (fs.existsSync(arPath)) {
          const arHtml = fs.readFileSync(arPath, 'utf8');
          const sec = arHtml.match(/<div[^>]*class=["'][^"']*gallery-(?:slider|grid|section)[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*<\/div>/i);
          if (sec) {
            const gm = [...sec[1].matchAll(/<img\b[^>]*src=["']([^"']+)["']/gi)];
            if (gm.length > 0) edit_item.gallery = Array.from(new Set(gm.map(x => x[1])));
          } else {
            const gm = [...arHtml.matchAll(/<div\b[^>]*class=["'][^"']*gallery-(?:item|slide)[^"']*["'][^>]*>\s*<img\b[^>]*src=["']([^"']+)["']/gi)];
            if (gm.length > 0) edit_item.gallery = Array.from(new Set(gm.map(x => x[1])));
          }
        }
      }
    }

    const articlesCount = contentData.articles.length;
    const projectsCount = contentData.projects.length;

    const articlesRows = contentData.articles.map(a => `
        <tr>
            <td><img src="${escapeHtml(a.image)}" class="table-thumb" alt="thumb"></td>
            <td><strong>${escapeHtml(a.title_ar)}</strong></td>
            <td><span style="color: #9e9ea7;">${escapeHtml(a.title_en || '')}</span></td>
            <td>${escapeHtml(a.date_ar || '')}</td>
            <td>
                <div class="actions-cell">
                    <a href="/pages/${escapeHtml(a.file)}" target="_blank" class="btn-action btn-view-ar" title="معاينة الصفحة العربية">عربي 🇸🇦</a>
                    <a href="/en/${escapeHtml(a.file)}" target="_blank" class="btn-action btn-view-en" title="معاينة الصفحة الإنجليزية">EN 🇬🇧</a>
                    <a href="/admin/?edit_id=${encodeURIComponent(a.id)}&type=article" class="btn-action btn-edit" title="تعديل المقال">تعديل ✏️</a>
                    <a href="/admin/publish.php?action=delete&id=${encodeURIComponent(a.id)}&file=${encodeURIComponent(a.file || '')}&type=article" class="btn-action btn-del" onclick="return confirm('هل أنت متأكد من حذف هذا المقال نهائياً من كافة الصفحات وخريطة الموقع؟')" title="حذف المقال">حذف 🗑️</a>
                </div>
            </td>
        </tr>
    `).join('');

    const projectsRows = contentData.projects.map(p => `
        <tr>
            <td><img src="${escapeHtml(p.image)}" class="table-thumb" alt="thumb"></td>
            <td><strong>${escapeHtml(p.title_ar)}</strong></td>
            <td><span style="color: #9e9ea7;">${escapeHtml(p.title_en || '')}</span></td>
            <td><span class="badge-tag">${escapeHtml(p.category_ar || (p.category || ''))}</span></td>
            <td>
                <div class="actions-cell">
                    <a href="/pages/${escapeHtml(p.file)}" target="_blank" class="btn-action btn-view-ar" title="معاينة الصفحة العربية">عربي 🇸🇦</a>
                    <a href="/en/${escapeHtml(p.file)}" target="_blank" class="btn-action btn-view-en" title="معاينة الصفحة الإنجليزية">EN 🇬🇧</a>
                    <a href="/admin/?edit_id=${encodeURIComponent(p.id)}&type=project" class="btn-action btn-edit" title="تعديل المشروع">تعديل ✏️</a>
                    <a href="/admin/publish.php?action=delete&id=${encodeURIComponent(p.id)}&file=${encodeURIComponent(p.file || '')}&type=project" class="btn-action btn-del" onclick="return confirm('هل أنت متأكد من حذف هذا المشروع نهائياً من كافة الصفحات وخريطة الموقع؟')" title="حذف المشروع">حذف 🗑️</a>
                </div>
            </td>
        </tr>
    `).join('');

    // Alerts
    let alertHtml = '';
    if (parsedUrl.query.success === 'published') {
      alertHtml = `<div class="alert alert-success">✅ <strong>تم بنجاح!</strong> تم نشر ${parsedUrl.query.type === 'project' ? 'المشروع' : 'المقال'} باللغتين وتحديث كافة الصفحات (الرئيسية والفرعية) وsitemap.xml فورياً. ${parsedUrl.query.file ? `<div style="margin-top: 8px;"><a href="/pages/${escapeHtml(parsedUrl.query.file)}" target="_blank" style="color:#fff; text-decoration:underline; margin-left:14px; font-weight:bold;">معاينة النسخة العربية 🇸🇦 ↗</a><a href="/en/${escapeHtml(parsedUrl.query.file)}" target="_blank" style="color:#2dd4bf; text-decoration:underline; font-weight:bold;">معاينة النسخة الإنجليزية 🇬🇧 ↗</a></div>` : ''}</div>`;
    } else if (parsedUrl.query.success === 'updated') {
      alertHtml = `<div class="alert alert-success">✅ <strong>تم حفظ التعديلات!</strong> تم تحديث المحتوى باللغتين وتحديث كافة الصفحات وsitemap.xml. ${parsedUrl.query.file ? `<div style="margin-top: 8px;"><a href="/pages/${escapeHtml(parsedUrl.query.file)}" target="_blank" style="color:#fff; text-decoration:underline; margin-left:14px; font-weight:bold;">معاينة النسخة العربية 🇸🇦 ↗</a><a href="/en/${escapeHtml(parsedUrl.query.file)}" target="_blank" style="color:#2dd4bf; text-decoration:underline; font-weight:bold;">معاينة النسخة الإنجليزية 🇬🇧 ↗</a></div>` : ''}</div>`;
    } else if (parsedUrl.query.success === 'deleted') {
      alertHtml = `<div class="alert alert-success">🗑️ <strong>تم الحذف بنجاح!</strong> تم حذف الملفات وإزالة البطاقات من كافة الصفحات (الرئيسية والفرعية) وتحديث خريطة الموقع sitemap.xml.</div>`;
    } else if (parsedUrl.query.error) {
      alertHtml = `<div class="alert alert-error">❌ خطأ: ${escapeHtml(parsedUrl.query.error)}</div>`;
    }

    const currArtCatAr = edit_item.category_ar || (edit_item.category || 'مشاريع حكومية');
    const currArtCatEn = edit_item.category_en || 'Government Projects';
    const currProjCatAr = edit_item.category_ar || (edit_item.category || 'حكومي');
    const currProjCatEn = edit_item.category_en || 'Government';

    const dashboardHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>لوحة نشر وإدارة المقالات والمشاريع ثنائي اللغة | شركة الهمام المتقدمة</title>
    <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/admin/style.css">
    <style>
        .lang-panel {
            background: rgba(255, 255, 255, 0.02);
            border: 1px solid rgba(200, 164, 90, 0.22);
            border-radius: 10px;
            padding: 20px;
            margin-bottom: 24px;
        }
        .lang-panel__title {
            display: flex;
            align-items: center;
            gap: 10px;
            font-size: 1.1rem;
            color: var(--gold);
            margin-bottom: 16px;
            padding-bottom: 10px;
            border-bottom: 1px dashed rgba(200, 164, 90, 0.25);
        }
        .actions-cell {
            display: flex;
            gap: 6px;
            align-items: center;
            flex-wrap: wrap;
        }
        .btn-action {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 5px 9px;
            border-radius: 5px;
            font-size: 0.8rem;
            text-decoration: none;
            font-weight: 600;
            transition: all 0.2s ease;
        }
        .btn-view-ar {
            background: rgba(200, 164, 90, 0.15);
            color: var(--gold);
            border: 1px solid rgba(200, 164, 90, 0.35);
        }
        .btn-view-ar:hover { background: var(--gold); color: #000; }
        .btn-view-en {
            background: rgba(13, 148, 136, 0.15);
            color: #2dd4bf;
            border: 1px solid rgba(13, 148, 136, 0.35);
        }
        .btn-view-en:hover { background: #0d9488; color: #fff; }
        .btn-edit {
            background: rgba(33, 150, 243, 0.15);
            color: #64b5f6;
            border: 1px solid rgba(33, 150, 243, 0.35);
        }
        .btn-edit:hover { background: #2196f3; color: #fff; }
        .btn-del {
            background: rgba(244, 67, 54, 0.15);
            color: #e57373;
            border: 1px solid rgba(244, 67, 54, 0.35);
        }
        .btn-del:hover { background: #f44336; color: #fff; }
    </style>
</head>
<body>
    <input type="file" id="globalInlineImageInput" accept="image/*" style="display:none;" onchange="handleGlobalInlineImage(this)">
    <header class="admin-header">
        <div class="admin-brand">
            <span class="brand-badge">AL HUMAM</span>
            <span class="brand-title">لوحة نشر وإدارة المقالات والمشاريع (تحديث متزامن ثنائي اللغة)</span>
        </div>
        <div class="admin-nav">
            <a href="/index.html" target="_blank" class="btn-view-site">زيارة الموقع ↗</a>
            <a href="/admin/logout" class="btn-logout">تسجيل الخروج</a>
        </div>
    </header>

    <div class="container">
        <div id="alertBox">${alertHtml}</div>
        <div class="tabs">
            <button class="tab-btn ${activeTab === 'media' ? 'active' : ''}" onclick="switchTab('media')">📰 المركز الإعلامي (المقالات والأخبار)</button>
            <button class="tab-btn ${activeTab === 'projects' ? 'active' : ''}" onclick="switchTab('projects')">🏗️ مشاريعنا (سجل المشاريع المميزة)</button>
        </div>

        <!-- ================= TAB 1: MEDIA ================= -->
        <div id="tab-media" class="tab-content" style="${activeTab !== 'media' ? 'display: none;' : ''}">
            <div class="admin-card">
                ${(is_editing && edit_type === 'article') ? `
                    <div class="edit-banner">
                        <span>✏️ <strong>أنت الآن في وضع التعديل:</strong> جارٍ تعديل المقال "${escapeHtml(edit_item.title_ar || '')}"</span>
                        <a href="/admin/" class="btn-cancel-edit" style="padding: 4px 12px; font-size: 0.85rem;">إلغاء التعديل ✕</a>
                    </div>
                ` : ''}

                <h3 class="admin-card__title">
                    ${(is_editing && edit_type === 'article') ? '✏️ تعديل المقال الإخباري (ثنائي اللغة)' : '✍️ إضافة مقال إخباري جديد (تحديث متزامن لكافة الصفحات)'}
                </h3>
                <form id="mediaForm" onsubmit="handlePublish(event, 'article')">
                    ${(is_editing && edit_type === 'article') ? `<input type="hidden" name="edit_id" value="${escapeHtml(edit_item.id)}"><input type="hidden" name="existing_file" value="${escapeHtml(edit_item.file || '')}">` : ''}
                    
                    <!-- Shared Image -->
                    <!-- Featured Image Selection & Upload Box -->
                    <div class="form-group full-width" style="margin-bottom: 24px;">
                        <label style="font-size: 1rem; font-weight: 700; color: var(--gold); display: flex; align-items: center; gap: 8px;">
                            <span>🖼️ الصورة البارزة للمقال (تظهر في البطاقات وفي رأس المقال)</span>
                        </label>
                        
                        <div class="file-upload-box" onclick="document.getElementById('articleFileInput').click()" style="border: 2px dashed rgba(200, 164, 90, 0.5); border-radius: 12px; padding: 22px; text-align: center; background: rgba(200, 164, 90, 0.04); cursor: pointer; transition: all 0.25s ease;">
                            <div style="font-size: 2.2rem; margin-bottom: 6px;">📁</div>
                            <div style="font-weight: 700; font-size: 1.02rem; color: #e6c875; margin-bottom: 4px;">اضغط هنا لاختيار صورة من جهازك (JPG, PNG, WEBP, AVIF)</div>
                            <div style="font-size: 0.85rem; color: #a0aec0;">يدعم JPG, PNG, WEBP, AVIF (يتم ضغطها وتجهيزها تلقائياً للموقع)</div>
                            <input type="file" id="articleFileInput" accept="image/*" style="display:none;" onchange="handleImageFileSelect(this, 'article')">
                        </div>

                        <!-- Hidden Base64 Inputs -->
                        <input type="hidden" name="image_file_data" id="articleImageData" value="">
                        <input type="hidden" name="image_file_name" id="articleImageName" value="">

                        <!-- Live Preview Box -->
                        <div id="articlePreviewContainer" style="${edit_item.image ? 'display: block;' : 'display: none;'} margin-top: 14px;">
                            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
                                <span style="font-size: 0.88rem; color: #4ade80; font-weight: 700;">✅ الصورة المختارة حالياً:</span>
                                <button type="button" onclick="clearSelectedImage('article')" style="background: rgba(239, 68, 68, 0.2); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 6px; padding: 4px 12px; font-size: 0.82rem; cursor: pointer;">إزالة / إلغاء ✕</button>
                            </div>
                            <img id="articleImgPreview" src="${escapeHtml(edit_item.image || '')}" alt="معاينة الصورة" style="max-width: 100%; max-height: 220px; border-radius: 10px; border: 1.5px solid var(--gold); object-fit: cover; display: block; box-shadow: 0 4px 20px rgba(0,0,0,0.3);">
                        </div>

                        <!-- Direct URL or Existing Path -->
                        <div style="margin-top: 14px;">
                            <label style="font-size: 0.85rem; color: #cbd5e1; margin-bottom: 6px; display: block;">أو ضع رابط صورة مباشر من الإنترنت أو مسار من الموقع (اختياري):</label>
                            <input type="text" name="image" id="articleImageUrl" value="${escapeHtml(edit_item.image || '')}" placeholder="مثال: ../images/articles/news-gov.jpg أو رابط خارجي من الإنترنت" oninput="handleUrlInput(this, 'article')">
                        </div>

                        <!-- Quick Presets -->
                        <div style="margin-top: 10px;">
                            <span style="font-size: 0.82rem; color: #94a3b8; display: block; margin-bottom: 6px;">⚡ أو اختر صورة جاهزة بنقرة واحدة من مكتبة مشاريعنا:</span>
                            <div style="display: flex; flex-wrap: wrap; gap: 8px;">
                                <button type="button" class="btn-preset" onclick="setPresetImage('article', '../images/project_gov.avif')">🏢 مجمع إداري حكومي</button>
                                <button type="button" class="btn-preset" onclick="setPresetImage('article', '../images/project_indust.avif')">🏭 مدينة لوجستية ومستودعات</button>
                                <button type="button" class="btn-preset" onclick="setPresetImage('article', '../images/project_infra.avif')">🛣️ بنية تحتية وطرق</button>
                                <button type="button" class="btn-preset" onclick="setPresetImage('article', '../images/project_resid.avif')">🏘️ مجمع سكني</button>
                                <button type="button" class="btn-preset" onclick="setPresetImage('article', '../images/articles/news-green.jpg')">🌱 استدامة وبناء أخضر</button>
                                <button type="button" class="btn-preset" onclick="setPresetImage('article', '../images/articles/news-safety.jpg')">🦺 سلامة مهنية</button>
                            </div>
                        </div>
                    </div>

                    <!-- Panel 1: Arabic Content -->
                    <div class="lang-panel">
                        <div class="lang-panel__title">
                            <span>🇸🇦</span>
                            <strong>المحتوى باللغة العربية (المتصفح العربي وصفحة pages/ والرئيسية)</strong>
                        </div>
                        <div class="form-grid">
                            <div class="form-group full-width">
                                <label>عنوان المقال بالعربية *</label>
                                <input type="text" name="title_ar" value="${escapeHtml(edit_item.title_ar || '')}" placeholder="مثال: توقيع عقد تنفيذ مشروع المجمع الإداري الجديد" required>
                            </div>
                            <div class="form-group">
                                <label>تصنيف المقال بالعربية</label>
                                <select name="category_ar">
                                    <option value="مشاريع حكومية" ${currArtCatAr === 'مشاريع حكومية' ? 'selected' : ''}>مشاريع حكومية</option>
                                    <option value="أخبار هندسية" ${currArtCatAr === 'أخبار هندسية' ? 'selected' : ''}>أخبار هندسية</option>
                                    <option value="استدامة وإنشاء أخضر" ${currArtCatAr === 'استدامة وإنشاء أخضر' ? 'selected' : ''}>استدامة وإنشاء أخضر</option>
                                    <option value="سلامة مهنية" ${currArtCatAr === 'سلامة مهنية' ? 'selected' : ''}>سلامة مهنية</option>
                                    <option value="بنية تحتية" ${currArtCatAr === 'بنية تحتية' ? 'selected' : ''}>بنية تحتية</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label>تاريخ النشر بالعربية</label>
                                <input type="text" name="date_ar" value="${escapeHtml(edit_item.date_ar || 'أكتوبر 2026')}">
                            </div>
                            <div class="form-group full-width">
                                <label>المصدر / الكاتب بالعربية</label>
                                <input type="text" name="author_ar" value="${escapeHtml(edit_item.author_ar || 'المكتب الإعلامي لشركة الهمام المتقدمة')}">
                            </div>
                            <div class="form-group full-width">
                                <label>نبذة مختصرة بالعربية (تظهر في كرت المركز الإعلامي ومحركات البحث) *</label>
                                <textarea name="excerpt_ar" placeholder="اكتب ملخصاً في سطرين عن موضوع المقال..." style="min-height: 80px;" required>${escapeHtml(edit_item.excerpt_ar || (edit_item.excerpt || ''))}</textarea>
                            </div>
                            <div class="form-group full-width">
                                <label>نص وتفاصيل المقال الكاملة بالعربية (يدعم التنسيق والعناوين والألوان) *</label>
                                <div class="formatting-toolbar">
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_media', '<h2>', '</h2>', 'عنوان رئيسي كبير')" title="عنوان رئيسي (H2)">H2 رئيسي</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_media', '<h3>', '</h3>', 'عنوان فرعي بحد ذهبي')" title="عنوان فرعي بحد ذهبي (H3)">H3 فرعي</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_media', '<strong>', '</strong>', 'نص عريض')" title="تسميك الخط (Bold)"><strong>B عريض</strong></button>
                                        <button type="button" class="toolbar-btn toolbar-btn--gold" onclick="insertGold('srv_content_ar_media', 'نص باللون الذهبي')" title="تلوين النص باللون الذهبي">⭐ ذهبي</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--link" onclick="insertLink('srv_content_ar_media')" title="إدراج رابط تشعبي">🔗 رابط</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--img" onclick="insertImageToContent('srv_content_ar_media')" title="إدراج صورة توضيحية داخل نص المقال">🖼️ صورة بالمقال</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_media', '<ul>\r\n  <li>', '</li>\r\n  <li>عنصر ثانٍ</li>\r\n</ul>', 'عنصر أول')" title="قائمة نقطية">📋 قائمة</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_media', '<blockquote>', '</blockquote>', 'اقتباس أو فقرة مميزة')" title="اقتباس أو تمييز فقرة">❝ اقتباس</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_media', '<p>', '</p>', 'فقرة جديدة')" title="فقرة جديدة">¶ فقرة</button>
                                    </div>
                                    <span class="toolbar-hint">💡 حدد النص ثم اضغط الزر لتنسيقه، أو اضغط لإدراج القالب</span>
                                </div>
                                <textarea id="srv_content_ar_media" class="has-toolbar" name="content_ar" placeholder="اكتب محتوى المقال الكامل هنا. يمكنك استخدام أدوات التنسيق أعلاه لتسميك العناوين وتغيير لونها..." style="min-height: 180px;" required>${escapeHtml(edit_item.content_ar || (edit_item.content || ''))}</textarea>
                            </div>
                        </div>
                    </div>

                    <!-- Panel 2: English Content -->
                    <div class="lang-panel lang-panel--en" dir="ltr">
                        <div class="lang-panel__title">
                            <span>🇬🇧</span>
                            <strong>المحتوى باللغة الإنجليزية (English Content for en/ Pages & Homepage)</strong>
                        </div>
                        <div class="form-grid">
                            <div class="form-group full-width">
                                <label>العنوان بالإنجليزية (English Title) *</label>
                                <input type="text" name="title_en" value="${escapeHtml(edit_item.title_en || '')}" placeholder="e.g. New Government Complex Contract Signing" required>
                            </div>
                            <div class="form-group">
                                <label>التصنيف بالإنجليزية (English Category)</label>
                                <select name="category_en">
                                    <option value="Government Projects" ${currArtCatEn === 'Government Projects' ? 'selected' : ''}>Government Projects</option>
                                    <option value="Engineering News" ${currArtCatEn === 'Engineering News' ? 'selected' : ''}>Engineering News</option>
                                    <option value="Sustainability & Green" ${currArtCatEn === 'Sustainability & Green' ? 'selected' : ''}>Sustainability & Green</option>
                                    <option value="Safety & HSE" ${currArtCatEn === 'Safety & HSE' ? 'selected' : ''}>Safety & HSE</option>
                                    <option value="Infrastructure" ${currArtCatEn === 'Infrastructure' ? 'selected' : ''}>Infrastructure</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label>تاريخ النشر بالإنجليزية (English Date)</label>
                                <input type="text" name="date_en" value="${escapeHtml(edit_item.date_en || 'October 2026')}">
                            </div>
                            <div class="form-group full-width">
                                <label>المصدر / الكاتب بالإنجليزية (English Author)</label>
                                <input type="text" name="author_en" value="${escapeHtml(edit_item.author_en || 'Al Humam Press Office')}">
                            </div>
                            <div class="form-group full-width">
                                <label>نبذة مختصرة بالإنجليزية (English Excerpt)</label>
                                <textarea name="excerpt_en" placeholder="Short 2-line summary for cards and search engines..." style="min-height: 80px;">${escapeHtml(edit_item.excerpt_en || '')}</textarea>
                            </div>
                            <div class="form-group full-width">
                                <label>نص وتفاصيل المقال الكاملة بالإنجليزية (Full English Article with formatting)</label>
                                <div class="formatting-toolbar">
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_media', '<h2>', '</h2>', 'Main Section Heading')" title="Main Heading (H2)">H2</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_media', '<h3>', '</h3>', 'Subheading with Gold Border')" title="Subheading (H3)">H3</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_media', '<strong>', '</strong>', 'Bold text')" title="Bold text"><strong>B Bold</strong></button>
                                        <button type="button" class="toolbar-btn toolbar-btn--gold" onclick="insertGold('srv_content_en_media', 'Golden accent text')" title="Highlight with gold color">⭐ Gold</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--link" onclick="insertLink('srv_content_en_media')" title="Insert Hyperlink">🔗 Link</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--img" onclick="insertImageToContent('srv_content_en_media')" title="Insert Image from Device inside Article">🖼️ Image</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_media', '<ul>\r\n  <li>', '</li>\r\n  <li>Second item</li>\r\n</ul>', 'First item')" title="Bullet list">📋 List</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_media', '<blockquote>', '</blockquote>', 'Featured quote or note')" title="Blockquote">❝ Quote</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_media', '<p>', '</p>', 'Paragraph text')" title="Paragraph">¶ Paragraph</button>
                                    </div>
                                    <span class="toolbar-hint">💡 Select text then click to format, or click to insert template</span>
                                </div>
                                <textarea id="srv_content_en_media" class="has-toolbar" name="content_en" placeholder="Full English article text. You can use the formatting toolbar above..." style="min-height: 180px;">${escapeHtml(edit_item.content_en || '')}</textarea>
                            </div>
                        </div>
                    </div>

                    <div style="display:flex; align-items:center;">
                        <button type="submit" class="btn-primary" id="btnMedia">
                            ${(is_editing && edit_type === 'article') ? '💾 حفظ التعديلات وتحديث كافة الصفحات وSitemap' : '🚀 نشر المقال باللغتين وتحديث كافة الصفحات وSitemap'}
                        </button>
                        ${(is_editing && edit_type === 'article') ? `<a href="/admin/" class="btn-cancel-edit">إلغاء التعديل</a>` : ''}
                    </div>
                </form>
            </div>

            <div class="admin-card">
                <h3 class="admin-card__title">📚 المقالات المنشورة حالياً (${articlesCount})</h3>
                <div style="overflow-x: auto;">
                    <table class="content-table">
                        <thead>
                            <tr><th>الصورة</th><th>العنوان بالعربية</th><th>Title (EN)</th><th>التاريخ</th><th style="text-align: center;">الإجراءات المتاحة</th></tr>
                        </thead>
                        <tbody>${articlesRows}</tbody>
                    </table>
                </div>
            </div>
        </div>

        <!-- ================= TAB 2: PROJECTS ================= -->
        <div id="tab-projects" class="tab-content" style="${activeTab !== 'projects' ? 'display: none;' : ''}">
            <div class="admin-card">
                ${(is_editing && edit_type === 'project') ? `
                    <div class="edit-banner">
                        <span>✏️ <strong>أنت الآن في وضع التعديل:</strong> جارٍ تعديل المشروع "${escapeHtml(edit_item.title_ar || '')}"</span>
                        <a href="/admin/" class="btn-cancel-edit" style="padding: 4px 12px; font-size: 0.85rem;">إلغاء التعديل ✕</a>
                    </div>
                ` : ''}

                <h3 class="admin-card__title">
                    ${(is_editing && edit_type === 'project') ? '✏️ تعديل المشروع الإنشائي (ثنائي اللغة)' : '🏗️ إضافة مشروع جديد (تحديث متزامن لكافة الصفحات)'}
                </h3>
                <form id="projectForm" onsubmit="handlePublish(event, 'project')">
                    ${(is_editing && edit_type === 'project') ? `<input type="hidden" name="edit_id" value="${escapeHtml(edit_item.id)}"><input type="hidden" name="existing_file" value="${escapeHtml(edit_item.file || '')}">` : ''}
                    
                    <!-- Shared Image -->
                    <!-- Project Featured Image Selection & Upload Box -->
                    <div class="form-group full-width" style="margin-bottom: 24px;">
                        <label style="font-size: 1rem; font-weight: 700; color: var(--gold); display: flex; align-items: center; gap: 8px;">
                            <span>🏗️ صورة المشروع الرئيسية (تظهر في معرض المشاريع وصفحة المقال)</span>
                        </label>
                        
                        <div class="file-upload-box" onclick="document.getElementById('projectFileInput').click()" style="border: 2px dashed rgba(200, 164, 90, 0.5); border-radius: 12px; padding: 22px; text-align: center; background: rgba(200, 164, 90, 0.04); cursor: pointer; transition: all 0.25s ease;">
                            <div style="font-size: 2.2rem; margin-bottom: 6px;">📁</div>
                            <div style="font-weight: 700; font-size: 1.02rem; color: #e6c875; margin-bottom: 4px;">اضغط هنا لاختيار صورة المشروع من جهازك (كمبيوتر أو جوال)</div>
                            <div style="font-size: 0.85rem; color: #a0aec0;">يتم ضغط الصورة ورفعها تلقائياً لمجلد صور مشاريع الموقع</div>
                            <input type="file" id="projectFileInput" accept="image/*" style="display:none;" onchange="handleImageFileSelect(this, 'project')">
                        </div>

                        <!-- Hidden Base64 Inputs -->
                        <input type="hidden" name="image_file_data" id="projectImageData" value="">
                        <input type="hidden" name="image_file_name" id="projectImageName" value="">

                        <!-- Live Preview Box -->
                        <div id="projectPreviewContainer" style="${edit_item.image ? 'display: block;' : 'display: none;'} margin-top: 14px;">
                            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
                                <span style="font-size: 0.88rem; color: #4ade80; font-weight: 700;">✅ صورة المشروع المختارة:</span>
                                <button type="button" onclick="clearSelectedImage('project')" style="background: rgba(239, 68, 68, 0.2); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 6px; padding: 4px 12px; font-size: 0.82rem; cursor: pointer;">إزالة / إلغاء ✕</button>
                            </div>
                            <img id="projectImgPreview" src="${escapeHtml(edit_item.image || '')}" alt="معاينة صورة المشروع" style="max-width: 100%; max-height: 220px; border-radius: 10px; border: 1.5px solid var(--gold); object-fit: cover; display: block; box-shadow: 0 4px 20px rgba(0,0,0,0.3);">
                        </div>

                        <!-- Direct URL or Existing Path -->
                        <div style="margin-top: 14px;">
                            <label style="font-size: 0.85rem; color: #cbd5e1; margin-bottom: 6px; display: block;">أو ضع رابط صورة مباشر من الإنترنت أو مسار من الموقع (اختياري):</label>
                            <input type="text" name="image" id="projectImageUrl" value="${escapeHtml(edit_item.image || '')}" placeholder="مثال: ../images/project_gov.avif أو رابط خارجي من الإنترنت" oninput="handleUrlInput(this, 'project')">
                        </div>

                        <!-- Quick Presets -->
                        <div style="margin-top: 10px;">
                            <span style="font-size: 0.82rem; color: #94a3b8; display: block; margin-bottom: 6px;">⚡ أو اختر صورة جاهزة بنقرة واحدة من مكتبة مشاريعنا:</span>
                            <div style="display: flex; flex-wrap: wrap; gap: 8px;">
                                <button type="button" class="btn-preset" onclick="setPresetImage('project', '../images/project_gov.avif')">🏢 مجمع إداري حكومي</button>
                                <button type="button" class="btn-preset" onclick="setPresetImage('project', '../images/project_indust.avif')">🏭 مجمع لوجستي ومستودعات</button>
                                <button type="button" class="btn-preset" onclick="setPresetImage('project', '../images/project_infra.avif')">🛣️ بنية تحتية وطرق</button>
                                <button type="button" class="btn-preset" onclick="setPresetImage('project', '../images/project_resid.avif')">🏘️ مجمع سكني</button>
                            </div>
                        </div>

                        <!-- Project Gallery Section -->
                        <div style="margin-top: 20px; padding: 18px; background: rgba(200, 164, 90, 0.05); border: 1.5px dashed rgba(200, 164, 90, 0.4); border-radius: 12px;">
                            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
                                <label style="font-size: 1.02rem; color: #e6c875; font-weight: 700; margin: 0;">📸 إضافة صور لمعرض المشروع (Project Gallery):</label>
                                <span style="font-size: 0.8rem; color: #94a3b8;">تظهر في أسفل المقال مع عارض الصور المكبر (Lightbox)</span>
                            </div>
                            <p style="font-size: 0.85rem; color: #cbd5e1; margin-bottom: 12px; line-height: 1.6;">
                                يمكنك إضافة عدة صور لمراحل المشروع أو صور داخلية لتظهر داخل شبكة <strong>معرض الصور (Project Gallery)</strong> في صفحة المشروع:
                            </p>

                            <div style="display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 12px;">
                                <button type="button" onclick="document.getElementById('projectGalleryInput').click()" style="background: linear-gradient(135deg, #b8893f, #c8a45a); color: #1a1a1a; font-weight: 700; border: none; padding: 9px 18px; border-radius: 8px; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 4px 12px rgba(200, 164, 90, 0.25);">
                                    ➕ اختيار صور من جهازك (متعدد)
                                </button>
                                <input type="file" id="projectGalleryInput" accept="image/*" multiple style="display: none;" onchange="handleGalleryFiles(this)">

                                <button type="button" onclick="addGalleryUrlPrompt()" style="background: rgba(255, 255, 255, 0.08); color: #e2e8f0; border: 1px solid rgba(255, 255, 255, 0.2); padding: 8px 16px; border-radius: 8px; cursor: pointer; font-size: 0.86rem;">
                                    🔗 إضافة برابط صورة
                                </button>
                            </div>

                            <!-- Quick Gallery Presets -->
                            <div style="margin-bottom: 12px;">
                                <span style="font-size: 0.8rem; color: #94a3b8; display: block; margin-bottom: 6px;">⚡ أو أضف صوراً إضافية للمعرض بنقرة واحدة:</span>
                                <div style="display: flex; flex-wrap: wrap; gap: 6px;">
                                    <button type="button" class="btn-preset" onclick="addPresetToGallery('../images/project_gov.avif')">🏢 مجمع إداري</button>
                                    <button type="button" class="btn-preset" onclick="addPresetToGallery('../images/project_indust.avif')">🏭 مستودعات ومصانع</button>
                                    <button type="button" class="btn-preset" onclick="addPresetToGallery('../images/project_infra.avif')">🛣️ بنية تحتية</button>
                                    <button type="button" class="btn-preset" onclick="addPresetToGallery('../images/project_resid.avif')">🏘️ مجمع سكني</button>
                                    <button type="button" class="btn-preset" onclick="addPresetToGallery('https://images.unsplash.com/photo-1541888946425-d81bb19240f5?w=800&q=80')">🏗️ موقع إنشائي</button>
                                    <button type="button" class="btn-preset" onclick="addPresetToGallery('https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?w=800&q=80')">🏙️ أبراج وزجاج</button>
                                </div>
                            </div>

                            <!-- Hidden Gallery JSON Input -->
                            <input type="hidden" name="gallery_data" id="projectGalleryData" value="${escapeHtml(JSON.stringify(edit_item.gallery || []))}">

                            <!-- Live Thumbnails -->
                            <div id="projectGalleryGrid" style="display: flex; flex-wrap: wrap; gap: 10px; min-height: 40px; align-items: center;"></div>
                        </div>
                    </div>

                    <!-- Panel 1: Arabic Content -->
                    <div class="lang-panel">
                        <div class="lang-panel__title">
                            <span>🇸🇦</span>
                            <strong>بيانات المشروع باللغة العربية (Arabic Project Details)</strong>
                        </div>
                        <div class="form-grid">
                            <div class="form-group full-width">
                                <label>اسم المشروع بالعربية *</label>
                                <input type="text" name="title_ar" value="${escapeHtml(edit_item.title_ar || '')}" placeholder="مثال: مجمع المستودعات اللوجستية الحديث" required>
                            </div>
                            <div class="form-group">
                                <label>تصنيف المشروع بالعربية</label>
                                <select name="category_ar">
                                    <option value="حكومي" ${currProjCatAr === 'حكومي' ? 'selected' : ''}>حكومي</option>
                                    <option value="سكني" ${currProjCatAr === 'سكني' ? 'selected' : ''}>سكني</option>
                                    <option value="تجاري" ${currProjCatAr === 'تجاري' ? 'selected' : ''}>تجاري</option>
                                    <option value="صناعي" ${currProjCatAr === 'صناعي' ? 'selected' : ''}>صناعي</option>
                                    <option value="بنية تحتية" ${currProjCatAr === 'بنية تحتية' ? 'selected' : ''}>بنية تحتية</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label>المساحة أو نطاق العمل بالعربية</label>
                                <input type="text" name="scope_ar" value="${escapeHtml(edit_item.scope_ar || (edit_item.scope || ''))}" placeholder="مثال: مساحة 30,000 متر مربع أو 500 وحدة">
                            </div>
                            <div class="form-group full-width">
                                <label>نبذة مختصرة بالعربية (تظهر في البطاقات ومحركات البحث) *</label>
                                <textarea name="excerpt_ar" placeholder="مجمع لوجستي بمواصفات تقنية متقدمة..." style="min-height: 80px;" required>${escapeHtml(edit_item.excerpt_ar || (edit_item.excerpt || ''))}</textarea>
                            </div>
                            <div class="form-group full-width">
                                <label>تفاصيل المشروع الكاملة والمواصفات الفنية بالعربية (يدعم التنسيق والعناوين والألوان) *</label>
                                <div class="formatting-toolbar">
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_proj', '<h2>', '</h2>', 'عنوان رئيسي للمشروع')" title="عنوان رئيسي (H2)">H2 رئيسي</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_proj', '<h3>', '</h3>', 'مواصفة أو نطاق فرعي')" title="عنوان فرعي بحد ذهبي (H3)">H3 فرعي</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_proj', '<strong>', '</strong>', 'مواصفة تقنية بارزة')" title="تسميك الخط (Bold)"><strong>B عريض</strong></button>
                                        <button type="button" class="toolbar-btn toolbar-btn--gold" onclick="insertGold('srv_content_ar_proj', 'نص باللون الذهبي')" title="تلوين النص باللون الذهبي">⭐ ذهبي</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--link" onclick="insertLink('srv_content_ar_proj')" title="إدراج رابط تشعبي">🔗 رابط</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--img" onclick="insertImageToContent('srv_content_ar_proj')" title="إدراج صورة توضيحية داخل نص المقال">🖼️ صورة بالمقال</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_proj', '<ul>\r\n  <li>', '</li>\r\n  <li>مواصفة ثانية</li>\r\n</ul>', 'مواصفة أولى')" title="قائمة نقطية">📋 قائمة</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_proj', '<blockquote>', '</blockquote>', 'نطاق الإنجاز المعتمد')" title="اقتباس أو تمييز">❝ اقتباس</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_ar_proj', '<p>', '</p>', 'فقرة وصفية')" title="فقرة جديدة">¶ فقرة</button>
                                    </div>
                                    <span class="toolbar-hint">💡 حدد النص ثم اضغط الزر لتنسيقه، أو اضغط لإدراج القالب</span>
                                </div>
                                <textarea id="srv_content_ar_proj" class="has-toolbar" name="content_ar" placeholder="اكتب تفاصيل تنفيذ المشروع والمواصفات الهندسية مع التنسيق والعناوين..." style="min-height: 180px;" required>${escapeHtml(edit_item.content_ar || (edit_item.content || ''))}</textarea>
                            </div>
                        </div>
                    </div>

                    <!-- Panel 2: English Content -->
                    <div class="lang-panel lang-panel--en" dir="ltr">
                        <div class="lang-panel__title">
                            <span>🇬🇧</span>
                            <strong>بيانات المشروع باللغة الإنجليزية (English Project Details)</strong>
                        </div>
                        <div class="form-grid">
                            <div class="form-group full-width">
                                <label>اسم المشروع بالإنجليزية (Project Name) *</label>
                                <input type="text" name="title_en" value="${escapeHtml(edit_item.title_en || '')}" placeholder="e.g. Modern Logistics Warehouse Park" required>
                            </div>
                            <div class="form-group">
                                <label>تصنيف المشروع بالإنجليزية (English Category)</label>
                                <select name="category_en">
                                    <option value="Government" ${currProjCatEn === 'Government' ? 'selected' : ''}>Government</option>
                                    <option value="Residential" ${currProjCatEn === 'Residential' ? 'selected' : ''}>Residential</option>
                                    <option value="Commercial" ${currProjCatEn === 'Commercial' ? 'selected' : ''}>Commercial</option>
                                    <option value="Industrial" ${currProjCatEn === 'Industrial' ? 'selected' : ''}>Industrial</option>
                                    <option value="Infrastructure" ${currProjCatEn === 'Infrastructure' ? 'selected' : ''}>Infrastructure</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label>نطاق العمل بالإنجليزية (Scope in English)</label>
                                <input type="text" name="scope_en" value="${escapeHtml(edit_item.scope_en || '')}" placeholder="e.g. 30,000 sqm Built-Up Area or 500 Units">
                            </div>
                            <div class="form-group full-width">
                                <label>نبذة مختصرة بالإنجليزية (English Excerpt)</label>
                                <textarea name="excerpt_en" placeholder="Advanced logistics complex built to world-class standards..." style="min-height: 80px;">${escapeHtml(edit_item.excerpt_en || '')}</textarea>
                            </div>
                            <div class="form-group full-width">
                                <label>تفاصيل المشروع الكاملة بالإنجليزية (Full Technical Details with formatting)</label>
                                <div class="formatting-toolbar">
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_proj', '<h2>', '</h2>', 'Project Section Heading')" title="Main Heading (H2)">H2</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_proj', '<h3>', '</h3>', 'Technical Subheading')" title="Subheading (H3)">H3</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_proj', '<strong>', '</strong>', 'Key Spec')" title="Bold text"><strong>B Bold</strong></button>
                                        <button type="button" class="toolbar-btn toolbar-btn--gold" onclick="insertGold('srv_content_en_proj', 'Golden accent')" title="Highlight with gold color">⭐ Gold</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--link" onclick="insertLink('srv_content_en_proj')" title="Insert Hyperlink">🔗 Link</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--img" onclick="insertImageToContent('srv_content_en_proj')" title="Insert Image from Device inside Article">🖼️ Image</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_proj', '<ul>\r\n  <li>', '</li>\r\n  <li>Second spec</li>\r\n</ul>', 'First spec')" title="Bullet list">📋 List</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_proj', '<blockquote>', '</blockquote>', 'Scope highlight or milestone')" title="Blockquote">❝ Quote</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('srv_content_en_proj', '<p>', '</p>', 'Paragraph text')" title="Paragraph">¶ Paragraph</button>
                                    </div>
                                    <span class="toolbar-hint">💡 Select text then click to format, or click to insert template</span>
                                </div>
                                <textarea id="srv_content_en_proj" class="has-toolbar" name="content_en" placeholder="Write full execution details, engineering specs, and client value with formatting..." style="min-height: 180px;">${escapeHtml(edit_item.content_en || '')}</textarea>
                            </div>
                        </div>
                    </div>

                    <div style="display:flex; align-items:center;">
                        <button type="submit" class="btn-primary" id="btnProject">
                            ${(is_editing && edit_type === 'project') ? '💾 حفظ التعديلات وتحديث كافة الصفحات وSitemap' : '🏗️ نشر المشروع باللغتين وتحديث كافة الصفحات وSitemap'}
                        </button>
                        ${(is_editing && edit_type === 'project') ? `<a href="/admin/" class="btn-cancel-edit">إلغاء التعديل</a>` : ''}
                    </div>
                </form>
            </div>

            <div class="admin-card">
                <h3 class="admin-card__title">📋 المشاريع المنشورة حالياً (${projectsCount})</h3>
                <div style="overflow-x: auto;">
                    <table class="content-table">
                        <thead>
                            <tr><th>الصورة</th><th>اسم المشروع بالعربية</th><th>Project Name (EN)</th><th>النوع</th><th style="text-align: center;">الإجراءات المتاحة</th></tr>
                        </thead>
                        <tbody>${projectsRows}</tbody>
                    </table>
                </div>
            </div>
        </div>
    </div>

    <script>
        function insertGold(fieldId, defaultText) {
      formatText(fieldId, '<span class="gold-text">', '</span>', defaultText || 'نص باللون الذهبي');
    }

    function insertLink(fieldId) {
      var textarea = document.getElementById(fieldId);
      if (!textarea) return;
      textarea.focus();
      var start = textarea.selectionStart;
      var end = textarea.selectionEnd;
      var text = textarea.value;
      var selected = text.substring(start, end);
      var defaultUrl = 'https://';
      var url = prompt('أدخل رابط الموقع أو الصفحة (URL):\nمثال: https://www.alhumam.com.sa أو https://example.com أو projects.html', defaultUrl);
      if (!url || url.trim() === '' || url.trim() === 'https://') return;
      url = url.trim();
      var linkText = selected ? selected : 'نص الرابط هنا';
      var isExternal = /^https?:\/\//i.test(url);
      var targetAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
      var replacement = '<a href="' + url + '"' + targetAttr + ' class="article-link">' + linkText + '</a>';
      textarea.value = text.substring(0, start) + replacement + text.substring(end);
      textarea.selectionStart = start;
      textarea.selectionEnd = start + replacement.length;
    }

    function handleImageFileSelect(input, prefix) {
            if (!input.files || !input.files[0]) return;
            var file = input.files[0];
            
            var reader = new FileReader();
            reader.onload = function(e) {
                var img = new Image();
                img.onload = function() {
                    var maxDim = 1600;
                    var width = img.width;
                    var height = img.height;
                    if (width > maxDim || height > maxDim) {
                        if (width > height) {
                            height = Math.round((height * maxDim) / width);
                            width = maxDim;
                        } else {
                            width = Math.round((width * maxDim) / height);
                            height = maxDim;
                        }
                    }
                    var canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    var ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);
                    var optimizedBase64 = canvas.toDataURL('image/jpeg', 0.88);
                    
                    document.getElementById(prefix + 'ImageData').value = optimizedBase64;
                    document.getElementById(prefix + 'ImageName').value = file.name;
                    document.getElementById(prefix + 'ImgPreview').src = optimizedBase64;
                    document.getElementById(prefix + 'PreviewContainer').style.display = 'block';
                    document.getElementById(prefix + 'ImageUrl').value = '';
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        }

        function clearSelectedImage(prefix) {
            var fileIn = document.getElementById(prefix + 'FileInput');
            if (fileIn) fileIn.value = '';
            document.getElementById(prefix + 'ImageData').value = '';
            document.getElementById(prefix + 'ImageName').value = '';
            document.getElementById(prefix + 'ImgPreview').src = '';
            document.getElementById(prefix + 'PreviewContainer').style.display = 'none';
            document.getElementById(prefix + 'ImageUrl').value = '';
        }

        function handleUrlInput(input, prefix) {
            var val = input.value.trim();
            if (val) {
                document.getElementById(prefix + 'ImageData').value = '';
                document.getElementById(prefix + 'ImageName').value = '';
                document.getElementById(prefix + 'ImgPreview').src = val;
                document.getElementById(prefix + 'PreviewContainer').style.display = 'block';
            } else {
                document.getElementById(prefix + 'PreviewContainer').style.display = 'none';
            }
        }

        var projectGalleryList = ${JSON.stringify(edit_item.gallery || [])};

        function renderProjectGalleryGrid() {
            var grid = document.getElementById('projectGalleryGrid');
            var input = document.getElementById('projectGalleryData');
            if (!grid || !input) return;

            input.value = JSON.stringify(projectGalleryList);
            if (!projectGalleryList || projectGalleryList.length === 0) {
                grid.innerHTML = '<span style="color: #64748b; font-size: 0.85rem;">لم تتم إضافة صور للمعرض بعد (المعرض اختياري، يمكنك إضافة 1 إلى 6 صور).</span>';
                return;
            }

            grid.innerHTML = projectGalleryList.map(function(item, idx) {
                var src = (typeof item === 'object' && item.data) ? item.data : item;
                return '<div style="position: relative; width: 105px; height: 80px; border-radius: 8px; overflow: hidden; border: 1.5px solid rgba(200, 164, 90, 0.6); box-shadow: 0 4px 10px rgba(0,0,0,0.3);">' +
                       '  <img src="' + src + '" style="width: 100%; height: 100%; object-fit: cover; display: block;">' +
                       '  <button type="button" onclick="removeGalleryImage(' + idx + ')" style="position: absolute; top: 3px; left: 3px; background: rgba(220, 38, 38, 0.9); color: #fff; border: none; border-radius: 50%; width: 22px; height: 22px; font-size: 11px; font-weight: bold; cursor: pointer; display: flex; align-items: center; justify-content: center;" title="حذف الصورة">✕</button>' +
                       '  <span style="position: absolute; bottom: 2px; right: 4px; background: rgba(0,0,0,0.7); color: #fff; font-size: 10px; padding: 1px 4px; border-radius: 3px;">' + (idx + 1) + '</span>' +
                       '</div>';
            }).join('');
        }

        function handleGalleryFiles(input) {
            if (!input.files || input.files.length === 0) return;
            Array.from(input.files).forEach(function(file) {
                var reader = new FileReader();
                reader.onload = function(e) {
                    var img = new Image();
                    img.onload = function() {
                        var maxDim = 1200;
                        var width = img.width;
                        var height = img.height;
                        if (width > maxDim || height > maxDim) {
                            if (width > height) {
                                height = Math.round((height * maxDim) / width);
                                width = maxDim;
                            } else {
                                width = Math.round((width * maxDim) / height);
                                height = maxDim;
                            }
                        }
                        var canvas = document.createElement('canvas');
                        canvas.width = width;
                        canvas.height = height;
                        var ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0, width, height);
                        var optimized = canvas.toDataURL('image/jpeg', 0.85);
                        projectGalleryList.push({ name: file.name, data: optimized });
                        renderProjectGalleryGrid();
                    };
                    img.src = e.target.result;
                };
                reader.readAsDataURL(file);
            });
            input.value = '';
        }

        function removeGalleryImage(idx) {
            projectGalleryList.splice(idx, 1);
            renderProjectGalleryGrid();
        }

        function addPresetToGallery(url) {
            projectGalleryList.push(url);
            renderProjectGalleryGrid();
        }

        function addGalleryUrlPrompt() {
            var url = prompt('أدخل رابط أو مسار الصورة لمعرض المشروع:\nمثال: ../images/project_gov.avif أو رابط خارجي');
            if (url && url.trim()) {
                projectGalleryList.push(url.trim());
                renderProjectGalleryGrid();
            }
        }

        setTimeout(renderProjectGalleryGrid, 50);

        function setPresetImage(prefix, imagePath) {
            document.getElementById(prefix + 'ImageData').value = '';
            document.getElementById(prefix + 'ImageName').value = '';
            document.getElementById(prefix + 'ImageUrl').value = imagePath;
            document.getElementById(prefix + 'ImgPreview').src = imagePath;
            document.getElementById(prefix + 'PreviewContainer').style.display = 'block';
        }

        var activeInlineTarget = null;

        function insertImageToContent(fieldId) {
            activeInlineTarget = fieldId;
            var choice = confirm("📸 هل تريد رفع صورة من جهازك الآن؟\n\n- اضغط (موافق / OK) لاختيار صورة من جهازك أو جوالك مباشرة.\n- اضغط (إلغاء / Cancel) لإدخال رابط صورة من الإنترنت.");
            if (choice) {
                var picker = document.getElementById('globalInlineImageInput');
                if (picker) {
                    picker.value = '';
                    picker.click();
                }
            } else {
                var url = prompt("أدخل رابط أو مسار الصورة المباشر:");
                if (url && url.trim()) {
                    var caption = prompt("أدخل وصفاً توضيحياً يظهر أسفل الصورة (اختياري):", "");
                    insertFigureToTextarea(activeInlineTarget, url.trim(), caption ? caption.trim() : "");
                }
            }
        }

        function handleGlobalInlineImage(input) {
            if (!input.files || !input.files[0] || !activeInlineTarget) return;
            var file = input.files[0];
            var reader = new FileReader();
            reader.onload = function(e) {
                var img = new Image();
                img.onload = function() {
                    var maxDim = 1200;
                    var width = img.width;
                    var height = img.height;
                    if (width > maxDim || height > maxDim) {
                        if (width > height) {
                            height = Math.round((height * maxDim) / width);
                            width = maxDim;
                        } else {
                            width = Math.round((width * maxDim) / height);
                            height = maxDim;
                        }
                    }
                    var canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    var ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);
                    var optimized = canvas.toDataURL('image/jpeg', 0.85);

                    // Upload immediately to server to get clean relative path (no long base64 code in textarea!)
                    fetch('/admin/upload-inline.php', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ base64: optimized, name: file.name })
                    })
                    .then(function(res) {
                        return res.text();
                    })
                    .then(function(rawText) {
                        var data;
                        try {
                            data = JSON.parse(rawText);
                        } catch(e) {
                            throw new Error('استجابة غير متوقعة من الخادم: ' + (rawText ? rawText.substring(0, 100) : 'استجابة فارغة'));
                        }
                        if (data && data.success && data.url) {
                            var isAr = activeInlineTarget && activeInlineTarget.indexOf('_ar') !== -1;
                            var captionPrompt = isAr 
                                ? "✅ تم حفظ الصورة بنجاح باسم (" + data.fileName + ")\n\nأدخل وصفاً توضيحياً يظهر أسفل الصورة (اختياري):"
                                : "✅ Image uploaded successfully as (" + data.fileName + ")\n\nEnter an optional caption to show below the image:";
                            var caption = prompt(captionPrompt, "");
                            insertFigureToTextarea(activeInlineTarget, data.url, caption ? caption.trim() : "");
                        } else {
                            alert("تعذر رفع الصورة: " + (data ? data.error : "خطأ غير معروف"));
                        }
                    })
                    .catch(function(err) {
                        alert("حدث خطأ أثناء رفع الصورة: " + err.message);
                    })
                    .finally(function() {
                        input.value = '';
                    });
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        }

        function insertFigureToTextarea(fieldId, src, caption) {
            var textarea = document.getElementById(fieldId);
            if (!textarea) return;

            var isAr = fieldId.indexOf('_ar') !== -1;
            var defaultAlt = isAr ? 'صورة توضيحية للمقال' : 'Article illustration image';
            var figure = '\n<figure class="article-inline-figure" style="margin: 28px auto; text-align: center; max-width: 95%;">\n' +
                '  <img src="' + src + '" alt="' + (caption || defaultAlt) + '" style="max-width: 100%; height: auto; border-radius: 12px; border: 1.5px solid rgba(200, 164, 90, 0.4); box-shadow: 0 8px 24px rgba(0,0,0,0.22); display: block; margin: 0 auto;">\n' +
                (caption ? '  <figcaption style="font-size: 0.92rem; color: #c8a45a; margin-top: 10px; font-weight: 600;">' + caption + '</figcaption>\n' : '') +
                '</figure>\n';

            textarea.focus();
            var start = textarea.selectionStart;
            var end = textarea.selectionEnd;
            var text = textarea.value;
            textarea.value = text.substring(0, start) + figure + text.substring(end);
            textarea.selectionStart = start + figure.length;
            textarea.selectionEnd = start + figure.length;
        }

        function _legacySrvInsertImage(fieldId) {
            var textarea = document.getElementById(fieldId);
            if (!textarea) return;
            var url = prompt('أدخل رابط أو مسار الصورة التي تريد إدراجها داخل المقال:\nمثال من صور الموقع:\n../images/project_gov.avif\nأو رابط من الإنترنت:\nhttps://images.unsplash.com/...');
            if (!url || !url.trim()) return;
            url = url.trim();
            var caption = prompt('أدخل وصفاً توضيحياً أو تعليقاً يظهر أسفل الصورة (اختياري):', '');
            caption = caption ? caption.trim() : '';

            var figure = '\n<figure style="margin: 28px auto; text-align: center; max-width: 95%;">\n' +
                '  <img src="' + url + '" alt="' + (caption || 'صورة المقال') + '" style="max-width: 100%; height: auto; border-radius: 12px; border: 1.5px solid rgba(200, 164, 90, 0.35); box-shadow: 0 8px 24px rgba(0,0,0,0.18); display: block; margin: 0 auto;">\n' +
                (caption ? '  <figcaption style="font-size: 0.9rem; color: #8a642a; margin-top: 10px; font-weight: 600;">' + caption + '</figcaption>\n' : '') +
                '</figure>\n';

            textarea.focus();
            var start = textarea.selectionStart;
            var end = textarea.selectionEnd;
            var text = textarea.value;
            textarea.value = text.substring(0, start) + figure + text.substring(end);
            textarea.selectionStart = start + figure.length;
            textarea.selectionEnd = start + figure.length;
        }

        function formatText(fieldId, tagOpen, tagClose, placeholder) {
            var textarea = document.getElementById(fieldId);
            if (!textarea) return;
            textarea.focus();
            var start = textarea.selectionStart;
            var end = textarea.selectionEnd;
            var text = textarea.value;
            var selected = text.substring(start, end);
            var replacement = selected ? (tagOpen + selected + tagClose) : (tagOpen + (placeholder || '') + tagClose);
            textarea.value = text.substring(0, start) + replacement + text.substring(end);
            textarea.selectionStart = start + tagOpen.length;
            textarea.selectionEnd = start + replacement.length - tagClose.length;
        }

        function switchTab(tabId) {
            document.querySelectorAll('.tab-content').forEach(el => el.style.display = 'none');
            document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
            document.getElementById('tab-' + tabId).style.display = 'block';
            if (window.event && window.event.target && window.event.target.classList) { window.event.target.classList.add('active'); } else { var targetBtn = document.querySelector('[onclick*="' + tabId + '"]'); if (targetBtn) targetBtn.classList.add('active'); }
        }

        async function handlePublish(e, type) {
            e.preventDefault();
            const form = e.target;
            const btn = type === 'project' ? document.getElementById('btnProject') : document.getElementById('btnMedia');
            const originalText = btn.textContent;
            btn.disabled = true;
            btn.textContent = '⏳ جاري النشر والتحديث المتزامن لكافة الصفحات...';

            const formData = new FormData(form);
            const data = { type };
            formData.forEach((val, key) => { data[key] = val; });

            try {
                const res = await fetch('/admin/api/publish', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(data)
                });
                const result = await res.json();
                if (result.success) {
                    const actionWord = result.is_edit ? 'تحديث' : 'نشر';
                    document.getElementById('alertBox').innerHTML = \`
                        <div class="alert alert-success">
                            ✅ <strong>تم بنجاح!</strong> تم \${actionWord} \${type === 'project' ? 'المشروع' : 'المقال'} باللغتين وتحديث كافة الصفحات (الرئيسية والفرعية) وsitemap.xml فورياً.
                            <div style="margin-top: 8px;">
                                <a href="/pages/\${result.file}" target="_blank" style="color: #fff; text-decoration: underline; margin-left: 14px; font-weight: bold;">معاينة النسخة العربية 🇸🇦 ↗</a>
                                <a href="/en/\${result.file}" target="_blank" style="color: #2dd4bf; text-decoration: underline; font-weight: bold;">معاينة النسخة الإنجليزية 🇬🇧 ↗</a>
                            </div>
                        </div>
                    \`;
                    setTimeout(() => { window.location.href = '/admin/?success=' + (result.is_edit ? 'updated' : 'published') + '&file=' + encodeURIComponent(result.file) + '&type=' + type; }, 1200);
                } else {
                    alert('خطأ: ' + result.error);
                    btn.disabled = false;
                    btn.textContent = originalText;
                }
            } catch (err) {
                alert('فشل الاتصال: ' + err.message);
                btn.disabled = false;
                btn.textContent = originalText;
            }
        }
    </script>
</body>
</html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(dashboardHtml);
    return;
  }

  // Serve static assets from project root
  const filePath = path.join(ROOT, reqPath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
    res.end(fs.readFileSync(filePath));
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404 Not Found');
  }
});

server.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(` Al Humam Advanced Contracting — Admin Server Running`);
  console.log(` URL: http://localhost:${PORT}/admin/`);
  console.log(` Auth: ${getConfiguredAdminPassword() ? 'Configured via env / admin/secret.json' : 'NOT CONFIGURED (set ADMIN_PASSWORD env or admin/secret.json)'}`);
  console.log(`=======================================================`);
});
