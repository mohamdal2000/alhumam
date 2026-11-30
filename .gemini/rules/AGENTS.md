# Homepage Card Synchronization & Grid Integrity Rule

Whenever articles or projects are added, injected, updated, or deleted via the control panel (`admin/publish.php`, `admin/server.js`, `admin/config.php`):

1. **Prevent Card Stacking & Premature `</div>` Truncation:**
   - Cards (`.media-card` or `.project-card`) contain nested `<div>` elements (such as `media-card__img`, `media-card__body`, `media-card__footer`).
   - NEVER use non-greedy regex matching `(<div class="...grid">)([\s\S]*?)(<\/div>)` to replace or trim grids, as it halts at the first nested `</div>` of the first card, spilling the remaining cards outside the grid and causing them to stack vertically as massive full-width blocks.
   - Always use the section boundary up to `<\/section>`:
     `/(<div\b[^>]*class=["\x27][^"\x27]*\bmedia__grid\b[^"\x27]*["\x27][^>]*>)[\s\S]*?(<\/section>)/iu`
     or tag-depth parsing to cleanly replace the entire grid and reconstruct container and section closures.

2. **Preserve Clean 3-Card Homepage Grid:**
   - On the homepage (`index.html` and `en/index.html`), exactly 3 latest cards must be maintained chronologically.
   - When an article or project is deleted, replenish from the storage pool to fill any vacant spot without duplicating or spilling cards.
   - Any orphaned content between the grid and `<\/section>` must always be cleaned up.
