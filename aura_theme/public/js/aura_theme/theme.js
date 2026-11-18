// Applies server-resolved settings (frappe.boot.aura_theme) to the page.
frappe.provide("aura_theme");

aura_theme.apply_palette = function (cfg) {
	if (!cfg || !cfg.css) return;
	let el = document.getElementById("aura-theme-vars");
	if (!el) {
		el = document.createElement("style");
		el.id = "aura-theme-vars";
		document.head.appendChild(el);
	}
	el.textContent = cfg.css;
	document.documentElement.setAttribute("data-aura-preset", cfg.preset || "");
};

// Dark-mode logo swap: navbar logo is rendered from boot.app_logo_url
aura_theme.sync_logo = function () {
	const cfg = frappe.boot.aura_theme;
	if (!cfg) return;
	const dark = document.documentElement.getAttribute("data-theme") === "dark";
	document.querySelectorAll("img.app-logo, img[data-aura-logo]").forEach((img) => {
		img.src = dark ? cfg.logo_dark : cfg.logo;
	});
};

// Browser tab icon (the server sets it too; this covers a changed setting without a reload)
aura_theme.sync_favicon = function () {
	const cfg = frappe.boot && frappe.boot.aura_theme;
	if (!cfg || !cfg.favicon || String(cfg.favicon).startsWith("/private/")) return;
	document.querySelectorAll('link[rel~="icon"], link[rel="shortcut icon"]').forEach((l) => l.setAttribute("href", cfg.favicon));
};

aura_theme.init = function () {
	const cfg = frappe.boot && frappe.boot.aura_theme;
	aura_theme.sync_favicon();
	aura_theme.apply_palette(cfg);
	if (cfg && cfg.hide_help_menu) document.documentElement.classList.add("aura-hide-help");
	new MutationObserver(aura_theme.sync_logo).observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["data-theme"],
	});
};

aura_theme.init();
