app_name = "aura_theme"
app_title = "Aura Theme"
app_publisher = "Gridify Systems"
app_description = "Modern enterprise theme for Frappe and ERPNext v15"
app_email = "yousefmohamed202@outlook.com"
app_license = "mit"

app_logo_url = "/assets/aura_theme/images/gridify-mark.svg"

# Desk
# Files named *.bundle.* are built and hashed by Frappe's esbuild pipeline.
app_include_css = ["aura_theme.bundle.css"]
app_include_js = ["aura_theme.bundle.js"]
web_include_css = ["aura_theme_web.bundle.css"]
web_include_js = ["aura_theme_web.bundle.js"]
update_website_context = ["aura_theme.website.update_context"]

# Pushes the resolved palette, fonts and logos to frappe.boot.aura_theme
extend_bootinfo = ["aura_theme.boot.extend_bootinfo"]

doc_events = {
	# draft counts on the home dashboard (returns at once for non-submittable documents)
	"*": {
		"on_change": "aura_theme.dashboard.clear_draft_counts",
		"on_trash": "aura_theme.dashboard.clear_draft_counts",
	},
	"Workspace": {
		"on_update": "aura_theme.menu.clear_cache",
		"on_trash": "aura_theme.menu.clear_cache",
	},
	"User": {"on_update": "aura_theme.menu.clear_user_cache"},
	"User Permission": {
		"after_insert": "aura_theme.menu.clear_user_cache",
		"on_update": "aura_theme.menu.clear_user_cache",
		"on_trash": "aura_theme.menu.clear_user_cache",
	},
	"Custom DocPerm": {
		"on_update": "aura_theme.menu.clear_all_user_caches",
		"on_trash": "aura_theme.menu.clear_all_user_caches",
	},
	"Number Card": {
		"on_update": "aura_theme.menu.clear_cache",
		"on_trash": "aura_theme.menu.clear_cache",
	},
	"Dashboard Chart": {
		"on_update": "aura_theme.menu.clear_cache",
		"on_trash": "aura_theme.menu.clear_cache",
	},
	"Company": {
		"on_update": "aura_theme.website.clear_company_cache",
		"on_trash": "aura_theme.website.clear_company_cache",
		"after_rename": "aura_theme.website.clear_company_cache",
	},
	"Global Defaults": {"on_update": "aura_theme.website.clear_company_cache"},
}

jinja = {"methods": ["aura_theme.website.aura_splash_logo"]}
