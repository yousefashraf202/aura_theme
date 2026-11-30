import re

import frappe
from frappe.utils import cint

MAX_DOCTYPES = 150  # per menu build (server side, from workspace content)
MENU_PREFS_KEY = "aura_menu_prefs"  # per-user default (DefaultValue), no schema change
MAX_MENU_PREFS = 200
_SCHEME = re.compile(r"^([a-z][a-z0-9+.\-]*):", re.I)
_SAFE_SCHEMES = ("http", "https", "mailto")


def safe_url(url):
	"""The url when it cannot run script (relative, /path, http, https, mailto); otherwise None."""
	if not isinstance(url, str):
		return None
	# browsers drop tabs, newlines and other control characters inside a scheme ("java\tscript:")
	probe = re.sub(r"[\x00-\x20\x7f]", "", url)
	m = _SCHEME.match(probe)
	if m and m.group(1).lower() not in _SAFE_SCHEMES:
		return None
	return url


CAP = 10000  # counts above this are shown as "10K+"


def slug(doctype: str) -> str:
	"""Desk route part for a DocType: "Sales Invoice" -> "sales-invoice"."""
	return frappe.scrub(doctype).replace("_", "-")


def counts_for(doctypes, limit=MAX_DOCTYPES) -> dict:
	if not isinstance(doctypes, list):
		return {}

	counts = {}
	for dt in list(dict.fromkeys(d for d in doctypes if isinstance(d, str)))[:limit]:
		if not isinstance(dt, str) or not frappe.db.exists("DocType", dt):
			continue
		meta = frappe.get_meta(dt)
		if meta.issingle or meta.istable or meta.is_virtual:
			continue
		if not frappe.has_permission(dt, "read"):
			continue
		try:
			counts[dt] = _count(dt)
		except Exception:
			frappe.clear_last_message()
	return counts


def _count(doctype: str) -> int:
	if _is_restricted(doctype):
		rows = frappe.get_list(doctype, fields=["name"], limit_page_length=CAP + 1, pluck="name")
		return len(rows)
	return min(cint(frappe.db.count(doctype)), CAP + 1)  # uncached: badges must match the list


def _is_restricted(doctype: str) -> bool:
	"""True when user permissions or owner-only rules narrow what this user can read."""
	from frappe.permissions import get_role_permissions, get_user_permissions

	if frappe.session.user == "Administrator":
		return False
	# DocTypes with a permission_query_conditions hook (ToDo, Event, Note, Employee ...) narrow rows in code
	if doctype in (frappe.get_hooks("permission_query_conditions") or {}):
		return True
	if get_user_permissions(frappe.session.user):
		return True
	# Frappe's own evaluation: "read" appears under if_owner only when read is granted to owners alone
	return "read" in (get_role_permissions(frappe.get_meta(doctype)).get("if_owner") or {})


@frappe.whitelist(methods=["POST"])
def set_user_preset(preset: str | None = None) -> dict:
	"""Save the current user's colour preset (empty = follow the site default).

	Returns the new palette CSS so the desk can restyle instantly without a reload.
	"""
	from aura_theme import boot, colors

	if frappe.session.user == "Guest":
		frappe.throw(frappe._("Please sign in to choose a theme."), frappe.PermissionError)
	if not boot.allow_user_theme():
		frappe.throw(frappe._("Choosing a theme is turned off by your administrator."), frappe.PermissionError)

	if not preset:
		frappe.defaults.clear_user_default(boot.PREF_KEY)
	elif preset in colors.PRESETS:
		frappe.defaults.set_user_default(boot.PREF_KEY, preset)
	else:
		frappe.throw(frappe._("Unknown colour preset: {0}").format(preset))

	settings = boot.get_settings()
	return {"preset": settings["preset"], "user_preset": settings["user_preset"], "css": settings["css"]}


def _names(value) -> list:
	"""Workspace names from a list (or its JSON), cleaned; anything else is empty."""
	try:
		value = frappe.parse_json(value) if isinstance(value, str) else value
	except Exception:
		return []
	if not isinstance(value, list):
		return []
	return list(dict.fromkeys(v for v in value if isinstance(v, str) and 0 < len(v) <= 140))[:MAX_MENU_PREFS]


def get_menu_prefs() -> dict:
	"""The current user's pinned and hidden sidebar modules."""
	try:
		stored = frappe.parse_json(frappe.defaults.get_user_default(MENU_PREFS_KEY) or "{}")
	except Exception:
		stored = {}
	if not isinstance(stored, dict):
		stored = {}
	return {"pinned": _names(stored.get("pinned")), "hidden": _names(stored.get("hidden"))}


@frappe.whitelist(methods=["POST"])
def set_menu_prefs(pinned=None, hidden=None) -> dict:
	"""Save the current user's pinned and hidden modules. "Home" cannot be hidden."""
	if frappe.session.user == "Guest":
		frappe.throw(frappe._("Please sign in."), frappe.PermissionError)
	pinned = _names(pinned)
	hidden = [n for n in _names(hidden) if n != "Home" and n not in pinned]
	prefs = {"pinned": pinned, "hidden": hidden}
	if pinned or hidden:
		frappe.defaults.set_user_default(MENU_PREFS_KEY, frappe.as_json(prefs, indent=None))
	else:
		frappe.defaults.clear_user_default(MENU_PREFS_KEY)
	return prefs
