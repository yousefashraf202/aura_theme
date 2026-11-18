// Per-user localStorage helper. Every access is guarded: storage can be blocked
// (private windows, strict browser settings) and the theme must keep working.
aura_theme.store = {
	_key(name) {
		// cached menus and dashboards hold translated text, so they are kept per language
		const lang = /^(menu|dash)/.test(name) ? `:${(frappe.boot && frappe.boot.lang) || "en"}` : "";
		return `aura:${name}${lang}:${frappe.session.user}`;
	},
	get(name, fallback) {
		try {
			const raw = localStorage.getItem(this._key(name));
			return raw === null ? fallback : JSON.parse(raw);
		} catch (e) {
			return fallback;
		}
	},
	set(name, value) {
		try {
			localStorage.setItem(this._key(name), JSON.stringify(value));
		} catch (e) {
			// storage unavailable or full (QuotaExceededError): the theme works without it, so only note it once
			if (!this._warned) {
				this._warned = true;
				console.warn("Aura Theme: could not save to browser storage", e && e.name);
			}
		}
	},
};

// Emergency switch: run  localStorage.setItem("aura:safe-mode", "1")  in the browser
// console to load the desk without the shell, then remove it to restore them.
aura_theme.safe_mode = function () {
	try {
		return localStorage.getItem("aura:safe-mode") === "1";
	} catch (e) {
		return false;
	}
};
