"""Translation coverage: which user-facing names have no translation yet, and a CSV to fill them in.

Strings that ship in the app live in translations/<lang>.csv (loaded by Frappe like any other
app translation), so no Excel/Data Import is needed.
"""
import csv
import io

import frappe
from frappe.translate import get_all_translations

SKIP_MODULES = ("Aura Theme",)


def _sql(query: str) -> list[str]:
	return [r[0] for r in frappe.db.sql(query) if r and isinstance(r[0], str) and r[0].strip()]


def _sources() -> dict[str, list[str]]:
	"""kind -> every name a user can see in the interface."""
	skip = ",".join(frappe.db.escape(m) for m in SKIP_MODULES)
	return {
		"Module": _sql("select name from `tabModule Def`"),
		"DocType": _sql(f"select name from tabDocType where ifnull(custom,0)=0 and module not in ({skip})"),
		"Field label": _sql(
			f"select distinct f.label from tabDocField f join tabDocType d on d.name=f.parent "
			f"where f.label is not null and d.module not in ({skip})"
		),
		"Workspace": _sql("select label from tabWorkspace") + _sql("select title from tabWorkspace"),
		"Workspace item": _sql("select distinct label from `tabWorkspace Link`")
		+ _sql("select distinct label from `tabWorkspace Shortcut`")
		+ _sql("select distinct label from `tabWorkspace Chart`")
		+ _sql("select distinct label from `tabWorkspace Number Card`"),
		"Report": _sql("select name from tabReport"),
		"Page": _sql("select title from tabPage"),
		"Role": _sql("select name from tabRole"),
		"Workflow state": _sql("select name from `tabWorkflow State`"),
		"Dashboard": _sql("select name from `tabDashboard Chart`") + _sql("select name from `tabNumber Card`"),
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
