# Changelog

## 0.0.2
### Added
- **Customize menu**: each user can pin sidebar modules to the top or hide them.

### Fixed
- `removeChild` errors in the browser console: a chart resized during its entry animation now waits for the animation to finish before redrawing. This covers dashboard charts and charts built by Frappe.
- Charts that are hidden, removed from the page or have no width are not redrawn, and a dashboard chart in a hidden box is drawn only once it has a width.
- Dashboard charts are destroyed, with their resize listeners, before the dashboard re-renders.
- Standard workspace pages hidden behind the dashboard are no longer drawn, so Frappe builds no charts inside them.
- Private workspaces and workspaces without a module now open as Frappe draws them, instead of being replaced or redirected to the home dashboard.
- Keyboard focus moves into the phone menu when it opens, stays there, and returns to the menu button when it closes.
- Reminders could not be saved on browsers without the Notification API (iOS Safari).
- A due reminder now alerts in one browser tab only, preferring a visible one.
- The reminder countdown units are translated into Arabic.
- Status tab colours in the list view now work in Arabic and other translated languages.
- The bundled fonts now load on the login and website pages.
- Saving Theme Settings now prefers the file attached to Theme Settings when making login images public.
- Login background URL is fully escaped inside CSS, and background images whose name contains `&` or `'` now show.
- Home dashboard figures for ToDos, mentions and shared documents are no longer capped at the number of rows loaded. Approvals are still capped at 150.

### Security
- Cached menus and dashboards are removed from the browser when the user logs out of the desk or the session expires.
- Free-text values in the form summary strip are escaped.

### Changed
- The name under the default logo comes from the site's app name (Website Settings, then System Settings). Stock names (Frappe, ERPNext) are ignored.
- The loading screen uses the Website Settings splash image when no logo is set in Theme Settings.
- Red and green text is lighter in dark mode. Status colours are defined once as CSS variables.
- Saving Theme Settings offers a **Reload** button instead of reloading the page by itself.
- The app declares support for Frappe v15 (`>=15.0.0,<16.0.0`); bench warns on other versions.
- A console warning says so when a Frappe update removes a method the theme extends.
- Module overview amounts cover the user's default company only.
- Module overview no longer adds up amounts held in each document's own currency. Documents with no company-currency amount (for example Journal Entry) show no value, and outstanding totals include company-currency accounts only.
- Menu and dashboard caches are cleared when a Custom DocPerm is saved or deleted, and menu caches when a Number Card or Dashboard Chart changes. Role Permission Manager actions that write straight to the database (changing or removing an existing rule, restoring defaults) can still take up to 10 minutes to show.
- Failed dashboard counts, module overview documents and status charts are logged to `logs/aura_theme.log` instead of being silently ignored.

### Performance
- Draft counts use one query and are cached per user for up to 5 minutes, cleared when one of the user's submittable documents changes.
- The background menu prefetch no longer counts records. Counts load when a module is opened.
- List status tab counts are debounced and cached for 5 seconds.
- Module sparklines are grouped in the database.
- The company name on website pages is cached.

### Removed
- Unused whitelisted method `aura_theme.api.get_doctype_counts`.
