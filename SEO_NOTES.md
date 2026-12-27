# SEO Notes — Al Humam Advanced (`www.alhumam.com.sa`)

## Keyword Targets by Page

| Page | Primary Arabic Target | Secondary / Long-Tail Keywords | English Target |
|---|---|---|---|
| `/` & `/en/` | مقاول عام الرياض، شركة مقاولات الرياض | شركة بناء وتشييد الرياض، EPC السعودية، حفر عميق الرياض | General contractor Riyadh, construction company KSA |
| `service-excavation.html` | أعمال الحفر وسند الجوانب في الرياض | حفر عميق الرياض، SBC 303، سند جوانب | Excavation & shoring Riyadh, SBC 303 |
| `service-building.html` | البناء والتشييد في الرياض | مقاول مباني، مشاريع حكومية وتجارية الرياض | Building & construction Riyadh |
| `service-energy.html` | أعمال التشطيبات والـ Fit-Out في الرياض | تشطيبات فاخرة الرياض، ديكور مكاتب وتجهيز داخلي | Finishing & Fit-Out works Riyadh |
| `service-facilities.html` | أعمال العزل وأرضيات الإيبوكسي في الرياض | عزل أسطح الرياض، كومبو رووف، إيبوكسي مواقف | Waterproofing & epoxy flooring Riyadh |
| `service-mep.html` | أعمال الكهروميكانيك في الرياض | مقاول MEP، تكييف مركزي HVAC، تيار منخفض | MEP contracting Riyadh |
| `service-infrastructure.html` | البنية التحتية في الرياض | شبكات مياه وصرف، طرق ومرافق | Infrastructure contracting Riyadh |
| `service-design.html` | التصميم والهندسة في الرياض | BIM، نمذجة معلومات البناء، استشارات هندسية | Design & engineering BIM Riyadh |
| `service-civil.html` | الهندسة المدنية في الرياض | منشآت خرسانية، جسور وأعمال مدنية | Civil engineering Riyadh |
| `contact.html` | اتصل بنا | عرض سعر مقاولات الرياض، طلب تنفيذ مشروع | Request construction quote Riyadh |

## Technical SEO Status
- **Domain canonical:** `https://www.alhumam.com.sa/` (matches GitHub Pages `CNAME`, Google Search Console, GA4 Data Stream, Microsoft Clarity, and Bing Webmaster Tools).
- **Hreflang:** Reciprocal `ar-SA`, `en`, and `x-default` across Arabic/English pages and `sitemap.xml` (60 URLs, status `Success` in GSC).
- **Open Graph / Twitter Cards:** `1200×630` (`og-preview.jpg` for AR, `og-preview-en.jpg` for EN) with `summary_large_image`.
- **Structured Data:** `GeneralContractor` + `ContactPoint` + `sameAs` on homepage; `Service` + `BreadcrumbList` on all 8 service pages; `Article`/`NewsArticle` + `BreadcrumbList` on editorial news pages.
- **Google Ads Budget Protection:** Smart `inquiry_type` routing restricts `generate_lead` exclusively to `sales` RFQs; careers submissions never fire `generate_lead`. Pair with negative keywords (`وظائف`, `توظيف`, `سيرة ذاتية`, `jobs`, `careers`, `cv`, `resume`, `salary`, `internship`).
