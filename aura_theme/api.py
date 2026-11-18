import re

import frappe
from frappe.rate_limiter import rate_limit
from frappe.utils import cint

MAX_DOCTYPES = 150  # per menu build (server side, from workspace content)
MAX_DOCTYPES_API = 60  # per call from the browser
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


@frappe.whitelist()
@rate_limit(limit=300, seconds=60)
@frappe.read_only()
def get_doctype_counts(doctypes) -> dict:
	"""Record counts for the sidebar badges.

	Permission aware: only DocTypes the user may read are returned, and users with
	row-level restrictions get counts through get_list so they never see totals
	for rows they cannot open. Unrestricted users get a cheap, cached COUNT(*).
	"""
	try:
		doctypes = frappe.parse_json(doctypes) or []
	except Exception:
		return {}
	return counts_for(doctypes, limit=MAX_DOCTYPES_API)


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
