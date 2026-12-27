<?php
ob_start();
ini_set('display_errors', '1');
// Deploy Sync: 2026-10-30 08:58
ini_set('display_startup_errors', '1');
error_reporting(E_ALL & ~E_NOTICE & ~E_DEPRECATED);

register_shutdown_function(function() {
    $err = error_get_last();
    if ($err && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR])) {
        while (ob_get_level()) { @ob_end_clean(); }
        echo "<!DOCTYPE html><html lang='ar' dir='rtl'><head><meta charset='UTF-8'><title>خطأ في لوحة التحكم</title>";
        echo "<style>body{background:#0b0f19;color:#e2e8f0;font-family:'Tajawal',sans-serif;padding:40px;text-align:center;}";
        echo ".err-card{max-width:650px;margin:40px auto;background:#162436;border:1px solid #ef4444;border-radius:12px;padding:30px;box-shadow:0 8px 30px rgba(0,0,0,0.5);}";
        echo "h2{color:#f87171;margin-bottom:15px;} p{color:#94a3b8;line-height:1.6;} code{background:#0b0f19;color:#c8a45a;padding:4px 8px;border-radius:4px;display:block;margin:12px 0;word-break:break-all;text-align:left;direction:ltr;}</style></head><body>";
        echo "<div class='err-card'><h2>⚠️ تنبيه من لوحة التحكم</h2>";
        echo "<p>حدث خطأ أثناء تحميل لوحة التحكم:</p>";
        echo "<code>" . htmlspecialchars($err['message']) . "</code>";
        echo "<p style='margin-top:16px;font-size:0.85rem;'>الملف: " . htmlspecialchars(basename($err['file'])) . " | السطر: " . $err['line'] . "</p>";
        echo "<a href='index.php' style='display:inline-block;margin-top:20px;padding:10px 24px;background:#c8a45a;color:#121824;font-weight:700;text-decoration:none;border-radius:6px;'>إعادة المحاولة</a>";
        echo "</div></body></html>";
    }
});

require_once __DIR__ . '/config.php';

// Handle Manual Resync
if (isset($_GET['action']) && $_GET['action'] === 'resync') {
    if (isAuthenticated()) {
        try {
            $data = loadContentData();
            if (!empty($data['articles'])) {
                syncHomepageCards('article', $data['articles']);
                syncSubpageCards('article', $data['articles'], true);
            }
            if (!empty($data['projects'])) {
                syncHomepageCards('project', $data['projects']);
                syncSubpageCards('project', $data['projects'], true);
            }
            header('Location: index.php?success=' . urlencode('resynced'));
            exit;
        } catch (Throwable $e) {}
    }
    header('Location: index.php');
    exit;
}

// Handle Logout
if (isset($_GET['action']) && $_GET['action'] === 'logout') {
    $_SESSION['alhumam_admin_logged'] = false;
    session_destroy();
    header('Location: index.php');
    exit;
}

// Handle Login
$login_error = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['login_password'])) {
    if (empty(ADMIN_PASSWORD_HASH)) {
        $login_error = 'لم يتم إعداد كلمة المرور على الخادم بعد (يرجى ضبط ADMIN_PASSWORD_HASH أو ملف admin/secret.php).';
    } elseif (verifyAdminPassword($_POST['login_password'])) {
        @session_regenerate_id(true);
        $_SESSION['alhumam_admin_logged'] = true;
        header('Location: index.php');
        exit;
    } else {
        $login_error = 'كلمة المرور غير صحيحة، يرجى المحاولة مرة أخرى.';
    }
}

$arMonthsList = [1 => 'يناير', 2 => 'فبراير', 3 => 'مارس', 4 => 'أبريل', 5 => 'مايو', 6 => 'يونيو', 7 => 'يوليو', 8 => 'أغسطس', 9 => 'سبتمبر', 10 => 'أكتوبر', 11 => 'نوفمبر', 12 => 'ديسمبر'];
$default_date_ar = ($arMonthsList[(int)date('n')] ?? 'أكتوبر') . ' ' . date('Y');
$default_date_en = date('F Y');

$is_logged = isAuthenticated();

$data = ['articles' => [], 'projects' => []];
if ($is_logged) {
    try {
        $data = loadContentData();
    } catch (Throwable $e) {
        @error_log('loadContentData failed: ' . $e->getMessage());
    }
}

// Handle Edit Mode
$edit_id = trim($_GET['edit_id'] ?? '');
$edit_type = trim($_GET['type'] ?? 'article');
$edit_item = null;

if ($is_logged && !empty($edit_id)) {
    $targetCollection = $edit_type === 'project' ? 'projects' : 'articles';
    $editIdBase = strtolower(pathinfo($edit_id, PATHINFO_FILENAME));
    foreach (($data[$targetCollection] ?? []) as $item) {
        $itemId = strtolower($item['id'] ?? '');
        $itemFile = strtolower(pathinfo($item['file'] ?? '', PATHINFO_FILENAME));
        if ($itemId === strtolower($edit_id) || $itemId === $editIdBase || $itemFile === $editIdBase) {
            $edit_item = $item;
            break;
        }
    }
}
$is_editing = !empty($edit_item);

if ($is_editing) {
    try {
        $itemFile = $edit_item['file'] ?? ($edit_id . '.html');
        if (empty($edit_item['content_ar'])) {
            $edit_item['content_ar'] = extractHtmlArticleContent(PAGES_DIR . '/' . $itemFile);
        }
        if (empty($edit_item['content_en'])) {
            $edit_item['content_en'] = extractHtmlArticleContent(EN_DIR . '/' . $itemFile);
        }
        if (empty($edit_item['gallery'])) {
            $arPath = PAGES_DIR . '/' . $itemFile;
            if (file_exists($arPath)) {
                $arHtml = @file_get_contents($arPath);
                if ($arHtml) {
                    if (preg_match('/<div\b[^>]*class=["\'][^"\']*gallery-(?:section|slider-wrapper|slider|grid)[^"\']*["\'][\s\S]*?<\/div>\s*<\/div>\s*<\/div>/i', $arHtml, $gSec)) {
                        if (preg_match_all('/<img\b[^>]*src=["\']([^"\']+)["\']/i', $gSec[0], $gm)) {
                            $edit_item['gallery'] = array_values(array_unique($gm[1]));
                        }
                    } elseif (preg_match_all('/<div\b[^>]*class=["\'][^"\']*gallery-(?:slide|item)[^"\']*["\'][^>]*>\s*<img\b[^>]*src=["\']([^"\']+)["\']/i', $arHtml, $gm)) {
                        $edit_item['gallery'] = array_values(array_unique($gm[1]));
                    }
                }
            }
        }
    } catch (Throwable $e) {
        @error_log('Edit load error: ' . $e->getMessage());
    }
}
?>
<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>لوحة إدارة ونشر المحتوى ثنائي اللغة | شركة الهمام المتقدمة</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Tajawal:wght@400;500;700;800&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="style.css">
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

<?php if (!$is_logged): ?>
    <!-- ================= LOGIN SCREEN ================= -->
    <div class="auth-wrapper">
        <div class="auth-card">
            <div style="margin-bottom: 20px;">
                <span class="brand-badge">AL HUMAM ADVANCED</span>
            </div>
            <h2>لوحة إدارة المحتوى ثنائي اللغة</h2>
            <p>سجّل الدخول لإضافة، تعديل، وحذف المقالات والمشاريع لكافة الصفحات</p>

            <?php if (!empty($login_error)): ?>
                <div class="alert alert-error"><?= htmlspecialchars($login_error) ?></div>
            <?php endif; ?>

            <form method="POST" action="index.php">
                <div class="form-group" style="text-align: right; margin-bottom: 20px;">
                    <label for="pwd">كلمة مرور الإدارة:</label>
                    <input type="password" id="pwd" name="login_password" placeholder="أدخل كلمة المرور" required autofocus>
                    <small style="color: #6c757d; font-size: 0.78rem; margin-top: 4px;">كلمة المرور الافتراضية: <code>alhumam2026</code></small>
                </div>
                <button type="submit" class="btn-primary" style="width: 100%; justify-content: center;">تسجيل الدخول</button>
            </form>
        </div>
    </div>
<?php else: ?>
    <!-- ================= DASHBOARD ================= -->
    <header class="admin-header">
        <div class="admin-brand">
            <span class="brand-badge">AL HUMAM</span>
            <span class="brand-title">لوحة نشر وإدارة المقالات والمشاريع (ثنائي اللغة العربي & الإنجليزي)</span>
        </div>
        <div class="admin-nav">
            <a href="index.php?action=resync" class="btn-resync" style="background:#c8a45a;color:#121824;padding:8px 16px;border-radius:6px;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;gap:6px;box-shadow:0 2px 8px rgba(200,164,90,0.3);">🔄 مزامنة وإصلاح كافة الصفحات فورياً</a>
            <a href="../index.html" target="_blank" class="btn-view-site">زيارة الموقع ↗</a>
            <a href="index.php?action=logout" class="btn-logout">تسجيل الخروج</a>
        </div>
    </header>

    <div class="container">
        <!-- System Alerts -->
        <?php if (isset($_GET['success'])): ?>
            <?php $sc = $_GET['success']; ?>
            <div class="alert alert-success">
                <?php if ($sc === 'published'): ?>
                    ✅ <strong>تم بنجاح!</strong> تم نشر <?= ($_GET['type'] ?? '') === 'project' ? 'المشروع' : 'المقال' ?> وتوليد نسختي العربي والإنجليزية وتحديث كافة الصفحات (الرئيسية والفرعية) وتحديث خريطة الموقع sitemap.xml فورياً.
                    <?php if (!empty($_GET['file'])): ?>
                        <div style="margin-top: 8px;">
                            <a href="../pages/<?= htmlspecialchars($_GET['file']) ?>" target="_blank" style="color: #fff; text-decoration: underline; margin-left: 14px; font-weight: bold;">معاينة النسخة العربية 🇸🇦 ↗</a>
                            <a href="../en/<?= htmlspecialchars($_GET['file']) ?>" target="_blank" style="color: #2dd4bf; text-decoration: underline; font-weight: bold;">معاينة النسخة الإنجليزية 🇬🇧 ↗</a>
                        </div>
                    <?php endif; ?>
                <?php elseif ($sc === 'updated'): ?>
                    ✅ <strong>تم حفظ التعديلات!</strong> تم تحديث المحتوى باللغتين وتعديل البطاقات في كافة الصفحات وتحديث خريطة الموقع sitemap.xml.
                    <?php if (!empty($_GET['file'])): ?>
                        <div style="margin-top: 8px;">
                            <a href="../pages/<?= htmlspecialchars($_GET['file']) ?>" target="_blank" style="color: #fff; text-decoration: underline; margin-left: 14px; font-weight: bold;">معاينة النسخة العربية 🇸🇦 ↗</a>
                            <a href="../en/<?= htmlspecialchars($_GET['file']) ?>" target="_blank" style="color: #2dd4bf; text-decoration: underline; font-weight: bold;">معاينة النسخة الإنجليزية 🇬🇧 ↗</a>
                        </div>
                    <?php endif; ?>
                <?php elseif ($sc === 'resynced'): ?>
                    🔄 <strong>تمت المزامنة بنجاح!</strong> تم فحص وتحديث وتوليد كافة بطاقات المشاريع والمقالات باللغتين العربية والإنجليزية في الصفحة الرئيسية والصفحات الفرعية وخريطة الموقع فورياً.
                <?php elseif ($sc === 'deleted'): ?>
                    🗑️ <strong>تم الحذف بنجاح!</strong> تم حذف الملفات العربية والإنجليزية وإزالة البطاقات من كافة الصفحات (الرئيسية والفرعية) وتحديث خريطة الموقع.
                <?php endif; ?>
            </div>
        <?php endif; ?>

        <?php if (isset($_GET['error'])): ?>
            <div class="alert alert-error">
                ❌ خطأ: <?= htmlspecialchars($_GET['error']) ?>
            </div>
        <?php endif; ?>

        <!-- Tabs Navigation -->
        <div class="tabs">
            <button class="tab-btn <?= (!$is_editing || $edit_type === 'article') ? 'active' : '' ?>" onclick="switchTab('media', this)">📰 المركز الإعلامي (المقالات والأخبار)</button>
            <button class="tab-btn <?= ($is_editing && $edit_type === 'project') ? 'active' : '' ?>" onclick="switchTab('projects', this)">🏗️ مشاريعنا (سجل المشاريع المميزة)</button>
        </div>

        <!-- ================= TAB 1: MEDIA ARTICLES ================= -->
        <div id="tab-media" class="tab-content" style="<?= ($is_editing && $edit_type === 'project') ? 'display: none;' : '' ?>">
            <div class="admin-card">
                <?php if ($is_editing && $edit_type === 'article'): ?>
                    <div class="edit-banner">
                        <span>✏️ <strong>أنت الآن في وضع التعديل:</strong> جارٍ تعديل المقال "<?= htmlspecialchars($edit_item['title_ar'] ?? '') ?>"</span>
                        <a href="index.php" class="btn-cancel-edit" style="padding: 4px 12px; font-size: 0.85rem;">إلغاء التعديل ✕</a>
                    </div>
                <?php endif; ?>

                <h3 class="admin-card__title">
                    <?= ($is_editing && $edit_type === 'article') ? '✏️ تعديل المقال الإخباري (ثنائي اللغة)' : '✍️ إضافة مقال إخباري جديد (تحديث متزامن لكافة الصفحات)' ?>
                </h3>
                <form action="publish.php" method="POST" enctype="multipart/form-data">
                    <input type="hidden" name="type" value="article">
                    <?php if ($is_editing && $edit_type === 'article'): ?>
                        <input type="hidden" name="edit_id" value="<?= htmlspecialchars($edit_item['id']) ?>">
                    <input type="hidden" name="existing_file" value="<?= htmlspecialchars($edit_item['file'] ?? '') ?>">
                    <?php endif; ?>

                    <!-- Shared Featured Image -->
                    <div class="form-group full-width" style="margin-bottom: 20px;">
                        <label>الصورة البارزة للمقال (تظهر في البطاقات بكافة الصفحات ورأس المقال)</label>
                        <div class="file-upload-box" onclick="document.getElementById('articleImgInput').click()">
                            <span>📁 اضغط هنا لاختيار صورة من جهازك (JPG, PNG, WEBP, AVIF)</span>
                            <input type="file" id="articleImgInput" name="image" accept="image/*" style="display:none;" onchange="previewImage(this, 'articlePreview')">
                        </div>
                        <?php $artImg = $edit_item['image'] ?? ''; ?>
                        <img id="articlePreview" class="image-preview" src="<?= htmlspecialchars($artImg) ?>" style="<?= !empty($artImg) ? 'display:block;' : '' ?>" alt="معاينة الصورة">
                        <div style="margin-top: 8px;">
                            <input type="url" name="image_url" value="<?= (!empty($artImg) && strpos($artImg, 'http') === 0) ? htmlspecialchars($artImg) : '' ?>" placeholder="أو ضع رابط صورة مباشر من الإنترنت (اختياري)">
                        </div>
                    </div>

                    <!-- Panel 1: Arabic Content -->
                    <div class="lang-panel">
                        <div class="lang-panel__title">
                            <span>🇸🇦</span>
                            <strong>المحتوى باللغة العربية (يُعرض للمتصفح العربي وفي صفحة pages/ والرئيسية)</strong>
                        </div>
                        <div class="form-grid">
                            <div class="form-group full-width">
                                <label>عنوان المقال بالعربية *</label>
                                <input type="text" name="title_ar" value="<?= htmlspecialchars($edit_item['title_ar'] ?? '') ?>" placeholder="مثال: توقيع عقد تنفيذ مشروع المجمع الإداري الجديد" required>
                            </div>
                            <div class="form-group">
                                <label>تصنيف المقال بالعربية</label>
                                <?php $currCatAr = $edit_item['category_ar'] ?? ($edit_item['category'] ?? 'مشاريع حكومية'); ?>
                                <select name="category_ar">
                                    <option value="مشاريع حكومية" <?= $currCatAr === 'مشاريع حكومية' ? 'selected' : '' ?>>مشاريع حكومية</option>
                                    <option value="أخبار هندسية" <?= $currCatAr === 'أخبار هندسية' ? 'selected' : '' ?>>أخبار هندسية</option>
                                    <option value="استدامة وإنشاء أخضر" <?= $currCatAr === 'استدامة وإنشاء أخضر' ? 'selected' : '' ?>>استدامة وإنشاء أخضر</option>
                                    <option value="سلامة مهنية" <?= $currCatAr === 'سلامة مهنية' ? 'selected' : '' ?>>سلامة مهنية</option>
                                    <option value="بنية تحتية" <?= $currCatAr === 'بنية تحتية' ? 'selected' : '' ?>>بنية تحتية</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                                    <label style="margin: 0;">تاريخ النشر بالعربية *</label>
                                    <span style="font-size: 0.8rem; color: #c8a45a; font-weight: 600;">📅 روزنامة التقويم</span>
                                </div>
                                <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                                    <input type="text" id="date_ar_media" name="date_ar" value="<?= htmlspecialchars($edit_item['date_ar'] ?? $default_date_ar) ?>" placeholder="<?= $default_date_ar ?>" style="flex: 1; min-width: 140px;" title="يمكنك التعديل اليدوي أو الاختيار من الروزنامة المجاورة">
                                    <input type="date" id="calendar_media" value="<?= date('Y-m-d') ?>" onchange="syncFromCalendar(this, 'date_ar_media', 'date_en_media', 'calendar_en_media')" style="padding: 7px 10px; cursor: pointer; background: #162436; border: 1px solid #c8a45a; border-radius: 6px; color: #c8a45a; font-family: inherit;" title="انقر هنا لفتح الروزنامة واختيار تاريخ مخصص 📅">
                                    <button type="button" onclick="resetToToday(['calendar_media','calendar_en_media'], 'date_ar_media', 'date_en_media')" style="background: rgba(200,164,90,0.15); border: 1px solid rgba(200,164,90,0.4); color: #c8a45a; border-radius: 6px; padding: 0 12px; height: 38px; cursor: pointer; font-size: 0.8rem; font-weight: 600; white-space: nowrap;" title="إعادة تعيين إلى تاريخ اليوم">اليوم 📅</button>
                                </div>
                                <small style="color: #94a3b8; font-size: 0.75rem; display: block; margin-top: 4px;">يبقى بتاريخ اليوم تلقائياً، أو انقر على الروزنامة 📅 لتغييره متزامناً باللغتين.</small>
                            </div>
                            <div class="form-group full-width">
                                <label>المصدر / الكاتب بالعربية</label>
                                <input type="text" name="author_ar" value="<?= htmlspecialchars($edit_item['author_ar'] ?? 'المكتب الإعلامي لشركة الهمام المتقدمة') ?>">
                            </div>
                            <div class="form-group full-width">
                                <label>نبذة مختصرة بالعربية (تظهر في البطاقات ومحركات البحث) *</label>
                                <textarea name="excerpt_ar" placeholder="اكتب ملخصاً في سطرين عن موضوع المقال..." style="min-height: 80px;" required><?= htmlspecialchars($edit_item['excerpt_ar'] ?? ($edit_item['excerpt'] ?? '')) ?></textarea>
                            </div>
                            <div class="form-group full-width">
                                <label>نص وتفاصيل المقال الكاملة بالعربية (يدعم التنسيق والعناوين والألوان) *</label>
                                <div class="formatting-toolbar">
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_media', '<h2>', '</h2>', 'عنوان رئيسي كبير')" title="عنوان رئيسي (H2)">H2 رئيسي</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_media', '<h3>', '</h3>', 'عنوان فرعي بحد ذهبي')" title="عنوان فرعي بحد ذهبي (H3)">H3 فرعي</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_media', '<strong>', '</strong>', 'نص عريض')" title="تسميك الخط (Bold)"><strong>B عريض</strong></button>
                                        <button type="button" class="toolbar-btn toolbar-btn--gold" onclick="insertGold('content_ar_media', 'نص باللون الذهبي')" title="تلوين النص باللون الذهبي">⭐ ذهبي</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--link" onclick="insertLink('content_ar_media')" title="إدراج رابط تشعبي (Hyperlink)">🔗 رابط</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--img" onclick="insertImageToContent('content_ar_media')" title="إدراج صورة من جهازك داخل نص المقال">🖼️ صورة بالمقال</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_media', '<ul>\n  <li>', '</li>\n  <li>عنصر ثانٍ</li>\n</ul>', 'عنصر أول')" title="قائمة نقطية">📋 قائمة</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_media', '<blockquote>', '</blockquote>', 'اقتباس أو فقرة مميزة')" title="اقتباس أو تمييز فقرة">❝ اقتباس</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_media', '<p>', '</p>', 'فقرة جديدة')" title="فقرة جديدة">¶ فقرة</button>
                                    </div>
                                    <span class="toolbar-hint">💡 حدد النص ثم اضغط الزر لتنسيقه، أو اضغط لإدراج القالب</span>
                                </div>
                                <textarea id="content_ar_media" class="has-toolbar" name="content_ar" placeholder="اكتب محتوى المقال الكامل هنا. يمكنك استخدام أزرار التنسيق أعلاه لتسميك العناوين وتغيير لونها..." style="min-height: 180px;" required><?= htmlspecialchars($edit_item['content_ar'] ?? ($edit_item['content'] ?? '')) ?></textarea>
                            </div>
                        </div>
                    </div>

                    <!-- Panel 2: English Content -->
                    <div class="lang-panel lang-panel--en" dir="ltr">
                        <div class="lang-panel__title">
                            <span>🇬🇧</span>
                            <strong>المحتوى باللغة الإنجليزية (English Content for en/ Pages & English Homepage)</strong>
                        </div>
                        <div class="form-grid">
                            <div class="form-group full-width">
                                <label>العنوان بالإنجليزية (English Title) *</label>
                                <input type="text" name="title_en" value="<?= htmlspecialchars($edit_item['title_en'] ?? '') ?>" placeholder="e.g. Al Humam Signs Major Project Contract" required>
                            </div>
                            <div class="form-group">
                                <label>التصنيف بالإنجليزية (English Category)</label>
                                <?php $currCatEn = $edit_item['category_en'] ?? 'Government Projects'; ?>
                                <select name="category_en">
                                    <option value="Government Projects" <?= $currCatEn === 'Government Projects' ? 'selected' : '' ?>>Government Projects</option>
                                    <option value="Engineering News" <?= $currCatEn === 'Engineering News' ? 'selected' : '' ?>>Engineering News</option>
                                    <option value="Sustainability & Green" <?= $currCatEn === 'Sustainability & Green' ? 'selected' : '' ?>>Sustainability & Green</option>
                                    <option value="Safety & HSE" <?= $currCatEn === 'Safety & HSE' ? 'selected' : '' ?>>Safety & HSE</option>
                                    <option value="Infrastructure" <?= $currCatEn === 'Infrastructure' ? 'selected' : '' ?>>Infrastructure</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                                    <label style="margin: 0;">تاريخ النشر بالإنجليزية (Publication Date) *</label>
                                    <span style="font-size: 0.8rem; color: #c8a45a; font-weight: 600;">📅 Calendar Picker</span>
                                </div>
                                <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                                    <input type="text" id="date_en_media" name="date_en" value="<?= htmlspecialchars($edit_item['date_en'] ?? $default_date_en) ?>" placeholder="<?= $default_date_en ?>" style="flex: 1; min-width: 140px;" title="Auto-filled from calendar or can be edited manually">
                                    <input type="date" id="calendar_en_media" value="<?= date('Y-m-d') ?>" onchange="syncFromCalendar(this, 'date_ar_media', 'date_en_media', 'calendar_media')" style="padding: 7px 10px; cursor: pointer; background: #162436; border: 1px solid #c8a45a; border-radius: 6px; color: #c8a45a; font-family: inherit;" title="Click to pick a custom date from calendar 📅">
                                    <button type="button" onclick="resetToToday(['calendar_media','calendar_en_media'], 'date_ar_media', 'date_en_media')" style="background: rgba(200,164,90,0.15); border: 1px solid rgba(200,164,90,0.4); color: #c8a45a; border-radius: 6px; padding: 0 12px; height: 38px; cursor: pointer; font-size: 0.8rem; font-weight: 600; white-space: nowrap;" title="Reset to today's date">Today 📅</button>
                                </div>
                                <small style="color: #94a3b8; font-size: 0.75rem; display: block; margin-top: 4px;">Synchronized automatically with Arabic date. Click 📅 to pick any date.</small>
                            </div>
                            <div class="form-group full-width">
                                <label>المصدر / الكاتب بالإنجليزية (English Author)</label>
                                <input type="text" name="author_en" value="<?= htmlspecialchars($edit_item['author_en'] ?? 'Al Humam Press Office') ?>">
                            </div>
                            <div class="form-group full-width">
                                <label>نبذة مختصرة بالإنجليزية (English Short Excerpt)</label>
                                <textarea name="excerpt_en" placeholder="Short 2-line summary for cards and search engines..." style="min-height: 80px;"><?= htmlspecialchars($edit_item['excerpt_en'] ?? '') ?></textarea>
                            </div>
                            <div class="form-group full-width">
                                <label>نص وتفاصيل المقال الكاملة بالإنجليزية (Full English Article with formatting)</label>
                                <div class="formatting-toolbar">
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_media', '<h2>', '</h2>', 'Main Section Heading')" title="Main Heading (H2)">H2</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_media', '<h3>', '</h3>', 'Subheading with Gold Border')" title="Subheading (H3)">H3</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_media', '<strong>', '</strong>', 'Bold text')" title="Bold text"><strong>B Bold</strong></button>
                                        <button type="button" class="toolbar-btn toolbar-btn--gold" onclick="insertGold('content_en_media', 'Golden accent text')" title="Highlight with gold color">⭐ Gold</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--link" onclick="insertLink('content_en_media')" title="Insert Hyperlink">🔗 Link</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--img" onclick="insertImageToContent('content_en_media')" title="Insert Image from Device inside Article">🖼️ Image</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_media', '<ul>\n  <li>', '</li>\n  <li>Second item</li>\n</ul>', 'First item')" title="Bullet list">📋 List</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_media', '<blockquote>', '</blockquote>', 'Featured quote or note')" title="Blockquote">❝ Quote</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_media', '<p>', '</p>', 'Paragraph text')" title="Paragraph">¶ Paragraph</button>
                                    </div>
                                    <span class="toolbar-hint">💡 Select text then click to format, or click to insert template</span>
                                </div>
                                <textarea id="content_en_media" class="has-toolbar" name="content_en" placeholder="Full English article text. You can use the formatting toolbar above..." style="min-height: 180px;"><?= htmlspecialchars($edit_item['content_en'] ?? '') ?></textarea>
                            </div>
                        </div>
                    </div>

                    <div style="display:flex; align-items:center; margin-top: 15px;">
                        <button type="submit" class="btn-primary">
                            <?= ($is_editing && $edit_type === 'article') ? '💾 حفظ التعديلات وتحديث كافة الصفحات وSitemap' : '🚀 نشر المقال باللغتين وتحديث كافة الصفحات وSitemap' ?>
                        </button>
                        <?php if ($is_editing && $edit_type === 'article'): ?>
                            <a href="index.php" class="btn-cancel-edit">إلغاء التعديل</a>
                        <?php endif; ?>
                    </div>
                </form>
            </div>

            <!-- Existing Articles -->
            <div class="admin-card">
                <h3 class="admin-card__title">📚 المقالات المنشورة حالياً (<?= count($data['articles'] ?? []) ?>)</h3>
                <div style="overflow-x: auto;">
                    <table class="content-table">
                        <thead>
                            <tr>
                                <th>الصورة</th>
                                <th>العنوان بالعربية</th>
                                <th>Title in English</th>
                                <th>التاريخ</th>
                                <th style="text-align: center;">الإجراءات المتاحة</th>
                            </tr>
                        </thead>
                        <tbody>
                            <?php foreach (($data['articles'] ?? []) as $art): ?>
                            <tr>
                                <td>
                                    <?php if (!empty($art['image'])): ?>
                                        <img src="<?= htmlspecialchars($art['image']) ?>" class="table-thumb" alt="thumb">
                                    <?php endif; ?>
                                </td>
                                <td><strong><?= htmlspecialchars($art['title_ar'] ?? '') ?></strong></td>
                                <td><span style="color: #9e9ea7;"><?= htmlspecialchars($art['title_en'] ?? '') ?></span></td>
                                <td><?= htmlspecialchars($art['date_ar'] ?? '') ?></td>
                                <td>
                                    <div class="actions-cell">
                                        <a href="../pages/<?= htmlspecialchars($art['file'] ?? '') ?>" target="_blank" class="btn-action btn-view-ar" title="معاينة الصفحة العربية">عربي 🇸🇦</a>
                                        <a href="../en/<?= htmlspecialchars($art['file'] ?? '') ?>" target="_blank" class="btn-action btn-view-en" title="معاينة الصفحة الإنجليزية">EN 🇬🇧</a>
                                        <a href="index.php?edit_id=<?= urlencode($art['id']) ?>&type=article" class="btn-action btn-edit" title="تعديل المقال">تعديل ✏️</a>
                                        <a href="publish.php?action=delete&id=<?= urlencode($art['id']) ?>&file=<?= urlencode($art['file'] ?? '') ?>&type=article" class="btn-action btn-del" onclick="return confirm('هل أنت متأكد من حذف هذا المقال نهائياً من كافة الصفحات وخريطة الموقع؟')" title="حذف المقال">حذف 🗑️</a>
                                    </div>
                                </td>
                            </tr>
                            <?php endforeach; ?>
                        </tbody>
                    </table>
                </div>
            </div>
        </div>

        <!-- ================= TAB 2: PROJECTS ================= -->
        <div id="tab-projects" class="tab-content" style="<?= (!$is_editing || $edit_type !== 'project') ? 'display: none;' : '' ?>">
            <div class="admin-card">
                <?php if ($is_editing && $edit_type === 'project'): ?>
                    <div class="edit-banner">
                        <span>✏️ <strong>أنت الآن في وضع التعديل:</strong> جارٍ تعديل المشروع "<?= htmlspecialchars($edit_item['title_ar'] ?? '') ?>"</span>
                        <a href="index.php" class="btn-cancel-edit" style="padding: 4px 12px; font-size: 0.85rem;">إلغاء التعديل ✕</a>
                    </div>
                <?php endif; ?>

                <h3 class="admin-card__title">
                    <?= ($is_editing && $edit_type === 'project') ? '✏️ تعديل المشروع الإنشائي (ثنائي اللغة)' : '🏗️ إضافة مشروع جديد (تحديث متزامن لكافة الصفحات)' ?>
                </h3>
                <form action="publish.php" method="POST" enctype="multipart/form-data">
                    <input type="hidden" name="type" value="project">
                    <?php if ($is_editing && $edit_type === 'project'): ?>
                        <input type="hidden" name="edit_id" value="<?= htmlspecialchars($edit_item['id']) ?>">
                        <input type="hidden" name="existing_file" value="<?= htmlspecialchars($edit_item['file'] ?? '') ?>">
                    <?php endif; ?>

                    <!-- Shared Featured Image -->
                    <div class="form-group full-width" style="margin-bottom: 20px;">
                        <label>صورة المشروع الرئيسية (تظهر في البطاقات بكافة الصفحات ورأس المشروع)</label>
                        <div class="file-upload-box" onclick="document.getElementById('projImgInput').click()">
                            <span>📁 اضغط هنا لاختيار صورة من جهازك (JPG, PNG, WEBP, AVIF)</span>
                            <input type="file" id="projImgInput" name="image" accept="image/*" style="display:none;" onchange="previewImage(this, 'projPreview')">
                        </div>
                        <?php $projImg = $edit_item['image'] ?? ''; ?>
                        <img id="projPreview" class="image-preview" src="<?= htmlspecialchars($projImg) ?>" style="<?= !empty($projImg) ? 'display:block;' : '' ?>" alt="معاينة الصورة">
                        <div style="margin-top: 8px;">
                            <input type="url" name="image_url" value="<?= (!empty($projImg) && strpos($projImg, 'http') === 0) ? htmlspecialchars($projImg) : '' ?>" placeholder="أو ضع رابط صورة مباشر من الإنترنت (اختياري)">
                        </div>

                        <!-- Project Gallery Section -->
                        <div style="margin-top: 20px; padding: 18px; background: rgba(200, 164, 90, 0.06); border: 1.5px dashed rgba(200, 164, 90, 0.45); border-radius: 12px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
                                <label style="font-size: 1.02rem; color: #e6c875; font-weight: 700; margin: 0;">📸 معرض صور المشروع (Project Gallery):</label>
                                <button type="button" onclick="promptAddGalleryUrl()" style="background: rgba(200, 164, 90, 0.15); border: 1px solid rgba(200, 164, 90, 0.5); color: #e6c875; border-radius: 6px; padding: 5px 12px; font-size: 0.82rem; cursor: pointer; font-weight: 600;">➕ إضافة صورة عبر رابط URL</button>
                            </div>
                            <p style="font-size: 0.85rem; color: #cbd5e1; margin-bottom: 12px; line-height: 1.6;">تظهر هذه الصور في سلايدر معرض المشروع أسفل المقال مع عارض الصور المكبر (Lightbox). يمكنك حذف أي صورة (خصوصاً الصور الممسوحة أو التالفة) بالنقر على زر (✕ حذف) الأحمر، أو رفع صور إضافية جديدة:</p>
                            <div class="file-upload-box" onclick="document.getElementById('phpGalleryFiles').click()" style="padding: 14px; text-align: center; cursor: pointer; border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; background: rgba(255,255,255,0.03);">
                                <span style="font-weight: 600; color: #c8a45a;">📁 اضغط هنا لاختيار صور من جهازك (يمكنك اختيار عدة صور معاً)</span>
                                <input type="file" id="phpGalleryFiles" name="gallery_files[]" accept="image/*" multiple style="display:none;" onchange="handlePhpGallery(this)">
                            </div>
                            <div id="phpNewFilesPreview" style="margin-top: 8px; color: #4ade80; font-size: 0.85rem; font-weight: 600;"></div>
                            <input type="hidden" name="gallery_data" id="phpGalleryData" value="<?= htmlspecialchars(json_encode($edit_item['gallery'] ?? [])) ?>">
                            <div id="phpGalleryGrid" style="display: flex; flex-wrap: wrap; gap: 12px; margin-top: 14px;"></div>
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
                                <input type="text" name="title_ar" value="<?= htmlspecialchars($edit_item['title_ar'] ?? '') ?>" placeholder="مثال: مجمع المستودعات اللوجستية الحديث" required>
                            </div>
                            <div class="form-group">
                                <label>تصنيف المشروع بالعربية</label>
                                <?php $currProjCatAr = $edit_item['category_ar'] ?? ($edit_item['category'] ?? 'حكومي'); ?>
                                <select name="category_ar">
                                    <option value="حكومي" <?= $currProjCatAr === 'حكومي' ? 'selected' : '' ?>>حكومي</option>
                                    <option value="سكني" <?= $currProjCatAr === 'سكني' ? 'selected' : '' ?>>سكني</option>
                                    <option value="تجاري" <?= $currProjCatAr === 'تجاري' ? 'selected' : '' ?>>تجاري</option>
                                    <option value="صناعي" <?= $currProjCatAr === 'صناعي' ? 'selected' : '' ?>>صناعي</option>
                                    <option value="بنية تحتية" <?= $currProjCatAr === 'بنية تحتية' ? 'selected' : '' ?>>بنية تحتية</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label>المساحة أو نطاق العمل بالعربية</label>
                                <input type="text" name="scope_ar" value="<?= htmlspecialchars($edit_item['scope_ar'] ?? ($edit_item['scope'] ?? '')) ?>" placeholder="مثال: مساحة 30,000 متر مربع أو 500 وحدة">
                            </div>
                            <div class="form-group">
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                                    <label style="margin: 0;">تاريخ المشروع بالعربية</label>
                                    <span style="font-size: 0.8rem; color: #c8a45a; font-weight: 600;">📅 روزنامة التقويم</span>
                                </div>
                                <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                                    <input type="text" id="date_ar_proj" name="date_ar" value="<?= htmlspecialchars($edit_item['date_ar'] ?? $default_date_ar) ?>" placeholder="<?= $default_date_ar ?>" style="flex: 1; min-width: 140px;" title="يمكنك التعديل اليدوي أو الاختيار من الروزنامة المجاورة">
                                    <input type="date" id="calendar_proj" value="<?= date('Y-m-d') ?>" onchange="syncFromCalendar(this, 'date_ar_proj', 'date_en_proj', 'calendar_en_proj')" style="padding: 7px 10px; cursor: pointer; background: #162436; border: 1px solid #c8a45a; border-radius: 6px; color: #c8a45a; font-family: inherit;" title="انقر هنا لفتح الروزنامة واختيار تاريخ مخصص للمشروع 📅">
                                    <button type="button" onclick="resetToToday(['calendar_proj','calendar_en_proj'], 'date_ar_proj', 'date_en_proj')" style="background: rgba(200,164,90,0.15); border: 1px solid rgba(200,164,90,0.4); color: #c8a45a; border-radius: 6px; padding: 0 12px; height: 38px; cursor: pointer; font-size: 0.8rem; font-weight: 600; white-space: nowrap;" title="إعادة تعيين إلى تاريخ اليوم">اليوم 📅</button>
                                </div>
                                <small style="color: #94a3b8; font-size: 0.75rem; display: block; margin-top: 4px;">يبقى بتاريخ اليوم تلقائياً، أو انقر على الروزنامة 📅 لتغييره متزامناً باللغتين.</small>
                            </div>
                            <div class="form-group full-width">
                                <label>نبذة مختصرة بالعربية (تظهر في البطاقات ومحركات البحث) *</label>
                                <textarea name="excerpt_ar" placeholder="مجمع لوجستي بمواصفات تقنية متقدمة..." style="min-height: 80px;" required><?= htmlspecialchars($edit_item['excerpt_ar'] ?? ($edit_item['excerpt'] ?? '')) ?></textarea>
                            </div>
                            <div class="form-group full-width">
                                <label>تفاصيل المشروع الكاملة والمواصفات الفنية بالعربية (يدعم التنسيق والعناوين والألوان) *</label>
                                <div class="formatting-toolbar">
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_proj', '<h2>', '</h2>', 'عنوان رئيسي للمشروع')" title="عنوان رئيسي (H2)">H2 رئيسي</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_proj', '<h3>', '</h3>', 'مواصفة أو نطاق فرعي')" title="عنوان فرعي بحد ذهبي (H3)">H3 فرعي</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_proj', '<strong>', '</strong>', 'مواصفة تقنية بارزة')" title="تسميك الخط (Bold)"><strong>B عريض</strong></button>
                                        <button type="button" class="toolbar-btn toolbar-btn--gold" onclick="insertGold('content_ar_proj', 'نص باللون الذهبي')" title="تلوين النص باللون الذهبي">⭐ ذهبي</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--link" onclick="insertLink('content_ar_proj')" title="إدراج رابط تشعبي (Hyperlink)">🔗 رابط</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--img" onclick="insertImageToContent('content_ar_proj')" title="إدراج صورة من جهازك داخل نص المقال">🖼️ صورة بالمقال</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_proj', '<ul>\n  <li>', '</li>\n  <li>مواصفة ثانية</li>\n</ul>', 'مواصفة أولى')" title="قائمة نقطية">📋 قائمة</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_proj', '<blockquote>', '</blockquote>', 'نطاق الإنجاز المعتمد')" title="اقتباس أو تمييز">❝ اقتباس</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_ar_proj', '<p>', '</p>', 'فقرة وصفية')" title="فقرة جديدة">¶ فقرة</button>
                                    </div>
                                    <span class="toolbar-hint">💡 حدد النص ثم اضغط الزر لتنسيقه، أو اضغط لإدراج القالب</span>
                                </div>
                                <textarea id="content_ar_proj" class="has-toolbar" name="content_ar" placeholder="اكتب تفاصيل تنفيذ المشروع والمواصفات الهندسية مع التنسيق والعناوين..." style="min-height: 180px;" required><?= htmlspecialchars($edit_item['content_ar'] ?? ($edit_item['content'] ?? '')) ?></textarea>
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
                                <input type="text" name="title_en" value="<?= htmlspecialchars($edit_item['title_en'] ?? '') ?>" placeholder="e.g. Modern Logistics Warehouse Park" required>
                            </div>
                            <div class="form-group">
                                <label>تصنيف المشروع بالإنجليزية (English Category)</label>
                                <?php $currProjCatEn = $edit_item['category_en'] ?? 'Government'; ?>
                                <select name="category_en">
                                    <option value="Government" <?= $currProjCatEn === 'Government' ? 'selected' : '' ?>>Government</option>
                                    <option value="Residential" <?= $currProjCatEn === 'Residential' ? 'selected' : '' ?>>Residential</option>
                                    <option value="Commercial" <?= $currProjCatEn === 'Commercial' ? 'selected' : '' ?>>Commercial</option>
                                    <option value="Industrial" <?= $currProjCatEn === 'Industrial' ? 'selected' : '' ?>>Industrial</option>
                                    <option value="Infrastructure" <?= $currProjCatEn === 'Infrastructure' ? 'selected' : '' ?>>Infrastructure</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label>نطاق العمل بالإنجليزية (Scope in English)</label>
                                <input type="text" name="scope_en" value="<?= htmlspecialchars($edit_item['scope_en'] ?? '') ?>" placeholder="e.g. 30,000 sqm Built-Up Area or 500 Units">
                            </div>
                            <div class="form-group">
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                                    <label style="margin: 0;">تاريخ المشروع بالإنجليزية (Project Date) *</label>
                                    <span style="font-size: 0.8rem; color: #c8a45a; font-weight: 600;">📅 Calendar Picker</span>
                                </div>
                                <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                                    <input type="text" id="date_en_proj" name="date_en" value="<?= htmlspecialchars($edit_item['date_en'] ?? $default_date_en) ?>" placeholder="<?= $default_date_en ?>" style="flex: 1; min-width: 140px;" title="Auto-filled from calendar or can be edited manually">
                                    <input type="date" id="calendar_en_proj" value="<?= date('Y-m-d') ?>" onchange="syncFromCalendar(this, 'date_ar_proj', 'date_en_proj', 'calendar_proj')" style="padding: 7px 10px; cursor: pointer; background: #162436; border: 1px solid #c8a45a; border-radius: 6px; color: #c8a45a; font-family: inherit;" title="Click to pick a custom date from calendar 📅">
                                    <button type="button" onclick="resetToToday(['calendar_proj','calendar_en_proj'], 'date_ar_proj', 'date_en_proj')" style="background: rgba(200,164,90,0.15); border: 1px solid rgba(200,164,90,0.4); color: #c8a45a; border-radius: 6px; padding: 0 12px; height: 38px; cursor: pointer; font-size: 0.8rem; font-weight: 600; white-space: nowrap;" title="Reset to today's date">Today 📅</button>
                                </div>
                                <small style="color: #94a3b8; font-size: 0.75rem; display: block; margin-top: 4px;">Synchronized automatically with Arabic date. Click 📅 to pick any date.</small>
                            </div>
                            <div class="form-group full-width">
                                <label>نبذة مختصرة بالإنجليزية (Short Excerpt)</label>
                                <textarea name="excerpt_en" placeholder="Advanced logistics complex built to world-class standards..." style="min-height: 80px;"><?= htmlspecialchars($edit_item['excerpt_en'] ?? '') ?></textarea>
                            </div>
                            <div class="form-group full-width">
                                <label>تفاصيل المشروع الكاملة بالإنجليزية (Full Technical Details with formatting)</label>
                                <div class="formatting-toolbar">
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_proj', '<h2>', '</h2>', 'Project Section Heading')" title="Main Heading (H2)">H2</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_proj', '<h3>', '</h3>', 'Technical Subheading')" title="Subheading (H3)">H3</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_proj', '<strong>', '</strong>', 'Key Spec')" title="Bold text"><strong>B Bold</strong></button>
                                        <button type="button" class="toolbar-btn toolbar-btn--gold" onclick="insertGold('content_en_proj', 'Golden accent')" title="Highlight with gold color">⭐ Gold</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--link" onclick="insertLink('content_en_proj')" title="Insert Hyperlink">🔗 Link</button>
                                        <button type="button" class="toolbar-btn toolbar-btn--img" onclick="insertImageToContent('content_en_proj')" title="Insert Image from Device inside Article">🖼️ Image</button>
                                    </div>
                                    <div class="toolbar-divider"></div>
                                    <div class="toolbar-group">
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_proj', '<ul>\n  <li>', '</li>\n  <li>Second spec</li>\n</ul>', 'First spec')" title="Bullet list">📋 List</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_proj', '<blockquote>', '</blockquote>', 'Scope highlight or milestone')" title="Blockquote">❝ Quote</button>
                                        <button type="button" class="toolbar-btn" onclick="formatText('content_en_proj', '<p>', '</p>', 'Paragraph text')" title="Paragraph">¶ Paragraph</button>
                                    </div>
                                    <span class="toolbar-hint">💡 Select text then click to format, or click to insert template</span>
                                </div>
                                <textarea id="content_en_proj" class="has-toolbar" name="content_en" placeholder="Write full execution details, engineering specs, and client value with formatting..." style="min-height: 180px;"><?= htmlspecialchars($edit_item['content_en'] ?? '') ?></textarea>
                            </div>
                        </div>
                    </div>

                    <div style="display:flex; align-items:center; margin-top: 15px;">
                        <button type="submit" class="btn-primary">
                            <?= ($is_editing && $edit_type === 'project') ? '💾 حفظ التعديلات وتحديث كافة الصفحات وSitemap' : '🏗️ نشر المشروع باللغتين وتحديث كافة الصفحات وSitemap' ?>
                        </button>
                        <?php if ($is_editing && $edit_type === 'project'): ?>
                            <a href="index.php" class="btn-cancel-edit">إلغاء التعديل</a>
                        <?php endif; ?>
                    </div>
                </form>
            </div>

            <!-- Existing Projects -->
            <div class="admin-card">
                <h3 class="admin-card__title">📋 المشاريع المنشورة حالياً (<?= count($data['projects'] ?? []) ?>)</h3>
                <div style="overflow-x: auto;">
                    <table class="content-table">
                        <thead>
                            <tr>
                                <th>الصورة</th>
                                <th>اسم المشروع بالعربية</th>
                                <th>Project Name (EN)</th>
                                <th>النوع</th>
                                <th style="text-align: center;">الإجراءات المتاحة</th>
                            </tr>
                        </thead>
                        <tbody>
                            <?php foreach (($data['projects'] ?? []) as $proj): ?>
                            <tr>
                                <td>
                                    <?php if (!empty($proj['image'])): ?>
                                        <img src="<?= htmlspecialchars($proj['image']) ?>" class="table-thumb" alt="thumb">
                                    <?php endif; ?>
                                </td>
                                <td><strong><?= htmlspecialchars($proj['title_ar'] ?? '') ?></strong></td>
                                <td><span style="color: #9e9ea7;"><?= htmlspecialchars($proj['title_en'] ?? '') ?></span></td>
                                <td><span class="badge-tag"><?= htmlspecialchars($proj['category_ar'] ?? ($proj['category'] ?? '')) ?></span></td>
                                <td>
                                    <div class="actions-cell">
                                        <a href="../pages/<?= htmlspecialchars($proj['file'] ?? '') ?>" target="_blank" class="btn-action btn-view-ar" title="معاينة الصفحة العربية">عربي 🇸🇦</a>
                                        <a href="../en/<?= htmlspecialchars($proj['file'] ?? '') ?>" target="_blank" class="btn-action btn-view-en" title="معاينة الصفحة الإنجليزية">EN 🇬🇧</a>
                                        <a href="index.php?edit_id=<?= urlencode($proj['id']) ?>&type=project" class="btn-action btn-edit" title="تعديل المشروع">تعديل ✏️</a>
                                        <a href="publish.php?action=delete&id=<?= urlencode($proj['id']) ?>&file=<?= urlencode($proj['file'] ?? '') ?>&type=project" class="btn-action btn-del" onclick="return confirm('هل أنت متأكد من حذف هذا المشروع نهائياً من كافة الصفحات وخريطة الموقع؟')" title="حذف المشروع">حذف 🗑️</a>
                                    </div>
                                </td>
                            </tr>
                            <?php endforeach; ?>
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    </div>

    <!-- Tab, Formatting & Preview Script -->
    <script>
        function syncFromCalendar(picker, arInputId, enInputId, peerPickerId) {
            if (!picker.value) return;
            var parts = picker.value.split('-');
            if (parts.length !== 3) return;
            var year = parts[0];
            var monthIdx = parseInt(parts[1], 10) - 1;

            var arMonths = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
            var enMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

            var arText = (arMonths[monthIdx] || 'أكتوبر') + ' ' + year;
            var enText = (enMonths[monthIdx] || 'October') + ' ' + year;

            var arEl = document.getElementById(arInputId);
            var enEl = document.getElementById(enInputId);
            if (arEl) arEl.value = arText;
            if (enEl) enEl.value = enText;

            if (peerPickerId) {
                var peerPicker = document.getElementById(peerPickerId);
                if (peerPicker) peerPicker.value = picker.value;
            }
        }

        function resetToToday(pickerIds, arInputId, enInputId) {
            var today = new Date();
            var yyyy = today.getFullYear();
            var mm = String(today.getMonth() + 1).padStart(2, '0');
            var dd = String(today.getDate()).padStart(2, '0');
            var val = yyyy + '-' + mm + '-' + dd;
            if (!Array.isArray(pickerIds)) pickerIds = [pickerIds];
            pickerIds.forEach(function(pid) {
                var p = document.getElementById(pid);
                if (p) p.value = val;
            });
            var primaryPicker = document.getElementById(pickerIds[0]);
            if (primaryPicker) {
                syncFromCalendar(primaryPicker, arInputId, enInputId, pickerIds[1]);
            }
        }

        function insertGold(fieldId, defaultText) {
            formatText(fieldId, '<span class="gold-text">', '</span>', defaultText || 'نص باللون الذهبي');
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

            // Upload immediately via standard multipart FormData (compatible with shared & free hosting)
            var sendUpload = function(blob) {
                var formData = new FormData();
                if (blob) {
                    formData.append('inline_image', blob, file.name);
                } else {
                    formData.append('base64', optimized);
                    formData.append('name', file.name);
                }

                fetch('upload-inline.php', {
                    method: 'POST',
                    body: formData
                })
                .then(function(res) {
                    return res.text();
                })
                .then(function(rawText) {
                    var data;
                    try {
                        data = JSON.parse(rawText);
                    } catch(e) {
                        throw new Error('استجابة غير متوقعة من الخادم: ' + (rawText ? rawText.substring(0, 120) : 'استجابة فارغة'));
                    }
                    if (data && data.success && data.url) {
                        var isAr = activeInlineTarget && activeInlineTarget.indexOf('_ar') !== -1;
                        var captionPrompt = isAr 
                            ? "✅ تم حفظ الصورة بنجاح باسم (" + data.fileName + ")\n\nأدخل وصفاً توضيحياً يظهر أسفل الصورة (اختياري):"
                            : "✅ Image uploaded successfully as (" + data.fileName + ")\n\nEnter an optional caption to show below the image:";
                        var caption = prompt(captionPrompt, "");
                        insertFigureToTextarea(activeInlineTarget, data.url, caption ? caption.trim() : "");
                    } else {
                        alert("تعذر رفع الصورة: " + (data && data.error ? data.error : "خطأ غير معروف في الخادم"));
                    }
                })
                .catch(function(err) {
                    alert("حدث خطأ أثناء رفع الصورة: " + err.message);
                })
                .finally(function() {
                    input.value = '';
                });
            };

            if (canvas.toBlob) {
                canvas.toBlob(function(blob) {
                    sendUpload(blob);
                }, 'image/jpeg', 0.85);
            } else {
                sendUpload(null);
            };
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
    // Independent per language: the image is inserted ONLY in the chosen language textarea.
}

function _legacyInsertImage(fieldId) {
            var textarea = document.getElementById(fieldId);
            if (!textarea) return;
            var url = prompt("أدخل رابط أو مسار الصورة التي تريد إدراجها داخل المقال:\nمثال من صور الموقع:\n../images/project_gov.avif\nأو رابط من الإنترنت:\nhttps://images.unsplash.com/...");
            if (!url || !url.trim()) return;
            url = url.trim();
            var caption = prompt("أدخل وصفاً توضيحياً أو تعليقاً يظهر أسفل الصورة (اختياري):", "");
            caption = caption ? caption.trim() : "";

            var figure = "\n<figure style=\"margin: 28px auto; text-align: center; max-width: 95%;\">\n" +
                "  <img src=\"" + url + "\" alt=\"" + (caption || "صورة المقال") + "\" style=\"max-width: 100%; height: auto; border-radius: 12px; border: 1.5px solid rgba(200, 164, 90, 0.35); box-shadow: 0 8px 24px rgba(0,0,0,0.18); display: block; margin: 0 auto;\">\n" +
                (caption ? "  <figcaption style=\"font-size: 0.9rem; color: #8a642a; margin-top: 10px; font-weight: 600;\">" + caption + "</figcaption>\n" : "") +
                "</figure>\n";

            textarea.focus();
            var start = textarea.selectionStart;
            var end = textarea.selectionEnd;
            var text = textarea.value;
            textarea.value = text.substring(0, start) + figure + text.substring(end);
            textarea.selectionStart = start + figure.length;
            textarea.selectionEnd = start + figure.length;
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
            var replacement = '<a href="' + url + '"' + targetAttr + '>' + linkText + '</a>';
            textarea.value = text.substring(0, start) + replacement + text.substring(end);
            textarea.selectionStart = start;
            textarea.selectionEnd = start + replacement.length;
        }
        function switchTab(tabId, btn) {
            document.querySelectorAll('.tab-content').forEach(el => el.style.display = 'none');
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            
            var targetTab = document.getElementById('tab-' + tabId);
            if (targetTab) targetTab.style.display = 'block';
            if (btn) {
                btn.classList.add('active');
            } else if (window.event && window.event.currentTarget) {
                window.event.currentTarget.classList.add('active');
            }
        }

        var phpGalleryList = <?= json_encode($edit_item['gallery'] ?? []) ?>;

function renderPhpGallery() {
    var grid = document.getElementById('phpGalleryGrid');
    var input = document.getElementById('phpGalleryData');
    if (!grid || !input) return;
    input.value = JSON.stringify(phpGalleryList);
    if (!phpGalleryList || phpGalleryList.length === 0) {
        grid.innerHTML = '<span style="color: #94a3b8; font-size: 0.88rem; padding: 10px; background: rgba(255,255,255,0.02); border-radius: 6px; width: 100%;">لا توجد صور حالياً في المعرض. يمكنك اختيار صور من جهازك أو إضافة روابط.</span>';
        return;
    }
    grid.innerHTML = phpGalleryList.map(function(item, idx) {
        return '<div style="position: relative; width: 125px; height: 95px; border-radius: 8px; overflow: hidden; border: 1.5px solid rgba(200, 164, 90, 0.6); background: #0b0f19; display: flex; align-items: center; justify-content: center;">' +
               '  <img src="' + item + '" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.style.display=\'none\'; this.nextElementSibling.style.display=\'flex\';">' +
               '  <div style="display:none; width: 100%; height: 100%; align-items: center; justify-content: center; text-align: center; font-size: 0.72rem; color: #f87171; padding: 4px; background: rgba(239,68,68,0.2);">⚠️ رابط ممسوح/تالف</div>' +
               '  <button type="button" onclick="removePhpGalleryImage(' + idx + ')" title="حذف هذه الصورة من المعرض" style="position: absolute; top: 4px; left: 4px; background: #dc2626; color: #fff; border: 1px solid rgba(255,255,255,0.8); border-radius: 4px; padding: 2px 7px; font-size: 11px; font-weight: 700; cursor: pointer; box-shadow: 0 2px 6px rgba(0,0,0,0.6);">✕ حذف</button>' +
               '  <span style="position: absolute; bottom: 3px; right: 4px; font-size: 10px; color: #e2e8f0; background: rgba(0,0,0,0.7); padding: 1px 5px; border-radius: 3px;">#' + (idx + 1) + '</span>' +
               '</div>';
    }).join('');
}

function removePhpGalleryImage(idx) {
    if (confirm('هل أنت متأكد من رغبتك في حذف هذه الصورة من المعرض؟')) {
        phpGalleryList.splice(idx, 1);
        renderPhpGallery();
    }
}

function promptAddGalleryUrl() {
    var url = prompt('أدخل رابط الصورة (URL) لإضافتها لمعرض المشروع:');
    if (url && url.trim()) {
        phpGalleryList.push(url.trim());
        renderPhpGallery();
    }
}

function handlePhpGallery(input) {
    var preview = document.getElementById('phpNewFilesPreview');
    if (!input.files || input.files.length === 0) {
        if (preview) preview.innerHTML = '';
        return;
    }
    if (preview) {
        preview.innerHTML = '✅ تم اختيار ' + input.files.length + ' صور جديدة من جهازك وجاهزة للرفع عند الضغط على حفظ.';
    }
}

setTimeout(renderPhpGallery, 100);

function previewImage(input, previewId) {
            if (input.files && input.files[0]) {
                const reader = new FileReader();
                reader.onload = function(e) {
                    const img = document.getElementById(previewId);
                    img.src = e.target.result;
                    img.style.display = 'block';
                };
                reader.readAsDataURL(input.files[0]);
            }
        }
    </script>
<?php endif; ?>

</body>
</html>
