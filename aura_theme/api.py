import frappe
from frappe.utils import cint

MAX_DOCTYPES = 150
CAP = 10000  # counts above this are shown as "10K+"


@frappe.whitelist()
@frappe.read_only()
def get_doctype_counts(doctypes) -> dict:
	"""Record counts for the sidebar badges.

	Permission aware: only DocTypes the user may read are returned, and users with
	row-level restrictions get counts through get_list so they never see totals
	for rows they cannot open. Unrestricted users get a cheap, cached COUNT(*).
	"""
	return counts_for(frappe.parse_json(doctypes) or [])


def counts_for(doctypes) -> dict:
	if not isinstance(doctypes, list):
		return {}

	counts = {}
	for dt in list(dict.fromkeys(doctypes))[:MAX_DOCTYPES]:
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
	from frappe.permissions import get_user_permissions

	if frappe.session.user == "Administrator":
		return False
	# DocTypes with a permission_query_conditions hook (ToDo, Event, Note, Employee ...) narrow rows in code
	if doctype in (frappe.get_hooks("permission_query_conditions") or {}):
		return True
	if get_user_permissions(frappe.session.user):
		return True
	roles = frappe.get_roles()
	perms = frappe.get_all(
		"Custom DocPerm" if frappe.db.exists("Custom DocPerm", {"parent": doctype}) else "DocPerm",
		filters={"parent": doctype, "permlevel": 0, "read": 1, "role": ["in", roles]},
		fields=["if_owner"],
	)
	return not any(not p.if_owner for p in perms)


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
