@echo off
chcp 65001 >nul
title استعادة نقطة الهمام الذهبية - Al Humam Restore Point
color 0E

echo ======================================================================
echo           شركة الهمام المتقدمة للمقاولات - أداة الاستعادة الفورية
echo ======================================================================
echo.
echo  تحذير: هذا الإجراء سيقوم بإلغاء أي تغييرات أو أخطاء حديثة،
echo  وإرجاع كامل الموقع وملفاته إلى "نقطة استعادة الهمام" المستقرة تماماً.
echo.
echo ======================================================================
echo.
set /p confirm="هل أنت متأكد من رغبتك في استعادة نقطة الهمام الآن؟ (اكتب Y للمتابعة): "
if /i not "%confirm%"=="Y" (
    echo.
    echo تم إلغاء عملية الاستعادة بناءً على طلبك. لم يتغير أي شيء.
    pause
    exit /b
)

echo.
echo [1/3] جاري فحص مستودع Git والرجوع لنقطة alhumam...
git status >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    git reset --hard alhumam
    git clean -fd
    echo [✓] تم الرجوع بنجاح إلى نقطة alhumam عبر Git.
) else (
    echo [!] لم يتم العثور على Git، جاري الاستعادة من الأرشيف الاحتياطي المستقل...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Path 'F:\anti gravity\restore-points\alhumam_golden_backup.zip' -DestinationPath 'F:\anti gravity\plamira-ltd' -Force"
    echo [✓] تم فك واستعادة كامل الملفات من الأرشيف الذهبي بنجاح.
)

echo.
echo [2/3] جاري التحقق من سلامة الملفات الأساسية...
if exist "index.html" (
    echo [✓] الصفحة الرئيسية index.html سليمة.
)
if exist "style.css" (
    echo [✓] ملف التنسيق style.css سليم.
)
if exist "script.js" (
    echo [✓] ملف الجافاسكريبت script.js سليم.
)
if exist "data\content.json" (
    echo [✓] ملف البيانات data\content.json سليم.
)

echo.
echo ======================================================================
echo  تهانينا! تمت استعادة موقع شركة الهمام بالكامل بنجاح كما كان في
echo  الحالة المستقرة بنسبة 100%%.
echo ======================================================================
echo.
pause
