import frappe

from aura_theme import colors

ASSETS = "/assets/aura_theme/images"
DEFAULT_LOGO = f"{ASSETS}/gridify-mark.svg"
PREF_KEY = "aura_color_preset"  # per-user default (DefaultValue), no schema change


def _flag(stored: dict, fieldname: str) -> int:
	"""Checkbox that falls back to the field default until it has been saved once.

	Frappe returns 0 for Check fields on a Single that has never stored a value,
	which would silently switch default-on features off after install.
	"""
	if fieldname in stored:
		return int(stored[fieldname] or 0)
	default = frappe.get_meta("Theme Settings").get_field(fieldname).default
	return int(default or 0)


def _stored() -> dict:
	try:
		return frappe.db.get_singles_dict("Theme Settings")
	except Exception:
		return {}


def allow_user_theme() -> bool:
	return bool(_flag(_stored(), "allow_user_theme"))


def _site_colors(doc) -> tuple[str, str, str]:
	preset = doc.get("color_preset") or colors.DEFAULT_PRESET
	if preset == "Custom" and doc.get("custom_primary"):
		return preset, doc.custom_primary, doc.get("custom_primary_end") or doc.custom_primary
	start, end = colors.PRESETS.get(preset, colors.PRESETS[colors.DEFAULT_PRESET])
	return preset, start, end


def get_user_preset() -> str | None:
	"""The signed-in user's own colour preset, if they picked one and it is still valid."""
	if frappe.session.user == "Guest":
		return None
	value = frappe.defaults.get_user_default(PREF_KEY)
	return value if value in colors.PRESETS else None


def _ar_flag() -> str:
	"""Flag shown next to Arabic in the language menu: Egypt if System Settings says the
	country is Egypt, Saudi Arabia otherwise."""
	try:
		country = frappe.db.get_single_value("System Settings", "country")
	except Exception:
		country = None
	return "eg" if (country or "").strip().lower() in ("egypt", "مصر") else "sa"


STOCK_APP_NAMES = ("", "frappe", "erpnext")


def _brand_name() -> str:
	"""Name shown under the default logo: the site's own app name, never the stock one."""
	for doctype in ("Website Settings", "System Settings"):
		try:
			name = (frappe.db.get_single_value(doctype, "app_name") or "").strip()
		except Exception:
			continue
		if name.lower() not in STOCK_APP_NAMES:
			return name
	return "Gridify"


def get_settings() -> dict:
	"""Resolved theme settings for the current user, safe to call before migrate."""
	try:
		doc = frappe.get_cached_doc("Theme Settings")
	except Exception:
		doc = frappe._dict()
	stored = _stored()

	site_preset, start, end = _site_colors(doc)
	site_start, site_end = start, end
	allow_user = bool(_flag(stored, "allow_user_theme"))
	user_preset = get_user_preset() if allow_user else None
	preset = site_preset
	if user_preset:
		preset = user_preset
		start, end = colors.PRESETS[user_preset]

	font = doc.get("font_family") or "Inter"
	return {
		"preset": preset,
		"site_preset": site_preset,
		"user_preset": user_preset,
		"allow_user_theme": int(allow_user),
		"presets": [{"name": n, "start": s, "end": e} for n, (s, e) in colors.PRESETS.items()],
		"site_colors": {"start": site_start, "end": site_end},
		"font_family": font,
		"css": colors.build_css(start, end, font),
		"logo": doc.get("logo") or DEFAULT_LOGO,
		"logo_dark": doc.get("logo_dark") or doc.get("logo") or DEFAULT_LOGO,
		"logo_dark_set": bool(doc.get("logo_dark") or not doc.get("logo")),
		"logo_is_default": not doc.get("logo"),
		"brand_name": _brand_name(),
		"favicon": doc.get("favicon"),
		"hide_help_menu": _flag(stored, "hide_help_menu"),
		"enable_shell": _flag(stored, "enable_shell"),
		"show_doc_counts": _flag(stored, "show_doc_counts"),
		"enable_module_dashboards": _flag(stored, "enable_module_dashboards"),
		"enable_hijri_dates": _flag(stored, "enable_hijri_dates"),
		"ar_flag": _ar_flag(),
	}


def extend_bootinfo(bootinfo):
	from aura_theme import api

	settings = get_settings()
	settings["menu_prefs"] = api.get_menu_prefs()
	bootinfo.aura_theme = settings
	bootinfo.app_logo_url = settings["logo"]
