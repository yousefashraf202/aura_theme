import frappe
from frappe.model.document import Document

from aura_theme import colors


class ThemeSettings(Document):
	def validate(self):
		if self.color_preset == "Custom":
			try:
				self.custom_primary = colors.normalize_hex(self.custom_primary)
				self.custom_primary_end = colors.normalize_hex(self.custom_primary_end or self.custom_primary)
			except ValueError:
				frappe.throw(frappe._("Custom colours must be valid hex values such as #0388F7"))

		self.make_login_files_public()

	def make_login_files_public(self):
		"""People who are not signed in cannot read private files, so login images must be public."""
		for field in ("login_background", "logo", "logo_dark", "favicon"):
			url = self.get(field)
			if not url or not str(url).startswith("/private/files/"):
				continue
			name = frappe.db.get_value(
				"File", {"file_url": url, "attached_to_doctype": "Theme Settings"}
			) or frappe.db.get_value("File", {"file_url": url})
			if not name:
				continue
			doc = frappe.get_doc("File", name)
			doc.is_private = 0
			doc.save(ignore_permissions=True)
			self.set(field, doc.file_url)

	def on_update(self):
		# bootinfo is cached per user; drop it so the new palette shows on next load
		frappe.clear_cache()
