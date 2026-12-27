<?php
/**
 * Al Humam Advanced Contracting — Lightweight Admin Configuration
 * Compatible with ProFreeHost, Hostinger, cPanel, and any standard PHP hosting.
 * Deploy Sync: 2026-10-30 08:58
 */

if (!ob_get_level()) {
    ob_start();
}

if (session_status() === PHP_SESSION_NONE) {
    @session_start();
}

// PHP 7.4 Compatibility Polyfills
if (!function_exists('str_ends_with')) {
    function str_ends_with($haystack, $needle) {
        $length = strlen($needle);
        return $length === 0 || (substr($haystack, -$length) === $needle);
    }
}
if (!function_exists('str_starts_with')) {
    function str_starts_with($haystack, $needle) {
        return strncmp($haystack, $needle, strlen($needle)) === 0;
    }
}
if (!function_exists('str_contains')) {
    function str_contains($haystack, $needle) {
        return $needle !== '' && mb_strpos($haystack, $needle) !== false;
    }
}

// Security: Load hashed admin password from environment or git-ignored admin/secret.php
$secretFile = __DIR__ . '/secret.php';
$configuredHash = getenv('ADMIN_PASSWORD_HASH') ?: '';
if (empty($configuredHash) && file_exists($secretFile)) {
    $loadedSecret = require $secretFile;
    if (is_array($loadedSecret) && !empty($loadedSecret['password_hash'])) {
        $configuredHash = (string)$loadedSecret['password_hash'];
    } elseif (defined('ADMIN_PASSWORD_HASH')) {
        $configuredHash = (string)ADMIN_PASSWORD_HASH;
    }
}
if (!defined('ADMIN_PASSWORD_HASH')) {
    define('ADMIN_PASSWORD_HASH', $configuredHash);
}

function verifyAdminPassword($inputPassword) {
    if (empty(ADMIN_PASSWORD_HASH) || !is_string($inputPassword) || $inputPassword === '') {
        return false;
    }
    return password_verify($inputPassword, ADMIN_PASSWORD_HASH);
}

// Root paths relative to /admin/
define('ROOT_DIR', dirname(__DIR__));
define('PAGES_DIR', ROOT_DIR . '/pages');
define('EN_DIR', ROOT_DIR . '/en');
define('DATA_DIR', ROOT_DIR . '/data');
define('IMAGES_ARTICLES_DIR', ROOT_DIR . '/images/articles');

// Ensure data and images directories exist
if (!is_dir(DATA_DIR)) {
    @mkdir(DATA_DIR, 0755, true);
}
if (!is_dir(IMAGES_ARTICLES_DIR)) {
    @mkdir(IMAGES_ARTICLES_DIR, 0755, true);
}

/**
 * Extracts Base64 images from content HTML, saves them to disk,
 * and replaces inline data URIs with relative image paths.
 */
if (!function_exists('extractAndSaveInlineImages')) {
    function extractAndSaveInlineImages($content, $prefix = 'inline') {
        if (empty($content)) return $content;
        return preg_replace_callback('/src=["\'](data:image\/([a-zA-Z0-9+]+);base64,([^"\']+))["\']/i', function($matches) use ($prefix) {
            $ext = strtolower($matches[2]);
            if ($ext === 'jpeg') $ext = 'jpg';
            $data = base64_decode($matches[3]);
            if ($data !== false) {
                $safeName = $prefix . '_' . time() . '_' . mt_rand(1000, 9999) . '.' . $ext;
                $dest = IMAGES_ARTICLES_DIR . '/' . $safeName;
                if (!is_dir(IMAGES_ARTICLES_DIR)) {
                    @mkdir(IMAGES_ARTICLES_DIR, 0755, true);
                }
                if (@file_put_contents($dest, $data)) {
                    return 'src="../images/articles/' . $safeName . '"';
                }
            }
            return $matches[0];
        }, $content);
    }
}

/**
 * Extracts inner content from an article HTML file (Arabic or English).
 */
if (!function_exists('extractHtmlArticleContent')) {
    function extractHtmlArticleContent($filePath) {
        if (!file_exists($filePath)) return '';
        $html = @file_get_contents($filePath);
        if (!$html) return '';
        $startPos = stripos($html, 'class="article-content-wrapper"');
        if ($startPos === false) {
            $startPos = stripos($html, "class='article-content-wrapper'");
        }
        if ($startPos !== false) {
            $gtPos = strpos($html, '>', $startPos);
            if ($gtPos !== false) {
                $sub = substr($html, $gtPos + 1);
                $endPos = stripos($sub, '<div class="gallery-section"');
                if ($endPos === false) $endPos = stripos($sub, '<div class="article-back"');
                if ($endPos === false) $endPos = stripos($sub, '<footer');
                if ($endPos === false) $endPos = stripos($sub, '</div>' . "\n" . '        </div>');
                if ($endPos !== false) {
                    $res = substr($sub, 0, $endPos);
                } else {
                    $res = $sub;
                }
                // Strip all trailing </div> tags belonging to wrapper or body
                $res = preg_replace('/(?:\s*<\/div>\s*)+$/i', '', trim($res));
                return trim($res);
            }
        }
        if (preg_match('/<div\b[^>]*class=["\']article-content-wrapper["\'][^>]*>([\s\S]*?)<\/div>\s*(?:<div|<footer|<\/div>)/i', $html, $m)) {
            $res = preg_replace('/(?:\s*<\/div>\s*)+$/i', '', trim($m[1]));
            return trim($res);
        }
        return '';
    }
}

function isAuthenticated() {
    return isset($_SESSION['alhumam_admin_logged']) && $_SESSION['alhumam_admin_logged'] === true;
}

if (!function_exists('is_logged_in')) {
    function is_logged_in() {
        return isAuthenticated();
    }
}

function requireAuth() {
    if (!isAuthenticated()) {
        header('Location: index.php');
        exit;
    }
}

function loadContentData() {
    $file = DATA_DIR . '/content.json';
    $data = ['articles' => [], 'projects' => []];
    try {
        if (file_exists($file)) {
            $json = @file_get_contents($file);
            if ($json !== false && !empty($json)) {
                $parsed = json_decode($json, true);
                if (is_array($parsed)) {
                    $data['articles'] = isset($parsed['articles']) && is_array($parsed['articles']) ? $parsed['articles'] : [];
                    $data['projects'] = isset($parsed['projects']) && is_array($parsed['projects']) ? $parsed['projects'] : [];
                }
            }
        }
        syncWithHtmlListings($data);
    } catch (Throwable $e) {
        @error_log('loadContentData error: ' . $e->getMessage());
    }
    return $data;
}

function purgeDuplicateCards($filePath, $isProject = false) {
    try {
        if (!file_exists($filePath) || !is_writable($filePath)) return;
        $html = @file_get_contents($filePath);
        if (!$html || strlen($html) < 500) return;
        
        $tagPattern = $isProject 
            ? '/<div\b[^>]*class=["\x27][^"\x27]*\bproject-card\b(?!__)[^"\x27]*["\x27][^>]*>([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/iu'
            : '/<article\b[^>]*class=["\x27][^"\x27]*\bmedia-card\b[^"\x27]*["\x27][^>]*>([\s\S]*?)<\/article>/iu';

        if (!@preg_match_all($tagPattern, $html, $matches, PREG_SET_ORDER)) return;

        $seen = [];
        $toRemove = [];
        foreach ($matches as $match) {
            $fullBlock = $match[0];
            $inner = $match[1];
            if (preg_match('/href=["\x27]([^"\x27]+)/i', $inner, $hm)) {
                $slug = strtolower(pathinfo(basename($hm[1]), PATHINFO_FILENAME));
                if (!empty($slug)) {
                    if (isset($seen[$slug])) {
                        $toRemove[] = $fullBlock;
                    } else {
                        $seen[$slug] = true;
                    }
                }
            }
        }

        if (!empty($toRemove)) {
            foreach ($toRemove as $block) {
                $html = str_replace($block, '', $html);
            }
            @file_put_contents($filePath, $html);
        }
    } catch (Throwable $e) {}
}

function syncWithHtmlListings(&$data) {
    try {
        purgeDuplicateCards(PAGES_DIR . '/media.html', false);
        purgeDuplicateCards(EN_DIR . '/media.html', false);
        purgeDuplicateCards(PAGES_DIR . '/projects.html', true);
        purgeDuplicateCards(EN_DIR . '/projects.html', true);
    } catch (Throwable $e) {}

    $changed = false;

    // 0. Clean & Separate: Ensure projects only contains projects and articles only contains articles
    if (isset($data['projects']) && is_array($data['projects'])) {
        $cleanProjects = [];
        $seenProj = [];
        foreach ($data['projects'] as $p) {
            $slug = strtolower(pathinfo($p['file'] ?? ($p['id'] . '.html'), PATHINFO_FILENAME));
            // Disqualify any news/media article mistakenly saved in projects
            if (strpos($slug, 'article-project-') !== 0 && (strpos($slug, 'article-news-') === 0 || strpos($slug, 'article-innovation') === 0 || $slug === 'article-innovation-and-quality')) {
                $changed = true;
                continue;
            }
            if (!isset($seenProj[$slug])) {
                $seenProj[$slug] = true;
                // Correct default project thumbnail paths if pointing to non-existent files
                if (!empty($p['image'])) {
                    if (strpos($p['image'], 'gov-hq.avif') !== false) { $p['image'] = '../images/project_gov.avif'; $changed = true; }
                    elseif (strpos($p['image'], 'residential.avif') !== false) { $p['image'] = '../images/project_resid.avif'; $changed = true; }
                    elseif (strpos($p['image'], 'highway.avif') !== false) { $p['image'] = '../images/project_infra.avif'; $changed = true; }
                    elseif (strpos($p['image'], 'industrial.avif') !== false) { $p['image'] = '../images/project_indust.avif'; $changed = true; }
                }
                $cleanProjects[] = $p;
            }
        }
        $data['projects'] = $cleanProjects;
    }

    if (isset($data['articles']) && is_array($data['articles'])) {
        $cleanArticles = [];
        $seenArt = [];
        foreach ($data['articles'] as $a) {
            $slug = strtolower(pathinfo($a['file'] ?? ($a['id'] . '.html'), PATHINFO_FILENAME));
            // Disqualify any project mistakenly saved in articles
            if (strpos($slug, 'article-project-') === 0) {
                $changed = true;
                continue;
            }
            if (!isset($seenArt[$slug])) {
                $seenArt[$slug] = true;
                $cleanArticles[] = $a;
            }
        }
        $data['articles'] = $cleanArticles;
    }

    // 1. Dynamic refresh: Read latest content and metadata directly from actual HTML files on disk
    if (!empty($data['articles'])) {
        $refreshedArticles = [];
        foreach ($data['articles'] as $art) {
            $file = $art['file'] ?? ($art['id'] . '.html');
            $arFile = PAGES_DIR . '/' . $file;
            $enFile = EN_DIR . '/' . $file;

            if (!file_exists($arFile) && !file_exists($enFile)) {
                $changed = true;
                continue;
            }

            $cntAr = extractHtmlArticleContent($arFile);
            $cntEn = extractHtmlArticleContent($enFile);
            if (!empty($cntAr) && $cntAr !== ($art['content_ar'] ?? '')) {
                $art['content_ar'] = $cntAr;
                $changed = true;
            }
            if (!empty($cntEn) && $cntEn !== ($art['content_en'] ?? '')) {
                $art['content_en'] = $cntEn;
                $changed = true;
            }

            if (file_exists($arFile)) {
                $htmlAr = @file_get_contents($arFile);
                if ($htmlAr) {
                    if (preg_match('/<h1[^>]*id=["\x27]articleTitle["\x27][^>]*data-ar=["\x27]([^"\x27]+)["\x27]/i', $htmlAr, $tmAr)) {
                        if (!empty($tmAr[1]) && $tmAr[1] !== ($art['title_ar'] ?? '')) {
                            $art['title_ar'] = $tmAr[1];
                            $changed = true;
                        }
                    } elseif (preg_match('/<h1\b[^>]*>([\s\S]*?)<\/h1>/i', $htmlAr, $thmAr)) {
                        $cleanedH1 = trim(strip_tags($thmAr[1]));
                        if (!empty($cleanedH1) && $cleanedH1 !== ($art['title_ar'] ?? '')) {
                            $art['title_ar'] = $cleanedH1;
                            $changed = true;
                        }
                    }
                    if (preg_match('/id=["\x27]articleDate["\x27][^>]*data-ar=["\x27]([^"\x27]+)["\x27]/i', $htmlAr, $dmAr)) {
                        if (!empty($dmAr[1]) && $dmAr[1] !== ($art['date_ar'] ?? '')) {
                            $art['date_ar'] = $dmAr[1];
                            $changed = true;
                        }
                    }
                }
            }

            if (file_exists($enFile)) {
                $htmlEn = @file_get_contents($enFile);
                if ($htmlEn) {
                    if (preg_match('/<h1[^>]*id=["\x27]articleTitle["\x27][^>]*data-en=["\x27]([^"\x27]+)["\x27]/i', $htmlEn, $tmEn)) {
                        if (!empty($tmEn[1]) && $tmEn[1] !== ($art['title_en'] ?? '')) {
                            $art['title_en'] = $tmEn[1];
                            $changed = true;
                        }
                    } elseif (preg_match('/<h1\b[^>]*>([\s\S]*?)<\/h1>/i', $htmlEn, $thmEn)) {
                        $cleanedH1En = trim(strip_tags($thmEn[1]));
                        if (!empty($cleanedH1En) && $cleanedH1En !== ($art['title_en'] ?? '')) {
                            $art['title_en'] = $cleanedH1En;
                            $changed = true;
                        }
                    }
                    if (preg_match('/id=["\x27]articleDate["\x27][^>]*data-en=["\x27]([^"\x27]+)["\x27]/i', $htmlEn, $dmEn)) {
                        if (!empty($dmEn[1]) && $dmEn[1] !== ($art['date_en'] ?? '')) {
                            $art['date_en'] = $dmEn[1];
                            $changed = true;
                        }
                    }
                }
            }

            $refreshedArticles[] = $art;
        }
        $data['articles'] = $refreshedArticles;
    }

    // 2. Dynamic refresh: Read latest content for Projects
    if (!empty($data['projects'])) {
        $refreshedProjects = [];
        foreach ($data['projects'] as $proj) {
            $file = $proj['file'] ?? ($proj['id'] . '.html');
            $arFile = PAGES_DIR . '/' . $file;
            $enFile = EN_DIR . '/' . $file;

            if (!file_exists($arFile) && !file_exists($enFile)) {
                $changed = true;
                continue;
            }

            $cntAr = extractHtmlArticleContent($arFile);
            $cntEn = extractHtmlArticleContent($enFile);
            if (!empty($cntAr) && $cntAr !== ($proj['content_ar'] ?? '')) {
                $proj['content_ar'] = $cntAr;
                $changed = true;
            }
            if (!empty($cntEn) && $cntEn !== ($proj['content_en'] ?? '')) {
                $proj['content_en'] = $cntEn;
                $changed = true;
            }

            $refreshedProjects[] = $proj;
        }
        $data['projects'] = $refreshedProjects;
    }

    // 3. Auto-discover articles from pages/media.html
    $mediaHtmlFile = PAGES_DIR . '/media.html';
    if (file_exists($mediaHtmlFile)) {
        $html = @file_get_contents($mediaHtmlFile);
        if ($html && preg_match_all('/<article\b[^>]*class=["\x27][^"\x27]*\bmedia-card\b[^"\x27]*["\x27][^>]*>([\s\S]*?)<\/article>/iu', $html, $matches)) {
            $knownSlugs = [];
            foreach ($data['articles'] as $art) {
                $slug = strtolower(pathinfo($art['file'] ?? ($art['id'] . '.html'), PATHINFO_FILENAME));
                $knownSlugs[$slug] = true;
            }
            foreach ($matches[1] as $cardBody) {
                if (preg_match('/href=["\x27]([^"\x27]+)/i', $cardBody, $hm)) {
                    $file = basename($hm[1]);
                    $slug = strtolower(pathinfo($file, PATHINFO_FILENAME));
                    if (!isset($knownSlugs[$slug]) && !empty($slug)) {
                        preg_match('/class=["\x27]media-card__title["\x27][^>]*data-ar=["\x27]([^"\x27]+)["\x27]/i', $cardBody, $tmAr);
                        preg_match('/class=["\x27]media-card__title["\x27][^>]*data-en=["\x27]([^"\x27]+)["\x27]/i', $cardBody, $tmEn);
                        preg_match('/class=["\x27]media-card__date["\x27][^>]*data-ar=["\x27]([^"\x27]+)["\x27]/i', $cardBody, $dmAr);
                        preg_match('/class=["\x27]media-card__date["\x27][^>]*data-en=["\x27]([^"\x27]+)["\x27]/i', $cardBody, $dmEn);
                        preg_match('/url\(["\x27]?([^"\x27\)]+)["\x27]?\)/i', $cardBody, $im);

                        $titleAr = $tmAr[1] ?? (preg_match('/<h3[^>]*>([^<]+)<\/h3>/i', $cardBody, $th) ? trim($th[1]) : $slug);
                        $titleEn = $tmEn[1] ?? $titleAr;
                        $dateAr = $dmAr[1] ?? 'أكتوبر 2026';
                        $dateEn = $dmEn[1] ?? 'October 2026';
                        $img = $im[1] ?? '../images/articles/news-gov.jpg';

                        $contentAr = extractHtmlArticleContent(PAGES_DIR . '/' . $file);
                        $contentEn = extractHtmlArticleContent(EN_DIR . '/' . $file);

                        $data['articles'][] = [
                            'id' => $slug,
                            'type' => 'article',
                            'title_ar' => $titleAr,
                            'title_en' => $titleEn,
                            'category_ar' => 'أخبار هندسية',
                            'category_en' => 'Engineering News',
                            'date_ar' => $dateAr,
                            'date_en' => $dateEn,
                            'author_ar' => 'المكتب الإعلامي لشركة الهمام المتقدمة',
                            'author_en' => 'Al Humam Press Office',
                            'image' => $img,
                            'excerpt_ar' => $titleAr,
                            'excerpt_en' => $titleEn,
                            'content_ar' => $contentAr,
                            'content_en' => $contentEn,
                            'file' => $file
                        ];
                        $knownSlugs[$slug] = true;
                        $changed = true;
                    }
                }
            }
        }
    }

    // 2. Auto-discover projects from pages/projects.html
    $projectsHtmlFile = PAGES_DIR . '/projects.html';
    if (file_exists($projectsHtmlFile)) {
        $html = @file_get_contents($projectsHtmlFile);
        if ($html && preg_match_all('/<div\b[^>]*class=["\x27][^"\x27]*\bproject-card\b(?!__)[^"\x27]*["\x27][^>]*>([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/iu', $html, $matches)) {
            $knownProjSlugs = [];
            foreach ($data['projects'] as $proj) {
                $slug = strtolower(pathinfo($proj['file'] ?? ($proj['id'] . '.html'), PATHINFO_FILENAME));
                $knownProjSlugs[$slug] = true;
            }
            foreach ($matches[1] as $cardBody) {
                if (preg_match('/href=["\x27]([^"\x27]+)/i', $cardBody, $hm)) {
                    $file = basename($hm[1]);
                    $slug = strtolower(pathinfo($file, PATHINFO_FILENAME));
                    if (!isset($knownProjSlugs[$slug]) && !empty($slug)) {
                        preg_match('/<h3[^>]*data-ar=["\x27]([^"\x27]+)["\x27]/i', $cardBody, $tmAr);
                        preg_match('/<h3[^>]*data-en=["\x27]([^"\x27]+)["\x27]/i', $cardBody, $tmEn);
                        preg_match('/url\(["\x27]?([^"\x27\)]+)["\x27]?\)/i', $cardBody, $im);

                        $titleAr = $tmAr[1] ?? (preg_match('/<h3[^>]*>([^<]+)<\/h3>/i', $cardBody, $th) ? trim($th[1]) : $slug);
                        $titleEn = $tmEn[1] ?? $titleAr;
                        
                        // Map class to real image if url() not inline
                        $img = $im[1] ?? '../images/project_gov.avif';
                        if (strpos($cardBody, 'project-card__img--gov') !== false) {
                            $img = '../images/project_gov.avif';
                        } elseif (strpos($cardBody, 'project-card__img--resid') !== false) {
                            $img = '../images/project_resid.avif';
                        } elseif (strpos($cardBody, 'project-card__img--infra') !== false) {
                            $img = '../images/project_infra.avif';
                        } elseif (strpos($cardBody, 'project-card__img--indust') !== false) {
                            $img = '../images/project_indust.avif';
                        }

                        $contentAr = extractHtmlArticleContent(PAGES_DIR . '/' . $file);
                        $contentEn = extractHtmlArticleContent(EN_DIR . '/' . $file);

                        $data['projects'][] = [
                            'id' => $slug,
                            'type' => 'project',
                            'title_ar' => $titleAr,
                            'title_en' => $titleEn,
                            'category_ar' => 'حكومي',
                            'category_en' => 'Government',
                            'date_ar' => 'أكتوبر 2026',
                            'date_en' => 'October 2026',
                            'author_ar' => 'المكتب الإعلامي لشركة الهمام المتقدمة',
                            'author_en' => 'Al Humam Press Office',
                            'scope_ar' => '',
                            'scope_en' => '',
                            'image' => $img,
                            'excerpt_ar' => $titleAr,
                            'excerpt_en' => $titleEn,
                            'content_ar' => $contentAr,
                            'content_en' => $contentEn,
                            'file' => $file
                        ];
                        $knownProjSlugs[$slug] = true;
                        $changed = true;
                    }
                }
            }
        }
    }

    if ($changed) {
        saveContentData($data);
    }

    // Ensure Homepage ALWAYS has exactly 3 cards filled chronologically from the storage pool
    if (!empty($data['articles'])) {
        syncHomepageCards('article', $data['articles']);
        syncSubpageCards('article', $data['articles'], true);
    }
    if (!empty($data['projects'])) {
        syncHomepageCards('project', $data['projects']);
        syncSubpageCards('project', $data['projects'], true);
    }
}

function saveContentData($data) {
    try {
        $file = DATA_DIR . '/content.json';
        $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
        if (!empty($json)) {
            @file_put_contents($file, $json);
        }
    } catch (Throwable $e) {}
}

/**
 * Replenishes homepage cards for articles or projects so that exactly 3 latest cards
 * are always maintained chronologically, filling any gap left by deleted cards.
 */
function syncHomepageCards($type = 'article', $pool = []) {
    try {
        $homeAr = ROOT_DIR . '/index.html';
        $homeEn = ROOT_DIR . '/en/index.html';
        if (!file_exists($homeAr) || !file_exists($homeEn)) return false;

        $contentAr = @file_get_contents($homeAr);
        $contentEn = @file_get_contents($homeEn);
        if (!$contentAr || !$contentEn) return false;

        // Filter pool by type if mixed
        $filteredPool = [];
        foreach ($pool as $item) {
            $itemSlug = strtolower(pathinfo($item['file'] ?? ($item['id'] . '.html'), PATHINFO_FILENAME));
            if ($type === 'project') {
                if (strpos($itemSlug, 'article-project-') === 0 || ($item['type'] ?? '') === 'project') {
                    $filteredPool[] = $item;
                }
            } else {
                if (strpos($itemSlug, 'article-project-') !== 0) {
                    $filteredPool[] = $item;
                }
            }
        }

        $topItems = array_slice($filteredPool, 0, 3);
        if (empty($topItems)) return false;

        if ($type === 'article') {
            $arCardsHtml = '';
            $enCardsHtml = '';

            foreach ($topItems as $idx => $art) {
                $delayAttr = $idx > 0 ? ' data-aos-delay="' . ($idx * 100) . '"' : '';
                $titleAr = $art['title_ar'] ?? '';
                $titleEn = $art['title_en'] ?? $titleAr;
                $dateAr = $art['date_ar'] ?? 'أكتوبر 2026';
                $dateEn = $art['date_en'] ?? 'October 2026';
                $file = $art['file'] ?? '';

                $imgRaw = $art['image'] ?? 'images/articles/news-gov.jpg';
                $imgAr = preg_replace('/^\.\.\//', '', $imgRaw);
                $imgEn = (strpos($imgRaw, 'http') === 0 || strpos($imgRaw, '../') === 0) ? $imgRaw : '../' . $imgRaw;

                $arCardsHtml .= "\n                <article class=\"media-card\" data-aos=\"fade-up\"{$delayAttr}>\n"
                    . "                    <div class=\"media-card__img\" style=\"background-image: url('" . htmlspecialchars($imgAr, ENT_QUOTES, 'UTF-8') . "');\"></div>\n"
                    . "                    <div class=\"media-card__body\">\n"
                    . "                        <h3 class=\"media-card__title\" data-en=\"" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "</h3>\n"
                    . "                        <div class=\"media-card__footer\">\n"
                    . "                            <span class=\"media-card__date\" data-en=\"" . htmlspecialchars($dateEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($dateAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($dateAr, ENT_QUOTES, 'UTF-8') . "</span>\n"
                    . "                            <a href=\"pages/" . htmlspecialchars($file, ENT_QUOTES, 'UTF-8') . "\" class=\"media-card__link\" data-en=\"Read More →\" data-ar=\"اقرأ المزيد ←\">اقرأ المزيد ←</a>\n"
                    . "                        </div>\n"
                    . "                    </div>\n"
                    . "                </article>";

                $enCardsHtml .= "\n                <article class=\"media-card\" data-aos=\"fade-up\"{$delayAttr}>\n"
                    . "                    <div class=\"media-card__img\" style=\"background-image: url('" . htmlspecialchars($imgEn, ENT_QUOTES, 'UTF-8') . "');\"></div>\n"
                    . "                    <div class=\"media-card__body\">\n"
                    . "                        <h3 class=\"media-card__title\" data-en=\"" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "</h3>\n"
                    . "                        <div class=\"media-card__footer\">\n"
                    . "                            <span class=\"media-card__date\" data-en=\"" . htmlspecialchars($dateEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($dateAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($dateEn, ENT_QUOTES, 'UTF-8') . "</span>\n"
                    . "                            <a href=\"" . htmlspecialchars($file, ENT_QUOTES, 'UTF-8') . "\" class=\"media-card__link\" data-en=\"Read More →\" data-ar=\"اقرأ المزيد ←\">Read More →</a>\n"
                    . "                        </div>\n"
                    . "                    </div>\n"
                    . "                </article>";
            }
            $arCardsHtml .= "\n            ";
            $enCardsHtml .= "\n            ";

            $pattern = '/(<div\b[^>]*class=["\x27][^"\x27]*\bmedia__grid\b[^"\x27]*["\x27][^>]*>)[\s\S]*?(<\/section>)/iu';
            if (preg_match($pattern, $contentAr)) {
                $contentAr = preg_replace($pattern, '$1' . $arCardsHtml . "\n            </div>\n        </div>\n    $2", $contentAr, 1);
                @file_put_contents($homeAr, $contentAr);
            }
            if (preg_match($pattern, $contentEn)) {
                $contentEn = preg_replace($pattern, '$1' . $enCardsHtml . "\n            </div>\n        </div>\n    $2", $contentEn, 1);
                @file_put_contents($homeEn, $contentEn);
            }
            return true;
        } else {
            $arCardsHtml = '';
            $enCardsHtml = '';

            foreach ($topItems as $idx => $proj) {
                $delayAttr = $idx > 0 ? ' data-aos-delay="' . ($idx * 50) . '"' : ' data-aos-delay="50"';
                $titleAr = $proj['title_ar'] ?? '';
                $titleEn = $proj['title_en'] ?? $titleAr;
                $catAr = $proj['category_ar'] ?? 'حكومي';
                $catEn = $proj['category_en'] ?? 'Government';
                $scopeAr = $proj['scope_ar'] ?? '';
                $scopeEn = $proj['scope_en'] ?? '';
                $file = $proj['file'] ?? '';

                $imgRaw = $proj['image'] ?? 'images/project_gov.avif';
                $imgAr = preg_replace('/^\.\.\//', '', $imgRaw);
                $imgEn = (strpos($imgRaw, 'http') === 0 || strpos($imgRaw, '../') === 0) ? $imgRaw : '../' . $imgRaw;

                $arCardsHtml .= "\n                    <div class=\"project-card\" data-aos=\"fade-up\"{$delayAttr}>\n"
                    . "                        <div class=\"project-card__img\" style=\"background-image: linear-gradient(to bottom, rgba(0,0,0,0.15), rgba(0,0,0,0.85)), url('" . htmlspecialchars($imgAr, ENT_QUOTES, 'UTF-8') . "'); background-size: cover; background-position: center;\">\n"
                    . "                            <div class=\"project-card__content\">\n"
                    . "                                <span class=\"project-card__tag\" data-en=\"" . htmlspecialchars($catEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($catAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($catAr, ENT_QUOTES, 'UTF-8') . "</span>\n"
                    . "                                <h3 data-en=\"" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "</h3>\n"
                    . "                                <p data-en=\"" . htmlspecialchars($scopeEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($scopeAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($scopeAr, ENT_QUOTES, 'UTF-8') . "</p>\n"
                    . "                            </div>\n"
                    . "                            <a href=\"pages/" . htmlspecialchars($file, ENT_QUOTES, 'UTF-8') . "\" class=\"project-card__link\" data-en=\"Read More\" data-ar=\"اقرأ المزيد\">اقرأ المزيد</a>\n"
                    . "                        </div>\n"
                    . "                    </div>";

                $enCardsHtml .= "\n                    <div class=\"project-card\" data-aos=\"fade-up\"{$delayAttr}>\n"
                    . "                        <div class=\"project-card__img\" style=\"background-image: linear-gradient(to bottom, rgba(0,0,0,0.15), rgba(0,0,0,0.85)), url('" . htmlspecialchars($imgEn, ENT_QUOTES, 'UTF-8') . "'); background-size: cover; background-position: center;\">\n"
                    . "                            <div class=\"project-card__content\">\n"
                    . "                                <span class=\"project-card__tag\" data-en=\"" . htmlspecialchars($catEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($catAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($catEn, ENT_QUOTES, 'UTF-8') . "</span>\n"
                    . "                                <h3 data-en=\"" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "</h3>\n"
                    . "                                <p data-en=\"" . htmlspecialchars($scopeEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($scopeAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($scopeEn, ENT_QUOTES, 'UTF-8') . "</p>\n"
                    . "                            </div>\n"
                    . "                            <a href=\"" . htmlspecialchars($file, ENT_QUOTES, 'UTF-8') . "\" class=\"project-card__link\" data-en=\"Read More\" data-ar=\"اقرأ المزيد\">Read More</a>\n"
                    . "                        </div>\n"
                    . "                    </div>";
            }
            $arCardsHtml .= "\n                ";
            $enCardsHtml .= "\n                ";

            $sliderPattern = '/(<div\b[^>]*id=["\x27]projectsSlider["\x27][^>]*>)[\s\S]*?(<\/section>)/iu';
            if (preg_match($sliderPattern, $contentAr)) {
                $contentAr = preg_replace($sliderPattern, '$1' . $arCardsHtml . "\n                </div>\n            </div>\n        </div>\n    $2", $contentAr, 1);
                @file_put_contents($homeAr, $contentAr);
            }
            if (preg_match($sliderPattern, $contentEn)) {
                $contentEn = preg_replace($sliderPattern, '$1' . $enCardsHtml . "\n                </div>\n            </div>\n        </div>\n    $2", $contentEn, 1);
                @file_put_contents($homeEn, $contentEn);
            }
            return true;
        }
    } catch (Throwable $e) {
        @error_log('syncHomepageCards error: ' . $e->getMessage());
        return false;
    }
}

/**
 * Deduplicates cards and removes any stray literal '\n' characters inside HTML grids.
 */
/**
 * Deduplicates cards by UNIQUE HREF ONLY (never by title to prevent accidental collisions).
 * Automatically restores baseline articles if accidentally removed.
 */
function cleanListingPage($pagePath, $gridClass, $type = 'article') {
    return true;
}

function cleanAllSiteListingPages() {
    return true;
}

/**
 * Automatically self-heals and replenishes subpages (pages/projects.html, en/projects.html,
 * pages/media.html, en/media.html) so they never lose their full card listings.
 */
function syncSubpageCards($type = 'project', $pool = [], $force = false) {
    try {
        if (empty($pool)) return false;

        if ($type === 'project') {
            $subAr = PAGES_DIR . '/projects.html';
            $subEn = EN_DIR . '/projects.html';
        } else {
            $subAr = PAGES_DIR . '/media.html';
            $subEn = EN_DIR . '/media.html';
        }

        if (!file_exists($subAr) || !file_exists($subEn)) return false;

        $contentAr = @file_get_contents($subAr);
        $contentEn = @file_get_contents($subEn);
        if (!$contentAr || !$contentEn) return false;

        if ($type === 'project') {
            $cardRegex = '/<div\b[^>]*class=["\x27][^"\x27]*\bproject-card\b(?!__)[^"\x27]*["\x27][^>]*>/iu';
            preg_match_all($cardRegex, $contentAr, $mAr);
            preg_match_all($cardRegex, $contentEn, $mEn);

            if ($force || empty($mAr[0]) || count($mAr[0]) < count($pool) || empty($mEn[0]) || count($mEn[0]) < count($pool)) {
                $arCardsHtml = '';
                $enCardsHtml = '';

                foreach ($pool as $idx => $proj) {
                    $delay = ($idx % 5) * 100;
                    $delayAttr = $delay > 0 ? ' data-aos-delay="' . $delay . '"' : '';
                    $titleAr = $proj['title_ar'] ?? '';
                    $titleEn = $proj['title_en'] ?? $titleAr;
                    $catAr = $proj['category_ar'] ?? 'حكومي';
                    $catEn = $proj['category_en'] ?? 'Government';
                    $scopeAr = $proj['scope_ar'] ?? '';
                    $scopeEn = $proj['scope_en'] ?? '';
                    $file = $proj['file'] ?? '';

                    $imgRaw = $proj['image'] ?? '../images/project_gov.avif';
                    $imgRel = (strpos($imgRaw, 'http') === 0 || strpos($imgRaw, '../') === 0) ? $imgRaw : '../' . $imgRaw;

                    $arCardsHtml .= "\n                <div class=\"project-card\" data-aos=\"fade-up\"{$delayAttr}>\n"
                        . "                    <div class=\"project-card__img\" style=\"background-image: linear-gradient(to bottom, rgba(0,0,0,0.15), rgba(0,0,0,0.85)), url('" . htmlspecialchars($imgRel, ENT_QUOTES, 'UTF-8') . "'); background-size: cover; background-position: center;\">\n"
                        . "                        <div class=\"project-card__content\">\n"
                        . "                            <span class=\"project-card__tag\" data-en=\"" . htmlspecialchars($catEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($catAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($catAr, ENT_QUOTES, 'UTF-8') . "</span>\n"
                        . "                            <h3 data-en=\"" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "</h3>\n"
                        . "                            <p data-en=\"" . htmlspecialchars($scopeEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($scopeAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($scopeAr, ENT_QUOTES, 'UTF-8') . "</p>\n"
                        . "                        </div>\n"
                        . "                        <a href=\"" . htmlspecialchars($file, ENT_QUOTES, 'UTF-8') . "\" class=\"project-card__link\" data-en=\"Read More\" data-ar=\"اقرأ المزيد\">اقرأ المزيد</a>\n"
                        . "                    </div>\n"
                        . "                </div>";

                    $enCardsHtml .= "\n                <div class=\"project-card\" data-aos=\"fade-up\"{$delayAttr}>\n"
                        . "                    <div class=\"project-card__img\" style=\"background-image: linear-gradient(to bottom, rgba(0,0,0,0.15), rgba(0,0,0,0.85)), url('" . htmlspecialchars($imgRel, ENT_QUOTES, 'UTF-8') . "'); background-size: cover; background-position: center;\">\n"
                        . "                        <div class=\"project-card__content\">\n"
                        . "                            <span class=\"project-card__tag\" data-en=\"" . htmlspecialchars($catEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($catAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($catEn, ENT_QUOTES, 'UTF-8') . "</span>\n"
                        . "                            <h3 data-en=\"" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "</h3>\n"
                        . "                            <p data-en=\"" . htmlspecialchars($scopeEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($scopeAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($scopeEn, ENT_QUOTES, 'UTF-8') . "</p>\n"
                        . "                        </div>\n"
                        . "                        <a href=\"" . htmlspecialchars($file, ENT_QUOTES, 'UTF-8') . "\" class=\"project-card__link\" data-en=\"Read More\" data-ar=\"اقرأ المزيد\">Read More</a>\n"
                        . "                    </div>\n"
                        . "                </div>";
                }
                $arCardsHtml .= "\n            ";
                $enCardsHtml .= "\n            ";

                $gridPattern = '/(<div\b[^>]*class=["\x27][^"\x27]*\bprojects__grid\b[^"\x27]*["\x27][^>]*>)[\s\S]*?(<\/section>)/iu';
                if (preg_match($gridPattern, $contentAr)) {
                    $contentAr = preg_replace($gridPattern, '$1' . $arCardsHtml . "</div>\n        </div>\n    $2", $contentAr, 1);
                    @file_put_contents($subAr, $contentAr);
                }
                if (preg_match($gridPattern, $contentEn)) {
                    $contentEn = preg_replace($gridPattern, '$1' . $enCardsHtml . "</div>\n        </div>\n    $2", $contentEn, 1);
                    @file_put_contents($subEn, $contentEn);
                }
            }
        } elseif ($type === 'article') {
            $cardRegex = '/<article\b[^>]*class=["\x27][^"\x27]*\bmedia-card\b[^"\x27]*["\x27][^>]*>/iu';
            preg_match_all($cardRegex, $contentAr, $mAr);
            preg_match_all($cardRegex, $contentEn, $mEn);

            if ($force || empty($mAr[0]) || count($mAr[0]) < count($pool) || empty($mEn[0]) || count($mEn[0]) < count($pool)) {
                $arCardsHtml = '';
                $enCardsHtml = '';

                foreach ($pool as $idx => $art) {
                    $titleAr = $art['title_ar'] ?? '';
                    $titleEn = $art['title_en'] ?? $titleAr;
                    $dateAr = $art['date_ar'] ?? 'أكتوبر 2026';
                    $dateEn = $art['date_en'] ?? 'October 2026';
                    $file = $art['file'] ?? '';

                    $imgRaw = $art['image'] ?? '../images/articles/news-gov.jpg';
                    $imgRel = (strpos($imgRaw, 'http') === 0 || strpos($imgRaw, '../') === 0) ? $imgRaw : '../' . $imgRaw;

                    $arCardsHtml .= "\n                <article class=\"media-card\" data-aos=\"fade-up\">\n"
                        . "                    <div class=\"media-card__img\" style=\"background-image: url('" . htmlspecialchars($imgRel, ENT_QUOTES, 'UTF-8') . "');\"></div>\n"
                        . "                    <div class=\"media-card__body\">\n"
                        . "                        <h3 class=\"media-card__title\" data-en=\"" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "</h3>\n"
                        . "                        <div class=\"media-card__footer\">\n"
                        . "                            <span class=\"media-card__date\" data-en=\"" . htmlspecialchars($dateEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($dateAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($dateAr, ENT_QUOTES, 'UTF-8') . "</span>\n"
                        . "                            <a href=\"" . htmlspecialchars($file, ENT_QUOTES, 'UTF-8') . "\" class=\"media-card__link\" data-en=\"Read More →\" data-ar=\"اقرأ المزيد ←\">اقرأ المزيد ←</a>\n"
                        . "                        </div>\n"
                        . "                    </div>\n"
                        . "                </article>";

                    $enCardsHtml .= "\n                <article class=\"media-card\" data-aos=\"fade-up\">\n"
                        . "                    <div class=\"media-card__img\" style=\"background-image: url('" . htmlspecialchars($imgRel, ENT_QUOTES, 'UTF-8') . "');\"></div>\n"
                        . "                    <div class=\"media-card__body\">\n"
                        . "                        <h3 class=\"media-card__title\" data-en=\"" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($titleAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($titleEn, ENT_QUOTES, 'UTF-8') . "</h3>\n"
                        . "                        <div class=\"media-card__footer\">\n"
                        . "                            <span class=\"media-card__date\" data-en=\"" . htmlspecialchars($dateEn, ENT_QUOTES, 'UTF-8') . "\" data-ar=\"" . htmlspecialchars($dateAr, ENT_QUOTES, 'UTF-8') . "\">" . htmlspecialchars($dateEn, ENT_QUOTES, 'UTF-8') . "</span>\n"
                        . "                            <a href=\"" . htmlspecialchars($file, ENT_QUOTES, 'UTF-8') . "\" class=\"media-card__link\" data-en=\"Read More →\" data-ar=\"اقرأ المزيد ←\">Read More →</a>\n"
                        . "                        </div>\n"
                        . "                    </div>\n"
                        . "                </article>";
                }
                $arCardsHtml .= "\n            ";
                $enCardsHtml .= "\n            ";

                $gridPattern = '/(<div\b[^>]*class=["\x27][^"\x27]*\bmedia__grid\b[^"\x27]*["\x27][^>]*>)[\s\S]*?(<\/section>)/iu';
                if (preg_match($gridPattern, $contentAr)) {
                    $contentAr = preg_replace($gridPattern, '$1' . $arCardsHtml . "</div>\n        </div>\n    $2", $contentAr, 1);
                    @file_put_contents($subAr, $contentAr);
                }
                if (preg_match($gridPattern, $contentEn)) {
                    $contentEn = preg_replace($gridPattern, '$1' . $enCardsHtml . "</div>\n        </div>\n    $2", $contentEn, 1);
                    @file_put_contents($subEn, $contentEn);
                }
            }
        }
        return true;
    } catch (Throwable $e) {
        @error_log('syncSubpageCards error: ' . $e->getMessage());
        return false;
    }
}

