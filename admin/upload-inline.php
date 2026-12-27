<?php
/**
 * Al Humam Advanced Contracting — Inline Image Upload Endpoint
 * Receives image upload from article editor and returns clean relative image URL.
 * Fully compatible with Apache, Nginx, cPanel, InfinityFree, and shared hosting.
 */
ob_start();
ini_set('display_errors', '0');
error_reporting(0);

register_shutdown_function(function() {
    $err = error_get_last();
    if ($err && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR])) {
        while (ob_get_level()) { @ob_end_clean(); }
        header('Content-Type: application/json; charset=UTF-8');
        echo json_encode([
            'success' => false,
            'error' => 'خطأ أثناء معالجة الصورة في الخادم: ' . $err['message']
        ]);
        exit;
    }
});

require_once __DIR__ . '/config.php';

header('Content-Type: application/json; charset=UTF-8');

// Check authentication safely
$isAuth = false;
if (isset($_SESSION['alhumam_admin_logged']) && $_SESSION['alhumam_admin_logged'] === true) {
    $isAuth = true;
} elseif (function_exists('isAuthenticated') && isAuthenticated()) {
    $isAuth = true;
} elseif (function_exists('is_logged_in') && is_logged_in()) {
    $isAuth = true;
}

if (!$isAuth) {
    while (ob_get_level()) { ob_end_clean(); }
    http_response_code(401);
    echo json_encode(['success' => false, 'error' => 'غير مصرح بالدخول (الرجاء تسجيل الدخول أولاً)']);
    exit;
}

// Determine safe upload directory with fallback
$targetDir = IMAGES_ARTICLES_DIR;
$targetUrlPrefix = '../images/articles/';

if (!is_dir($targetDir)) {
    @mkdir($targetDir, 0755, true);
    @chmod($targetDir, 0755);
}

// Fallback to images/ if images/articles/ cannot be written
if (!is_dir($targetDir) || !is_writable($targetDir)) {
    $targetDir = ROOT_DIR . '/images';
    $targetUrlPrefix = '../images/';
    if (!is_dir($targetDir)) {
        @mkdir($targetDir, 0755, true);
    }
}

function generateCleanArticleImageName($origName, $ext) {
    $rawBase = pathinfo($origName, PATHINFO_FILENAME);
    $cleanBase = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $rawBase);
    $cleanBase = trim((string)preg_replace('/_+/', '_', (string)$cleanBase), '_');
    if (empty($cleanBase) || strlen($cleanBase) > 25) {
        $cleanBase = 'img';
    }
    return 'inline_' . time() . '_' . mt_rand(100, 999) . '_' . $cleanBase . '.' . $ext;
}

// 1. Check if multipart $_FILES is sent (Standard FormData upload - primary & recommended)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && !empty($_FILES['inline_image'])) {
    $file = $_FILES['inline_image'];
    if ($file['error'] === UPLOAD_ERR_OK && is_uploaded_file($file['tmp_name'])) {
        $origName = !empty($file['name']) ? $file['name'] : 'image.jpg';
        $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
        if ($ext === 'jpeg' || empty($ext)) $ext = 'jpg';
        $allowedExts = ['jpg', 'png', 'webp', 'avif', 'gif'];
        if (!in_array($ext, $allowedExts)) $ext = 'jpg';

        $safeFileName = generateCleanArticleImageName($origName, $ext);
        $destPath = $targetDir . '/' . $safeFileName;

        if (@move_uploaded_file($file['tmp_name'], $destPath) || @copy($file['tmp_name'], $destPath)) {
            @chmod($destPath, 0644);
            while (ob_get_level()) { ob_end_clean(); }
            echo json_encode([
                'success' => true,
                'url' => $targetUrlPrefix . $safeFileName,
                'fileName' => $safeFileName
            ]);
            exit;
        }
    }
}

// 2. Check if $_POST['base64'] is sent via FormData or urlencoded
if ($_SERVER['REQUEST_METHOD'] === 'POST' && !empty($_POST['base64'])) {
    $base64Str = $_POST['base64'];
    $origName = !empty($_POST['name']) ? $_POST['name'] : 'image.jpg';

    if (preg_match('/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/', $base64Str, $matches)) {
        $ext = strtolower($matches[1]);
        if ($ext === 'jpeg') $ext = 'jpg';
        $data = base64_decode($matches[2]);
        if ($data !== false) {
            $safeFileName = generateCleanArticleImageName($origName, $ext);
            $destPath = $targetDir . '/' . $safeFileName;

            if (@file_put_contents($destPath, $data)) {
                @chmod($destPath, 0644);
                while (ob_get_level()) { ob_end_clean(); }
                echo json_encode([
                    'success' => true,
                    'url' => $targetUrlPrefix . $safeFileName,
                    'fileName' => $safeFileName
                ]);
                exit;
            }
        }
    }
}

// 3. Check if JSON payload with base64 data URL is sent (fallback)
$rawBody = @file_get_contents('php://input');
if (!empty($rawBody)) {
    $jsonData = @json_decode($rawBody, true);
    if (!empty($jsonData['base64'])) {
        $base64Str = $jsonData['base64'];
        $origName = !empty($jsonData['name']) ? $jsonData['name'] : 'image.jpg';

        if (preg_match('/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/', $base64Str, $matches)) {
            $ext = strtolower($matches[1]);
            if ($ext === 'jpeg') $ext = 'jpg';
            $data = base64_decode($matches[2]);
            if ($data !== false) {
                $safeFileName = generateCleanArticleImageName($origName, $ext);
                $destPath = $targetDir . '/' . $safeFileName;

                if (@file_put_contents($destPath, $data)) {
                    @chmod($destPath, 0644);
                    while (ob_get_level()) { ob_end_clean(); }
                    echo json_encode([
                        'success' => true,
                        'url' => $targetUrlPrefix . $safeFileName,
                        'fileName' => $safeFileName
                    ]);
                    exit;
                }
            }
        }
    }
}

while (ob_get_level()) { ob_end_clean(); }
echo json_encode(['success' => false, 'error' => 'تعذر حفظ الصورة على الخادم، يرجى التحقق من أذونات المجلد على الاستضافة']);
exit;
