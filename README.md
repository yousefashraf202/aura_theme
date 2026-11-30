# Aura Theme

A modern enterprise theme for **Frappe / ERPNext v15** by Gridify Systems.
It restyles the desk, the sign-in page and the website/portal, adds a module-based
sidebar, per-user and per-module dashboards, and ships a complete Arabic (RTL) translation.

## Features

**Desk**
- Dark module rail plus a second sidebar of sections, collapsed by default and remembered per user. Clicking a module only changes the second sidebar, it never navigates.
- Standard workspace pages are replaced: `/app` and `/app/home` show a personal dashboard (my ToDos, approvals, drafts, mentions, quick create, urgency-sorted list). `/app/<module>` shows an Overview with KPIs, trends and what needs attention.
- Navbar with home chip, breadcrumbs, search, reminders (with browser notifications), language switch (English / Arabic) and a user menu.
- Restyled list view (status tabs with live counts, avatars, sidebar card), report view, forms (summary strip, tabs, section cards, link fields with open / create buttons), dialogs, kanban, calendar, gantt and image views.
- Optional Hijri (Umm al-Qura) dates on Date fields. Values are always stored as Gregorian.
- Light / dark / auto, with 13 colour presets plus a Custom colour. Users can optionally pick their own preset.
- Phone and tablet layout, with the sidebar as a drawer.
- **Customize menu** (bottom of the module rail): each user pins modules to the top or hides them.
- Private workspaces, and workspaces without a module, open as Frappe draws them.

**Login and website**
- Full-screen background (a built-in one, or your own) with a glass card, a time-of-day greeting and rotating motivational messages.
- Shared fonts, colours and buttons on portal and website pages.

**Arabic**
- Around 1,600 translations ship in `aura_theme/translations/ar.csv`. No Excel / Data Import step is needed.
- Theme Settings has a **Translations** menu: a coverage table, and a CSV of every name that still has no translation.

## Installation

```bash
cd $PATH_TO_YOUR_BENCH
bench get-app https://github.com/yousefashraf202/aura_theme --branch main
bench --site your-site install-app aura_theme
bench build --app aura_theme
bench --site your-site clear-cache
bench restart
```

After a code update always run `bench build --app aura_theme`, `bench --site your-site clear-cache`
and then `bench restart`. Frappe caches the asset list, so skipping `clear-cache` shows old styles.

## Configuration

Open **Theme Settings** (`/app/theme-settings`):

| Section | What you can set |
|---|---|
| Brand | Desk logo, dark-mode logo, favicon (browser tab icon) |
| Colors | Colour preset or a custom gradient, per-user colour choice, live preview |
| Typography | Font family |
| Layout | Hide Help menu, Aura sidebar, record counts, per-module dashboards, Hijri dates |
| Login Page | Background image, company name in the title, motivational messages |

Notes:
- Without a logo in Theme Settings, the loading screen uses the Website Settings splash image, and the sidebar shows the site's app name.
- Images used on the login page must be public. Saving the settings switches an uploaded private image to public.
- The Arabic flag in the language menu follows the **Country** in System Settings (Egypt, otherwise Saudi Arabia).
- Cairo, Tajawal and Readex Pro are bundled (Arabic + Latin subsets) and load on the desk, the login page and website pages.

## Upgrading from "Aura Theme Settings"

The settings DocType was renamed to **Theme Settings**. A migration patch
(`patches/rename_theme_settings.py`) renames it and keeps every saved value, so `bench migrate` is enough.

## Development

```
aura_theme/
  api.py          sidebar record counts, per-user colour preset
  boot.py         settings sent to the desk (frappe.boot.aura_theme)
  colors.py       palette engine (contrast-checked presets)
  cssutil.py      safe URLs inside CSS
  dashboard.py    home dashboard data
  menu.py         second-sidebar menu and module Overview data
  website.py      login / website branding and splash logo
  i18n.py         translation coverage and the missing-strings CSV
  public/js/      desk bundle (shell, dashboard, navbar, reminders, hijri, screens ...)
  public/scss/    desk and website styles
  translations/   ar.csv
```

### After every Frappe update

The theme extends a few Frappe internals (link and date fields, the list view, charts, logout and the
workspace page). Check these by hand: link field buttons, Hijri dates, list status tabs, dashboard
charts, logging out, and a custom workspace.

Styling rule of thumb: override Frappe's colour tokens first (`html[data-theme]`), add component rules only
where tokens cannot reach, and avoid `!important`.

Install `pre-commit` for formatting and linting (ruff, eslint, prettier):

```bash
cd apps/aura_theme
pre-commit install
```

## License

MIT
