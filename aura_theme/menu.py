"""Second-sidebar menu and per-module dashboard data.

get_workspace_menu is a light replacement for frappe.desk.desktop.get_desktop_page: it
builds only what the sidebar needs (shortcuts and link cards), skipping charts, number
cards and onboarding, adds record counts in the same response, and is cached per user.
"""

import json
from datetime import timedelta
from urllib.parse import quote

import frappe
from frappe import _
from frappe.utils import add_days, cint, getdate, nowdate

from aura_theme.api import counts_for, safe_url
from aura_theme.api import slug as _slug

MENU_TTL = 600
DASH_TTL = 300


def clear_cache(doc=None, method=None):
	for prefix in ("aura_menu:", "aura_mod:"):
		frappe.cache.delete_keys(prefix)


def clear_all_user_caches(doc=None, method=None):
	"""Permissions changed site-wide: drop every user's cached menus, dashboards and quick-create."""
	for prefix in ("aura_menu:", "aura_mod:", "aura_dash:", "aura_quick_create:", "aura_drafts:"):
		frappe.cache.delete_keys(prefix)


def clear_user_cache(doc=None, method=None):
	"""Roles or user permissions changed: drop that user's cached menus, dashboards and counts."""
	user = doc.get("user") if doc and doc.doctype == "User Permission" else doc and doc.name
	if not user:
		return
	for prefix in ("aura_menu", "aura_mod", "aura_dash", "aura_quick_create", "aura_drafts"):
		frappe.cache.delete_keys(f"{prefix}:{user}:")


def _workspace(page):
	"""Validated Desk Workspace object for the current user, or PermissionError."""
	from frappe.desk.desktop import Workspace

	try:
		page = frappe.parse_json(page)
	except Exception:
		page = None
	name = page.get("name") if isinstance(page, dict) else page
	if not name or not isinstance(name, str) or not frappe.db.exists("Workspace", name):
		frappe.throw(_("Workspace not found"), frappe.DoesNotExistError)
	doc = frappe.get_cached_doc("Workspace", name)
	if not doc.public and doc.for_user != frappe.session.user:
		raise frappe.PermissionError
	ws = Workspace({"name": doc.name, "title": doc.title, "public": doc.public})
	if not (ws.workspace_manager or ws.is_permitted()):
		raise frappe.PermissionError
	return ws


@frappe.whitelist()
@frappe.read_only()
def get_workspace_menu(page, with_counts=1) -> dict:
	"""with_counts=0 (background prefetch) leaves the record counts out: they are the expensive part."""
	with_counts = cint(with_counts)
	ws = _workspace(page)
	key = f"aura_menu:{frappe.session.user}:{frappe.local.lang}:{ws.page_name}"
	cached = frappe.cache.get_value(key)
	if cached:
		return cached
	if not with_counts:
		# a cached full menu (above) serves both; a menu without counts is kept apart
		key += ":nocounts"
		cached = frappe.cache.get_value(key)
		if cached:
			return cached

	shortcuts = [
		{k: s.get(k) for k in ("label", "type", "link_to", "doc_view", "url")}
		for s in ws.get_shortcuts()
		if s.get("link_to") or s.get("url")
	]
	for s in shortcuts:
		s["url"] = safe_url(s["url"])
	cards = []
	for c in ws.get_links():
		links = [
			{
				k: l.get(k)
				for k in ("label", "type", "link_type", "link_to", "doctype", "is_query_report", "report_ref_doctype", "url")
			}
			for l in c.get("links", [])
			if l.get("link_to") and l.get("type") != "Card Break"
		]
		for l in links:
			l["url"] = safe_url(l["url"])
		if links:
			cards.append({"label": c.get("label"), "links": links})

	doctypes = [s["link_to"] for s in shortcuts if s["type"] == "DocType"]
	doctypes += [l["link_to"] for c in cards for l in c["links"] if l["link_type"] == "DocType"]
	out = {
		"shortcuts": {"items": shortcuts},
		"cards": {"items": cards},
		"counts": counts_for(list(dict.fromkeys(doctypes))) if with_counts else {},
	}
	frappe.cache.set_value(key, out, expires_in_sec=MENU_TTL)
	return out


# ---------- per-module dashboard ----------

PERIODS = ("month", "30d", "quarter", "year")
DATE_FIELDS = ("posting_date", "transaction_date", "start_date", "date")
AMOUNT_FIELDS = ("base_grand_total", "grand_total", "base_paid_amount", "paid_amount", "total_amount")

# semantic colours for status charts; anything unknown falls back to the palette
STATUS_COLORS = {
	"paid": "#10B981", "completed": "#10B981", "submitted": "#10B981", "closed": "#10B981",
	"approved": "#10B981", "delivered": "#10B981", "billed": "#10B981", "active": "#10B981",
	"unpaid": "#F59E0B", "pending": "#F59E0B", "open": "#F59E0B", "to bill": "#F59E0B",
	"to deliver": "#F59E0B", "to deliver and bill": "#F59E0B", "partly paid": "#F59E0B",
	"overdue": "#EF4444", "cancelled": "#EF4444", "rejected": "#EF4444", "expired": "#EF4444",
	"draft": "#9CA3AF", "return": "#3B82F6", "credit note issued": "#3B82F6",
}
PALETTE = ["#0388F7", "#F59E0B", "#10B981", "#8B5CF6", "#EF4444", "#06B6D4", "#EC4899", "#84CC16"]


def _period_bounds(period, today):
	import datetime as dt

	if period == "30d":
		start = add_days(today, -29)
		prev_end = add_days(start, -1)
		prev_start = add_days(prev_end, -29)
	elif period == "quarter":
		start = dt.date(today.year, ((today.month - 1) // 3) * 3 + 1, 1)
		prev_end = add_days(start, -1)
		prev_start = dt.date(prev_end.year, ((prev_end.month - 1) // 3) * 3 + 1, 1)
	elif period == "year":
		start = dt.date(today.year, 1, 1)
		prev_end = add_days(start, -1)
		prev_start = dt.date(today.year - 1, 1, 1)
	else:
		start = today.replace(day=1)
		prev_end = add_days(start, -1)
		prev_start = prev_end.replace(day=1)
	return start, prev_start, prev_end


def _sum(doctype, field, filters):
	try:
		r = frappe.get_list(doctype, filters=filters, fields=[f"sum({field}) as s"])
		return float(r[0].s or 0) if r else 0.0
	except Exception:
		frappe.logger("aura_theme").error("aura_theme: sum failed for %s", doctype, exc_info=True)
		frappe.clear_last_message()
		return 0.0


def _company():
	"""(name, currency) of the user's default company, or (None, None)."""
	try:
		company = frappe.defaults.get_user_default("Company")
		currency = company and frappe.db.get_value("Company", company, "default_currency")
		return (company, currency) if currency else (None, None)
	except Exception:
		frappe.logger("aura_theme").error("aura_theme: default company lookup failed", exc_info=True)
		frappe.clear_last_message()
		return (None, None)


def _amount_field(meta):
	"""The first amount field that can be added up: one held in each document's own currency cannot."""
	for field in AMOUNT_FIELDS:
		if not meta.has_field(field):
			continue
		if not field.startswith("base_") and (meta.has_field("currency") or meta.has_field(f"{field}_currency")):
			continue
		return field
	return None


def _company_filter(meta, company):
	return {"company": company} if company and meta.has_field("company") else {}


def _owing_filter(meta, company, currency):
	"""outstanding_amount is held in the party's account currency: add up the company-currency rows only."""
	out = _company_filter(meta, company)
	if currency and meta.has_field("party_account_currency"):
		out["party_account_currency"] = currency
	return out


def _count(doctype, filters):
	try:
		return frappe.get_list(doctype, filters=filters, fields=["count(name) as c"])[0].c
	except Exception:
		frappe.logger("aura_theme").error("aura_theme: count failed for %s", doctype, exc_info=True)
		frappe.clear_last_message()
		return 0


def _month_starts(today, n=6):
	import datetime as dt

	out, y, m = [], today.year, today.month
	for _i in range(n):
		out.append(dt.date(y, m, 1))
		m -= 1
		if m == 0:
			m, y = 12, y - 1
	return list(reversed(out))


@frappe.whitelist()
@frappe.read_only()
def get_module_dashboard(page, period="month") -> dict:
	ws = _workspace(page)
	period = period if period in PERIODS else "month"
	company, company_currency = _company()
	key = f"aura_mod:{frappe.session.user}:{frappe.local.lang}:{ws.page_name}:{period}:{company or ''}"
	cached = frappe.cache.get_value(key)
	if cached:
		return cached

	menu = get_workspace_menu(page)
	candidates = []
	for s in menu["shortcuts"]["items"]:
		if s["type"] == "DocType":
			candidates.append(s["link_to"])
	for c in menu["cards"]["items"]:
		candidates += [l["link_to"] for l in c["links"] if l["link_type"] == "DocType"]
	candidates = list(dict.fromkeys(candidates))[:20]

	today = getdate(nowdate())
	start, prev_start, prev_end = _period_bounds(period, today)
	currency = company_currency or frappe.db.get_default("currency") or ""
	docs, masters = [], []

	for dt in candidates:
		try:
			meta = frappe.get_meta(dt)
			if meta.issingle or meta.istable or meta.is_virtual or not frappe.has_permission(dt, "read"):
				continue
			total = _count(dt, {})
			date_field = next((f for f in DATE_FIELDS if meta.has_field(f)), None)
			is_doc = bool(meta.is_submittable or date_field in ("posting_date", "transaction_date"))
		except Exception:
			frappe.logger("aura_theme").error("aura_theme: module dashboard skipped %s", dt, exc_info=True)
			frappe.clear_last_message()
			continue

		base = {
			"doctype": dt, "label": _(dt), "total": total, "route": f"/app/{_slug(dt)}",
			"new": f"/app/{_slug(dt)}/new" if frappe.has_permission(dt, "create") else None,
		}
		if not is_doc:
			if total:
				masters.append(base)
			continue

		field = date_field or "creation"
		live = {"docstatus": ["<", 2]}
		cur = _count(dt, {**live, field: [">=", start]})
		prev = _count(dt, {**live, field: ["between", [prev_start, prev_end]]})
		docs.append({**base, "period": cur, "prev": prev, "date_field": field})

	# Only the six most active documents get the expensive figures
	docs.sort(key=lambda x: (x["period"], x["total"]), reverse=True)
	docs = docs[:6]
	for d in docs:
		dt, field = d["doctype"], d["date_field"]
		meta = frappe.get_meta(dt)
		live = {"docstatus": ["<", 2]}
		series = [0] * 30
		first = add_days(today, -29)
		# one row per day; "creation" and other datetime fields are grouped by their date
		df = meta.get_field(field)
		day = field if df and df.fieldtype == "Date" else f"date({field})"
		for r in frappe.get_list(
			dt,
			filters={**live, field: ["between", [first, today]]},
			fields=[f"{day} as d", "count(name) as c"],
			group_by=day,
			order_by="d asc",
			limit_page_length=0,
		):
			i = (getdate(r.d) - first).days
			if 0 <= i < 30:
				series[i] = r.c
		d["series"] = series
		amount = _amount_field(meta)
		sub = {"docstatus": 1} if meta.is_submittable else {"docstatus": ["<", 2]}
		money = {**sub, **_company_filter(meta, company)}
		if amount:
			d["amount_field"] = amount
			d["amount"] = _sum(dt, amount, {**money, field: [">=", start]})
			d["amount_prev"] = _sum(dt, amount, {**money, field: ["between", [prev_start, prev_end]]})
		if meta.has_field("outstanding_amount"):
			owing = {**sub, "outstanding_amount": [">", 0]}
			d["outstanding"] = _sum(
				dt, "outstanding_amount", {**owing, **_owing_filter(meta, company, company_currency)}
			)
			if meta.has_field("due_date"):
				d["overdue"] = _count(dt, {**owing, "due_date": ["<", today]})
		if meta.is_submittable:
			d["drafts"] = _count(dt, {"docstatus": 0})
	masters.sort(key=lambda x: -x["total"])
	masters = masters[:10]

	out = {
		"title": _(ws.page_title),
		"period": period,
		"currency": currency,
		"docs": docs,
		"masters": masters,
		"highlights": _highlights(docs, currency),
		"trend": _trend(docs, today),
		"value_by_month": _value_by_month(docs, today, company),
		"status_charts": _status_charts(docs),
		"attention": _attention(docs, today, company, company_currency),
		"recent": _recent(docs),
	}
	w = _workspace_widgets(ws)
	out["widget_charts"] = w["charts"]
	out["number_cards"] = w["cards"]
	frappe.cache.set_value(key, out, expires_in_sec=DASH_TTL)
	return out


def _pct(cur, prev):
	if prev:
		return round(100 * (cur - prev) / prev)
	return None if not cur else 100


def _highlights(docs, currency):
	"""Headline tiles: value, outstanding and overdue for the module's main documents."""
	tiles = []
	for d in docs:
		if "amount" in d and d["amount"] and len([t for t in tiles if t["kind"] == "money"]) < 2:
			tiles.append(
				{
					"kind": "money", "label": _("{0} value").format(d["label"]), "value": d["amount"],
					"delta": _pct(d["amount"], d.get("amount_prev", 0)), "route": d["route"], "tone": "primary",
				}
			)
	for d in docs:
		if d.get("outstanding") and len([t for t in tiles if t["tone"] == "amber"]) < 2:
			tiles.append(
				{
					"kind": "money", "label": _("{0} outstanding").format(d["label"]), "value": d["outstanding"],
					"route": d["route"], "tone": "amber",
				}
			)
		if d.get("overdue") and len([t for t in tiles if t["tone"] == "red"]) < 1:
			tiles.append(
				{
					"kind": "count", "label": _("Overdue {0}").format(d["label"]), "value": d["overdue"],
					"route": d["route"], "tone": "red",
				}
			)
	for d in docs:
		if len(tiles) >= 4:
			break
		tiles.append(
			{
				"kind": "count", "label": _("{0} in period").format(d["label"]), "value": d["period"],
				"delta": _pct(d["period"], d["prev"]), "route": d["route"], "tone": "green",
			}
		)
	return tiles[:4]


def _trend(docs, today):
	top = docs[:3]
	if not top:
		return None
	first = add_days(today, -29)
	labels = [add_days(first, i).strftime("%d %b") for i in range(30)]
	return {"labels": labels, "datasets": [{"name": d["label"], "values": d["series"]} for d in top]}


def _value_by_month(docs, today, company=None):
	for d in docs:
		if not d.get("amount_field"):
			continue
		meta = frappe.get_meta(d["doctype"])
		sub = {"docstatus": 1} if meta.is_submittable else {"docstatus": ["<", 2]}
		sub.update(_company_filter(meta, company))
		months = _month_starts(today)
		values = []
		for i, m in enumerate(months):
			end = add_days(months[i + 1], -1) if i + 1 < len(months) else today
			values.append(_sum(d["doctype"], d["amount_field"], {**sub, d["date_field"]: ["between", [m, end]]}))
		if any(values):
			return {
				"title": _("{0} value by month").format(d["label"]),
				"labels": [m.strftime("%b") for m in months],
				"values": values,
			}
	return None


def _status_charts(docs):
	charts = []
	for d in docs:
		if len(charts) >= 2:
			break
		meta = frappe.get_meta(d["doctype"])
		field = "status" if meta.has_field("status") else ("workflow_state" if meta.has_field("workflow_state") else None)
		if not field or not d["total"]:
			continue
		try:
			rows = frappe.get_list(
				d["doctype"], fields=[field, "count(name) as c"], group_by=field, order_by="c desc", limit_page_length=8
			)
		except Exception:
			frappe.logger("aura_theme").error("aura_theme: status chart failed for %s", d["doctype"], exc_info=True)
			frappe.clear_last_message()
			continue
		rows = [r for r in rows if r.get(field)]
		if len(rows) > 1:
			charts.append(
				{
					"title": _("{0} by status").format(d["label"]),
					"labels": [_(r.get(field)) for r in rows],
					"values": [r.c for r in rows],
					"colors": [
						STATUS_COLORS.get(str(r.get(field)).lower(), PALETTE[i % len(PALETTE)]) for i, r in enumerate(rows)
					],
					"route": d["route"],
				}
			)
	return charts


def _attention(docs, today, company=None, currency=None):
	"""Overdue receivables/payables and drafts that have been sitting for a week."""
	items = []
	week_ago = add_days(today, -7)
	for d in docs:
		dt, meta = d["doctype"], frappe.get_meta(d["doctype"])
		if d.get("overdue"):
			# every overdue document is listed; its amount is shown only where it is in the shown currency
			scope = _owing_filter(meta, company, currency)
			for r in frappe.get_list(
				dt,
				filters={"docstatus": 1, "outstanding_amount": [">", 0], "due_date": ["<", today]},
				fields=["name", "due_date", "outstanding_amount", *scope],
				order_by="due_date asc",
				limit_page_length=3,
			):
				days = (today - getdate(r.due_date)).days
				in_scope = all(r.get(k) == v for k, v in scope.items())
				items.append(
					{
						"tone": "red", "label": d["label"], "name": r.name,
						"note": _("Overdue {0} days").format(days), "amount": r.outstanding_amount if in_scope else None,
						"route": f"/app/{_slug(dt)}/{quote(r.name)}", "rank": 1000 + days,
					}
				)
		if meta.is_submittable and d.get("drafts"):
			for r in frappe.get_list(
				dt,
				filters={"docstatus": 0, "creation": ["<", week_ago]},
				fields=["name", "creation"],
				order_by="creation asc",
				limit_page_length=2,
			):
				days = (today - getdate(r.creation)).days
				items.append(
					{
						"tone": "amber", "label": d["label"], "name": r.name,
						"note": _("Draft for {0} days").format(days),
						"route": f"/app/{_slug(dt)}/{quote(r.name)}", "rank": days,
					}
				)
	items.sort(key=lambda i: -i["rank"])
	return items[:7]


def _recent(docs):
	recent = []
	for d in docs[:5]:
		meta = frappe.get_meta(d["doctype"])
		extra = ["status"] if meta.has_field("status") else []
		for r in frappe.get_list(
			d["doctype"],
			fields=["name", "modified", "modified_by", "docstatus", *extra],
			order_by="modified desc",
			limit_page_length=3,
		):
			recent.append(
				{
					"label": d["label"], "name": r.name, "modified": str(r.modified),
					"by": frappe.db.get_value("User", r.modified_by, "full_name") or r.modified_by,
					"status": _(r.get("status")) if r.get("status") else (_("Draft") if r.docstatus == 0 else ""),
					"route": f"/app/{_slug(d['doctype'])}/{quote(r.name)}",
				}
			)
	recent.sort(key=lambda r: r["modified"], reverse=True)
	return recent[:8]


def _workspace_widgets(ws):
	"""The workspace's own Dashboard Charts and Number Cards that this user may see."""
	charts, cards = [], []
	try:
		blocks = json.loads(ws.doc.content or "[]")
	except Exception:
		frappe.logger("aura_theme").error("aura_theme: invalid workspace content in %s", ws.doc.name, exc_info=True)
		blocks = []

	from frappe.desk.doctype.number_card.number_card import get_result

	for b in blocks:
		d = b.get("data") or {}
		try:
			if b.get("type") == "chart" and len(charts) < 4:
				name = d.get("chart_name")
				if name and frappe.has_permission("Dashboard Chart", doc=name):
					c = frappe.get_cached_doc("Dashboard Chart", name)
					if c.chart_type in ("Count", "Sum", "Average", "Group By"):
						charts.append(
							{"name": c.name, "title": _(c.chart_name), "type": (c.type or "Bar").lower(), "color": c.color}
						)
			elif b.get("type") == "number_card" and len(cards) < 6:
				name = d.get("number_card_name")
				if name and frappe.has_permission("Number Card", doc=name):
					c = frappe.get_cached_doc("Number Card", name)
					if c.type == "Document Type" and c.document_type and frappe.has_permission(c.document_type, "read"):
						value = get_result(c.as_dict(), c.filters_json or "[]")
						cards.append(
							{
								"label": _(c.label),
								"value": value,
								"currency": c.get("function") in ("Sum", "Average") and bool(c.get("aggregate_function_based_on")),
								"route": f"/app/{_slug(c.document_type)}",
							}
						)
		except Exception:
			frappe.logger("aura_theme").error("aura_theme: workspace widget failed: %s", d, exc_info=True)
			frappe.clear_last_message()
	return {"charts": charts, "cards": cards}
