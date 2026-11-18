"""Brand + palette for website pages (login, portal). Guests have no boot, so inject it here."""
import json

import frappe

from aura_theme import boot, colors


DEFAULT_MESSAGES = [
	"Small steps every day add up to big results.",
	"Great work is built one task at a time. Start with the first.",
	"Your effort today is tomorrow's success story.",
	"Clear priorities, calm mind, strong finish.",
	"Teams that celebrate small wins win big.",
	"Focus on progress, not perfection.",
	"Lead by example — your team is watching and learning.",
	"Every invoice, order and delivery is a customer who trusts you.",
]


def _company_name():
	try:
		company = frappe.db.get_single_value("Global Defaults", "default_company")
		return frappe.db.get_value("Company", company, "company_name") if company else None
	except Exception:
		return None


def update_context(context):
	try:
		s = boot.get_settings()
		# browser tab icon: Aura setting first, then Website Settings, then the Gridify mark
		fav = s.get("favicon")
		if fav and not str(fav).startswith("/private/"):
			context.favicon = fav
		elif not context.get("favicon") or "frappe-favicon" in str(context.get("favicon")):
			context.favicon = f"{boot.ASSETS}/gridify-favicon.svg"
		start, end = s["site_colors"]["start"], s["site_colors"]["end"]
		css = colors.build_css(start, end, s["font_family"])
		# websites have no data-theme attribute: use the light palette directly
		css = css.replace('html[data-theme="light"]', "html").replace('html[data-theme="dark"]', "html.aura-never")
		doc = frappe.get_cached_doc("Theme Settings")
		_ = frappe._
		company = doc.get("login_headline") or _company_name() or frappe.get_website_settings("app_name") or ""
		msgs = [m.strip() for m in (doc.get("login_messages") or "").splitlines() if m.strip()]
		if not msgs:
			msgs = [_(m) for m in DEFAULT_MESSAGES]
		logo = s["logo"]
		private = str(logo).startswith("/private/")  # guests cannot read private files
		bg = doc.get("login_background") or ""
		brand = {
			"background": f"{boot.ASSETS}/login-bg.svg" if (not bg or bg.startswith("/private/")) else bg,
			"messages": msgs,
			"greetings": [_("Working late?"), _("Good morning"), _("Good afternoon"), _("Good evening")],
			"title": _("Login to {0}").format(company) if company else "",
			"logo": boot.DEFAULT_LOGO if private else logo,
			"name": company,
			"subtitle": _("Welcome back! Enter your details to continue."),
			"dash": [_("Sales"), _("Purchases"), _("Stock"), _("Your dashboard, ready when you are")],
			"lang": frappe.local.lang or "en",
		}
		payload = json.dumps(brand).replace("</", "<\\/")
		bg = frappe.utils.escape_html(brand["background"]).replace("'", "%27").replace('"', "%22")
		css += f"body[data-path='login']{{--aura-login-bg:url('{bg}')}}"
		extra = f"<style id='aura-web-tokens'>{css}</style><script>window.aura_brand={payload};</script>"
		context.head_html = (context.get("head_html") or "") + extra
	except Exception:
		# the page still renders with Frappe's defaults, but leave a traceback an admin can find
		frappe.log_error(title="Aura Theme: login/website branding failed", message=frappe.get_traceback())


def aura_splash_logo() -> str:
	"""Loading screen logo (Jinja). Always the Aura logo; Website Settings' splash image is ignored."""
	try:
		logo = boot.get_settings()["logo"]
	except Exception:
		return boot.DEFAULT_LOGO
	return boot.DEFAULT_LOGO if str(logo).startswith("/private/") else logo
