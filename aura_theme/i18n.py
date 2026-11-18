"""Translation coverage: which user-facing names have no translation yet, and a CSV to fill them in.

Strings that ship in the app live in translations/<lang>.csv (loaded by Frappe like any other
app translation), so no Excel/Data Import is needed.
"""
import csv
import io

import frappe
from frappe.translate import get_all_translations

SKIP_MODULES = ("Aura Theme",)


def _names(doctype: str, field: str, distinct: bool = False) -> list[str]:
	"""Values of one column of a table, as plain non-empty strings."""
	table = frappe.qb.DocType(doctype)
	query = frappe.qb.from_(table).select(table[field])
	if distinct:
		query = query.distinct()
	return [r[0] for r in query.run() if r and isinstance(r[0], str) and r[0].strip()]


def _sources() -> dict[str, list[str]]:
	"""kind -> every name a user can see in the interface."""
	from frappe.query_builder.functions import IfNull

	doctype, field = frappe.qb.DocType("DocType"), frappe.qb.DocType("DocField")
	doctype_names = (
		frappe.qb.from_(doctype)
		.select(doctype.name)
		.where(IfNull(doctype.custom, 0) == 0)
		.where(doctype.module.notin(SKIP_MODULES))
		.run()
	)
	field_labels = (
		frappe.qb.from_(field)
		.join(doctype)
		.on(doctype.name == field.parent)
		.select(field.label)
		.distinct()
		.where(field.label.isnotnull())
		.where(doctype.module.notin(SKIP_MODULES))
		.run()
	)
	clean = lambda rows: [r[0] for r in rows if r and isinstance(r[0], str) and r[0].strip()]  # noqa: E731
	return {
		"Module": _names("Module Def", "name"),
		"DocType": clean(doctype_names),
		"Field label": clean(field_labels),
		"Workspace": _names("Workspace", "label") + _names("Workspace", "title"),
		"Workspace item": _names("Workspace Link", "label", True)
		+ _names("Workspace Shortcut", "label", True)
		+ _names("Workspace Chart", "label", True)
		+ _names("Workspace Number Card", "label", True),
		"Report": _names("Report", "name"),
		"Page": _names("Page", "title"),
		"Role": _names("Role", "name"),
		"Workflow state": _names("Workflow State", "name"),
		"Dashboard": _names("Dashboard Chart", "name") + _names("Number Card", "name"),
	}


def missing(lang: str = "ar") -> dict[str, list[str]]:
	have = get_all_translations(lang) or {}
	out = {}
	for kind, values in _sources().items():
		todo = sorted({v.strip() for v in values if v.strip() not in have and not v.startswith("{")})
		out[kind] = todo
	return out


@frappe.whitelist()
def coverage(lang: str = "ar") -> list[dict]:
	frappe.only_for(("System Manager",))
	have = get_all_translations(lang) or {}
	rows = []
	for kind, values in _sources().items():
		uniq = {v.strip() for v in values}
		gaps = [v for v in uniq if v not in have and not v.startswith("{")]
		rows.append({"kind": kind, "total": len(uniq), "missing": len(gaps), "done": len(uniq) - len(gaps)})
	return rows


@frappe.whitelist()
def download_missing(lang: str = "ar"):
	"""CSV with two columns (source, translation) ready to paste into translations/<lang>.csv."""
	frappe.only_for(("System Manager",))
	buf = io.StringIO()
	w = csv.writer(buf, quoting=csv.QUOTE_ALL)
	seen = set()
	for kind, values in missing(lang).items():
		for v in values:
			if v not in seen:
				seen.add(v)
				w.writerow([("'" + v) if v[:1] in "=+-@" else v, ""])  # no spreadsheet formulas
	frappe.response["filename"] = f"missing_{lang}.csv"
	frappe.response["filecontent"] = buf.getvalue()
	frappe.response["type"] = "download"
