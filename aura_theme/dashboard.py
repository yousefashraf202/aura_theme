"""Per-user home dashboard data.

Everything here runs as the signed-in user and respects permissions: lists go through
get_list / has_permission, and counts only cover documents the user can open.
"""

import json
from urllib.parse import quote

import frappe
from frappe import _
from frappe.utils import add_days, add_months, date_diff, get_datetime, getdate, nowdate, strip_html

from aura_theme.api import safe_url
from aura_theme.api import slug as _slug

GS_KEY = "aura_getting_started_dismissed"
MAX_ITEMS = 25
DRAFTS_TTL = 300  # covers changes made without document events (direct database writes)

# Document types a business user typically creates; filtered by what the user may create.
QUICK_CANDIDATES = [
	"Sales Invoice", "Sales Order", "Quotation", "Customer", "Lead", "Opportunity",
	"Purchase Invoice", "Purchase Order", "Supplier", "Material Request", "Payment Entry",
	"Journal Entry", "Delivery Note", "Purchase Receipt", "Stock Entry", "Item",
	"Employee", "Leave Application", "Expense Claim", "Attendance", "Task", "Issue",
	"Project", "Timesheet", "Work Order", "BOM", "Asset", "Event", "Note", "ToDo",
]

# Defaults for users who have not created anything yet, by role
ROLE_DEFAULTS = {
	"Sales User": ["Sales Invoice", "Customer", "Quotation", "Sales Order", "Lead"],
	"Sales Manager": ["Sales Invoice", "Quotation", "Sales Order", "Customer", "Opportunity"],
	"Accounts User": ["Sales Invoice", "Purchase Invoice", "Payment Entry", "Journal Entry"],
	"Accounts Manager": ["Journal Entry", "Payment Entry", "Sales Invoice", "Purchase Invoice"],
	"Purchase User": ["Purchase Order", "Supplier", "Purchase Invoice", "Material Request"],
	"Stock User": ["Stock Entry", "Item", "Delivery Note", "Purchase Receipt"],
	"HR User": ["Employee", "Leave Application", "Attendance", "Expense Claim"],
	"Projects User": ["Task", "Project", "Timesheet", "Issue"],
	"System Manager": ["Customer", "Item", "Sales Invoice", "Task"],
}


@frappe.whitelist()
@frappe.read_only()
def get_dashboard() -> dict:
	user = frappe.session.user
	if user == "Guest":
		frappe.throw(_("Please sign in."), frappe.PermissionError)

	cache_key = f"aura_dash:{user}:{frappe.local.lang}"
	cached = frappe.cache.get_value(cache_key)
	if cached:
		return cached
	out = _build_dashboard(user)
	frappe.cache.set_value(cache_key, out, expires_in_sec=45)  # short: it is a live to-do list
	return out


def _build_dashboard(user) -> dict:
	today = getdate(nowdate())
	todos = _todos(user, today)
	approvals = _approvals()
	drafts = _drafts(user)
	mentions = _mentions(user)
	shared = _shared(user)

	items = todos["items"] + approvals["items"] + mentions["items"] + drafts["items"] + shared["items"]
	items.sort(key=lambda i: (-i["score"], i.get("sort") or ""))
	items = items[:MAX_ITEMS]

	counts = {
		"todos": todos["open"],
		"approvals": approvals["count"],
		"drafts": drafts["count"],
		"mentions": mentions["count"],
		"shared": shared["count"],
	}
	pending = sum(counts.values())

	pending_by_type = [
		{"label": _("ToDos"), "value": counts["todos"]},
		{"label": _("Approvals"), "value": counts["approvals"]},
		{"label": _("Drafts"), "value": counts["drafts"]},
		{"label": _("Mentions"), "value": counts["mentions"]},
		{"label": _("Shared"), "value": counts["shared"]},
	]

	out = {
		"user": {"first_name": frappe.db.get_value("User", user, "first_name") or user},
		"today": str(today),
		"pending": pending,
		"counts": counts,
		"overdue": todos["overdue"],
		"cards": {
			"todos": {
				"count": todos["open"],
				"overdue": todos["overdue"],
				"route": f"/app/todo?allocated_to={quote(user)}&status=Open",
			},
			"approvals": {"count": approvals["count"], "groups": approvals["groups"]},
			"drafts": {"count": drafts["count"], "groups": drafts["groups"]},
			"inbox": {
				"mentions": mentions["count"],
				"shared": shared["count"],
				"groups": shared["groups"],
				"mentions_route": f"/app/notification-log?type=Mention&for_user={quote(user)}&read=0",
			},
		},
		"items": items,
		"pending_by_type": [p for p in pending_by_type if p["value"]],
		"due_week": todos["week"],
		"quick_create": _quick_create(user),
		"getting_started": _getting_started(user),
	}

	if not pending:
		out["fallback"] = _fallback(user)
	return out


# ---------- sources ----------


def _form(doctype: str, name: str) -> str:
	return f"/app/{_slug(doctype)}/{quote(str(name))}"


def _in_filter_route(doctype: str, names: list[str]) -> str:
	return f"/app/{_slug(doctype)}?name={quote(json.dumps(['in', names]))}"


def _group(rows, key_dt="doctype", key_name="name"):
	"""[{doctype, count, route}] with a route to the list filtered to exactly those documents."""
	by = {}
	for r in rows:
		by.setdefault(r[key_dt], []).append(r[key_name])
	groups = [
		{"doctype": dt, "label": _(dt), "count": len(names), "route": _in_filter_route(dt, names[:100])}
		for dt, names in by.items()
	]
	return sorted(groups, key=lambda g: -g["count"])[:6]


def _readable(doctype, name):
	try:
		return frappe.has_permission(doctype, "read", doc=name)
	except Exception:
		return False


def _todos(user, today):
	rows = frappe.get_all(
		"ToDo",
		filters={"allocated_to": user, "status": "Open"},
		fields=["name", "description", "date", "priority", "reference_type", "reference_name", "creation"],
		order_by="date is null, date asc, creation desc",
		limit_page_length=MAX_ITEMS,
	)
	# the figures are counted in the database, so they do not stop at the rows listed
	mine = {"allocated_to": user, "status": "Open"}
	total = frappe.db.count("ToDo", mine)
	overdue = frappe.db.count("ToDo", {**mine, "date": ["<", today]})
	week = {"labels": [_("Overdue")], "values": [overdue]}
	for i in range(7):
		d = add_days(today, i)
		week["labels"].append(_("Today") if i == 0 else getdate(d).strftime("%a %d"))
		week["values"].append(0)
	for r in frappe.get_all(
		"ToDo",
		filters={**mine, "date": ["between", [today, add_days(today, 6)]]},
		fields=["date", "count(name) as c"],
		group_by="date",
		order_by="date asc",
	):
		if r.date and 0 <= date_diff(r.date, today) <= 6:
			week["values"][1 + date_diff(r.date, today)] = r.c

	items = []
	for r in rows:
		due = getdate(r.date) if r.date else None
		late = bool(due and due < today)
		if late:
			score, note = 100 + min(date_diff(today, due), 30), _("Overdue by {0} days").format(date_diff(today, due))
		elif due == today:
			score, note = 90, _("Due today")
		elif due and date_diff(due, today) <= 7:
			score, note = 60 - date_diff(due, today), _("Due {0}").format(due.strftime("%d %b"))
		else:
			score, note = 35, _("Assigned to you")

		route = _form("ToDo", r.name)
		if r.reference_type and r.reference_name and _readable(r.reference_type, r.reference_name):
			route = _form(r.reference_type, r.reference_name)
		items.append(
			{
				"kind": "todo",
				"overdue": late,
				"title": (strip_html(r.description or "") or r.name)[:90],
				"meta": f"{_(r.reference_type)} {r.reference_name}" if r.reference_type else "ToDo",
				"note": note,
				"route": route,
				"score": score,
				"sort": str(r.date or "9999"),
			}
		)
	return {"open": total, "overdue": overdue, "items": items, "week": week}


def _approvals():
	try:
		rows = frappe.get_list(
			"Workflow Action",
			filters={"status": "Open"},
			fields=["reference_doctype", "reference_name", "workflow_state", "creation"],
			order_by="creation asc",
			limit_page_length=150,
		)
	except frappe.PermissionError:
		rows = []
	seen, uniq = set(), []
	for r in rows:
		k = (r.reference_doctype, r.reference_name)
		if k in seen or not _readable(*k):
			continue
		seen.add(k)
		uniq.append(r)

	items = [
		{
			"kind": "approval",
			"title": f"{_(r.reference_doctype)} {r.reference_name}",
			"meta": r.workflow_state or "",
			"note": _("Waiting for your approval"),
			"route": _form(r.reference_doctype, r.reference_name),
			"score": 80,
			"sort": str(r.creation),
		}
		for r in uniq[:MAX_ITEMS]
	]
	groups = _group([{"doctype": r.reference_doctype, "name": r.reference_name} for r in uniq])
	return {"count": len(uniq), "items": items, "groups": groups}


def _drafts_key(user):
	return f"aura_drafts:{user}:"


def _can_list_drafts(doctype) -> bool:
	try:
		return bool(frappe.has_permission(doctype, "read"))
	except Exception:
		frappe.logger("aura_theme").error("aura_theme: draft permission check failed for %s", doctype, exc_info=True)
		frappe.clear_last_message()
		return False


def _draft_counts(user) -> dict:
	"""{doctype: this user's drafts}, cached until one of their submittable documents changes."""
	counts = frappe.cache.get_value(_drafts_key(user), expires=True)
	if counts is not None:
		return counts

	doctypes = frappe.get_all(
		"DocType",
		filters={"is_submittable": 1, "istable": 0, "issingle": 0, "is_virtual": 0},
		pluck="name",
		limit_page_length=300,
	)
	counts = _count_drafts(user, [dt for dt in doctypes if _can_list_drafts(dt)])
	frappe.cache.set_value(_drafts_key(user), counts, expires_in_sec=DRAFTS_TTL)
	return counts


def _count_drafts(user, doctypes) -> dict:
	"""One UNION ALL round trip instead of one query per DocType; keeps the order of `doctypes`."""
	if not doctypes:
		return {}
	query = " union all ".join(
		f"select %s, count(*) from `tab{dt}` where `owner` = %s and `docstatus` = 0" for dt in doctypes
	)
	try:
		found = dict(frappe.db.sql(query, [value for dt in doctypes for value in (dt, user)]))
	except Exception:
		# one broken table must not hide every count: ask one at a time and skip the bad one
		frappe.logger("aura_theme").error("aura_theme: combined draft count failed", exc_info=True)
		frappe.clear_last_message()
		found = {}
		for dt in doctypes:
			try:
				found[dt] = frappe.db.count(dt, {"owner": user, "docstatus": 0})
			except Exception:
				frappe.logger("aura_theme").error("aura_theme: draft count failed for %s", dt, exc_info=True)
				frappe.clear_last_message()
	return {dt: found[dt] for dt in doctypes if found.get(dt)}


def clear_draft_counts(doc, method=None):
	"""doc_events "*": drop the owner's cached counts. Runs on every save, so it is cheap and never raises."""
	try:
		if not doc.meta.is_submittable:
			return
		key = _drafts_key(doc.owner)
		frappe.cache.delete_value(key)
		# again after commit: a dashboard built in between would have cached the old numbers
		frappe.db.after_commit.add(lambda: frappe.cache.delete_value(key))
	except Exception:
		frappe.logger("aura_theme").error("aura_theme: could not clear draft counts", exc_info=True)


def _drafts(user):
	# checked again on every build: a cached count must not outlive the permission to see it
	counts = {dt: n for dt, n in _draft_counts(user).items() if _can_list_drafts(dt)}

	groups = [
		{
			"doctype": dt,
			"label": _(dt),
			"count": n,
			"route": f"/app/{_slug(dt)}?docstatus=0&owner={quote(user)}",
		}
		for dt, n in sorted(counts.items(), key=lambda x: -x[1])[:6]
	]
	items = []
	for dt in list(counts)[:8]:
		for r in frappe.get_all(
			dt, filters={"owner": user, "docstatus": 0}, fields=["name", "modified"], order_by="modified desc", limit_page_length=4
		):
			items.append(
				{
					"kind": "draft",
					"title": f"{_(dt)} {r.name}",
					"meta": _("Draft"),
					"note": _("Not submitted yet"),
					"route": _form(dt, r.name),
					"score": 50,
					"sort": str(r.modified),
				}
			)
	return {"count": sum(counts.values()), "items": items[:MAX_ITEMS], "groups": groups}


def _mentions(user):
	filters = {"for_user": user, "type": "Mention", "read": 0}
	rows = frappe.get_all(
		"Notification Log",
		filters=filters,
		fields=["subject", "document_type", "document_name", "from_user", "creation"],
		order_by="creation desc",
		limit_page_length=50,
	)
	items = []
	for r in rows:
		if not (r.document_type and r.document_name):
			continue
		items.append(
			{
				"kind": "mention",
				"title": (strip_html(r.subject or "") or f"{r.document_type} {r.document_name}")[:90],
				"meta": f"{_(r.document_type)} {r.document_name}",
				"note": _("Mentioned you"),
				"route": _form(r.document_type, r.document_name),
				"score": 70,
				"sort": str(r.creation),
			}
		)
	return {"count": frappe.db.count("Notification Log", filters), "items": items[:MAX_ITEMS]}


def _shared(user):
	rows = frappe.get_all(
		"DocShare",
		filters={"user": user, "read": 1},
		fields=["share_doctype", "share_name", "creation"],
		order_by="creation desc",
		limit_page_length=80,
	)
	# shares beyond this page are counted without a per-document check
	unlisted = frappe.db.count("DocShare", {"user": user, "read": 1}) - len(rows)
	rows = [r for r in rows if _readable(r.share_doctype, r.share_name)]
	items = [
		{
			"kind": "shared",
			"title": f"{_(r.share_doctype)} {r.share_name}",
			"meta": "",
			"note": _("Shared with you"),
			"route": _form(r.share_doctype, r.share_name),
			"score": 30,
			"sort": str(r.creation),
		}
		for r in rows[:MAX_ITEMS]
	]
	return {
		"count": len(rows) + max(unlisted, 0),
		"items": items,
		"groups": _group([{"doctype": r.share_doctype, "name": r.share_name} for r in rows]),
	}


# ---------- quick create ----------


def _quick_create(user):
	cache_key = f"aura_quick_create:{user}:{frappe.local.lang}"
	cached = frappe.cache.get_value(cache_key)
	if cached:
		return cached

	since = add_months(nowdate(), -3)
	scored = []
	for dt in QUICK_CANDIDATES:
		if not frappe.db.exists("DocType", dt) or not frappe.has_permission(dt, "create"):
			continue
		try:
			n = frappe.db.count(dt, {"owner": user, "creation": [">", since]})
		except Exception:
			frappe.logger("aura_theme").error("aura_theme: quick create count failed for %s", dt, exc_info=True)
			frappe.clear_last_message()
			continue
		scored.append((dt, n))

	allowed = {dt for dt, _n in scored}
	ordered = [dt for dt, n in sorted(scored, key=lambda x: -x[1]) if n]

	# top up with role defaults for people who have not created much yet
	roles = frappe.get_roles(user)
	for role, defaults in ROLE_DEFAULTS.items():
		if role in roles:
			ordered += [d for d in defaults if d in allowed and d not in ordered]
	ordered += [dt for dt, _n in scored if dt not in ordered]

	out = [{"doctype": dt, "label": _(dt), "route": f"/app/{_slug(dt)}/new"} for dt in ordered[:6]]
	frappe.cache.set_value(cache_key, out, expires_in_sec=3600)
	return out


# ---------- no-pending-work dashboard ----------


def _fallback(user):
	month_start = getdate(nowdate()).replace(day=1)
	roles = frappe.get_roles(user)
	order = []
	for role, defaults in ROLE_DEFAULTS.items():
		if role in roles:
			order += [d for d in defaults if d not in order]
	order += [d for d in QUICK_CANDIDATES if d not in order]

	cards = []
	for dt in order:
		if len(cards) >= 8:
			break
		if not frappe.db.exists("DocType", dt):
			continue
		meta = frappe.get_meta(dt)
		if meta.issingle or meta.istable or not frappe.has_permission(dt, "read"):
			continue
		try:
			total = frappe.get_list(dt, fields=["count(name) as c"])[0].c
			month = frappe.get_list(dt, filters={"creation": [">=", month_start]}, fields=["count(name) as c"])[0].c
		except Exception:
			frappe.logger("aura_theme").error("aura_theme: fallback count failed for %s", dt, exc_info=True)
			frappe.clear_last_message()
			continue
		cards.append({"doctype": dt, "label": _(dt), "total": total, "month": month, "route": f"/app/{_slug(dt)}"})

	charts = []
	try:
		for c in frappe.get_list(
			"Dashboard Chart",
			filters={"is_public": 1, "chart_type": ["in", ["Count", "Sum", "Average", "Group By"]]},
			fields=["name", "chart_name", "document_type", "type", "color"],
			limit_page_length=30,
		):
			if c.document_type and not frappe.has_permission(c.document_type, "read"):
				continue
			charts.append({"name": c.name, "title": _(c.chart_name or c.name), "type": (c.type or "Bar").lower(), "color": c.color})
			if len(charts) >= 4:
				break
	except Exception:
		frappe.logger("aura_theme").error("aura_theme: fallback charts failed", exc_info=True)
		frappe.clear_last_message()

	recent = frappe.get_all(
		"Activity Log",
		filters={"user": user, "reference_doctype": ["is", "set"]},
		fields=["reference_doctype", "reference_name", "creation"],
		order_by="creation desc",
		limit_page_length=30,
	)
	seen, recents = set(), []
	for r in recent:
		k = (r.reference_doctype, r.reference_name)
		if k in seen or not _readable(*k):
			continue
		seen.add(k)
		recents.append({"title": f"{_(r.reference_doctype)} {r.reference_name}", "route": _form(*k)})
		if len(recents) >= 6:
			break
	return {"cards": cards, "charts": charts, "recent": recents}


# ---------- getting started ----------


def _getting_started(user):
	if frappe.defaults.get_user_default(GS_KEY, user):
		return {"show": False}

	boards = []
	try:
		allowed_modules = set(frappe.get_user().allow_modules or [])
		roles = set(frappe.get_roles(user))
		for m in frappe.get_all(
			"Module Onboarding", filters={"is_complete": 0}, fields=["name", "title", "subtitle", "module"]
		):
			doc = frappe.get_doc("Module Onboarding", m.name)
			if not (set(doc.get_allowed_roles()) & roles) and m.module not in allowed_modules:
				continue
			steps = [_step(s) for s in doc.get_steps()]
			boards.append(
				{
					"title": _(m.title),
					"subtitle": _(m.subtitle or ""),
					"module": m.module,
					"done": sum(1 for s in steps if s["done"]),
					"steps": steps,
				}
			)
			if len(boards) >= 3:
				break
	except Exception:
		frappe.logger("aura_theme").error("aura_theme: getting started boards failed", exc_info=True)
		frappe.clear_last_message()
	return {"show": True, "boards": boards}


def _step(s):
	route, video = None, None
	if s.action == "Create Entry" and s.reference_document:
		route = f"/app/{_slug(s.reference_document)}/new"
	elif s.action in ("Update Settings", "Show Form Tour") and s.reference_document:
		route = f"/app/{_slug(s.reference_document)}" + ("" if s.is_single else "/new")
	elif s.action == "View Report" and s.reference_report:
		route = f"/app/query-report/{quote(s.reference_report)}"
	elif s.action == "Go to Page" and s.path:
		route = "/app/" + s.path.lstrip("/")
	elif s.action == "Watch Video":
		video = safe_url(s.video_url)
	return {
		"title": _(s.title),
		"done": bool(s.is_complete or s.is_skipped),
		"route": route,
		"video": video,
	}


@frappe.whitelist(methods=["POST"])
def dismiss_getting_started() -> None:
	if frappe.session.user == "Guest":
		return
	frappe.defaults.set_user_default(GS_KEY, "1")
	frappe.cache.delete_keys(f"aura_dash:{frappe.session.user}:")
