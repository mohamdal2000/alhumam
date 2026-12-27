# TODO — Client Data & Future Migration Checklist

Items requiring real client-supplied values or post-migration server configuration:

## 1. Real Data & Brand Assets Needed
- [ ] **Snapchat profile URL:** Currently links to `https://www.snapchat.com`. Supply the exact company Snapchat URL to update all 61 pages.
- [ ] **Verify homepage counter figures:** Confirm the exact current numbers in `index.html` and `en/index.html` (`423` workforce, `150` completed projects, `15` years of experience, `95%` client satisfaction).
- [ ] **Project districts & delivered scope:** Provide the district/city and key scope metric (area/units/length) for generic project titles:
  - `article-project-ministry.html` (مبنى مقر الوزارة)
  - `article-project-residential.html` (المجتمع السكني)
  - `article-project-highway.html` (تطوير الطرق السريعة)
  - `article-project-industrial.html` (تطوير المنطقة الصناعية)
- [ ] **Sister company logos / websites:** Supply real logo SVGs or URLs for `Al Humam Engineering`, `Al Humam Contracting`, `Al Humam Industrial`, and `Al Humam Solutions` (currently rendered with typographic initials `HE`, `HC`, `HI`, `HS`).
- [ ] **Google Business Profile verification:** Complete the video verification step from Al Malaz office (opposite Prince Faisal bin Fahd Stadium) and update the phone number on GBP if it still shows the old number.

## 2. Google Tag Manager (`GTM-TFXX823L`) Updates
- [ ] Update `Trigger - WhatsApp Click` condition from `966508601269` to `966115077478` (or `wa.me/`).
- [ ] Update `Trigger - Social Media Clicks` RegEx and `Social Platform` table to include `tiktok\.com` → `TikTok`.
- [ ] Add dedicated GA4 events/triggers for `sales_email_click`, `info_email_click`, `careers_email_click`, and `general_inquiry` (keep `generate_lead` exclusively for `sales` form submissions).
- [ ] When Google Ads billing is enabled, add **Conversion Linker** + **Google Ads Conversion Tracking** tags for `generate_lead` and `contact_whatsapp`.

## 3. Hostinger Migration (When Moving Off GitHub Pages)
- [ ] Update MySQL credentials in `config.php` so `send.php` and `/admin/` run natively on `https://www.alhumam.com.sa`.
- [ ] Configure **Force HTTPS** and `301` redirect from `https://alhumam.com.sa` to `https://www.alhumam.com.sa/`.
- [ ] Optional URL slug cleanup with server-side `301` redirects in `.htaccess`:
  ```apache
  Redirect 301 /pages/service-energy.html https://www.alhumam.com.sa/pages/service-fitout.html
  Redirect 301 /pages/service-facilities.html https://www.alhumam.com.sa/pages/service-waterproofing-epoxy.html
  Redirect 301 /en/service-energy.html https://www.alhumam.com.sa/en/service-fitout.html
  Redirect 301 /en/service-facilities.html https://www.alhumam.com.sa/en/service-waterproofing-epoxy.html
  ```
- [ ] Ensure email authentication records (`SPF`, `DKIM`, `DMARC`) are configured for `sales@`, `info@`, `careers@`, and `noreply@alhumam.com.sa`.
- [ ] If enabling LiteSpeed `Defer JS`, exclude `googletagmanager.com/gtm.js`, `clarity.ms`, `script.js`, and `article.js`.
