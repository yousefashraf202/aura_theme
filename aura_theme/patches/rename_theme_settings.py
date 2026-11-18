import frappe


def execute():
	"""Aura Theme Settings -> Theme Settings, keeping the saved values."""
	if frappe.db.exists("DocType", "Aura Theme Settings") and not frappe.db.exists("DocType", "Theme Settings"):
		frappe.rename_doc("DocType", "Aura Theme Settings", "Theme Settings", force=True)
		frappe.db.commit()
