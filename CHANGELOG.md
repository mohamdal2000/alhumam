# CHANGELOG — Al Humam Advanced (`www.alhumam.com.sa`)

All notable updates applied for SEO, accessibility (WCAG 2.2 AA), lead routing, and technical hygiene while preserving brand identity and existing live URLs.

## 2026-12-27 — SEO, Accessibility & Lead-Routing Pass

### Preserved URLs Policy (No Breaking Renames)
Existing service slugs (`service-energy.html` for Fit-Out, `service-facilities.html` for Waterproofing & Epoxy) were **intentionally preserved** because GitHub Pages does not support server-side HTTP `301` redirects. When migrating to Hostinger (`.htaccess`), optional `301` redirects are documented in `TODO.md`.

### Changes Applied
- **`index.html` & `en/index.html`**
  - Replaced slogan `<h1>` with descriptive SEO `<h1>` (`مقاولات عامة / وحفر عميق في الرياض` | `GENERAL CONTRACTING / IN RIYADH, KSA`), keeping slogan in `.hero__desc`.
  - Updated `og:image`, `og:image:secure_url`, and `twitter:image` from `600x600` (`og-logo.jpg`) to `1200x630` (`og-preview.jpg` / `og-preview-en.jpg`).
  - Rendered real static counter values in HTML (`423`, `150`, `15`, `95`) instead of `0`.
  - Replaced generic `"اقرأ المقال الكامل"` service-card anchors with unique, descriptive service links.
  - Fixed `hreflang="en"` from `/?lang=en` to `/en/`, and standardized `hreflang="ar-SA"`.
  - Added `aria-hidden="true"` and empty `alt=""` to duplicate partner marquee clone logos (Sets 1–3) so each logo is indexed once.
  - Added skip link (`<a class="skip-link">`), `autocomplete` attributes (`name`, `email`, `tel`), and `contactPoint` JSON-LD (`sales@`, `info@`).
  - Standardized `أعمال التشطيبات والـ Fit-Out` and `أعمال العزل وأرضيات الإيبوكسي`.
- **`pages/service-*.html`, `pages/services.html`, `en/service-*.html`, `en/services.html`**
  - Standardized canonical Arabic/English names for Fit-Out and Waterproofing & Epoxy.
  - Aligned Arabic `<title>` tags to `[Service name] في الرياض | شركة الهمام المتقدمة للمقاولات`.
- **`pages/*.html` (28 files)**
  - Fixed reciprocal `hreflang="en"` links from `?lang=en` to `/en/<filename>` and standardized `hreflang="ar-SA"`.
- **`pages/contact.html`, `en/contact.html`, `pages/careers.html`, `en/careers.html`, `script.js`, `config.php`, `send.php`**
  - Split email routing across `sales@alhumam.com.sa`, `info@alhumam.com.sa`, and `careers@alhumam.com.sa`.
  - Added `inquiry_type` smart routing so only `sales` RFQs fire `generate_lead` for Google Ads.
  - Removed `careers` link to `/pages/contact.html` and wrong `cta_project_inquiry` tracking tag.
  - Added one-click copy-to-clipboard with gentle confirmation toast for `careers@alhumam.com.sa`.
  - Added `autocomplete` attributes and skip link.
- **`style.css`**
  - Added `.skip-link`, `:focus-visible`, and `.sr-only` accessibility styles.
  - Added styles for department routing badges, smart select, careers redirect box, and copy confirmation toast.
- **All 61 HTML/PHP/JS files**
  - Cleaned TikTok URL by removing tracking query params (`?_r=1&_t=...`) → `https://www.tiktok.com/@alhumam.co`.
  - Updated LinkedIn URL to `https://www.linkedin.com/in/alhumam-co-736731457/`.
  - Updated YouTube URL to `https://www.youtube.com/@AlHumam-Co`.
  - Updated WhatsApp and phone numbers to `+966115077478` / `https://wa.me/966115077478`.
  - Replaced duplicate footer WhatsApp icon with Snapchat (keeping floating WhatsApp button).
- **`sitemap.xml`**
  - Updated `<lastmod>` to `2026-12-27` on modified core pages and standardized `hreflang="ar-SA"`.
