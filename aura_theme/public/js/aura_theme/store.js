import { can_patch } from "./utils";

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
		if (this.closed && /^(menu|dash):/.test(name)) return; // the user is leaving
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
	// Cached menus and dashboards hold document names and amounts, so they are removed when
	// the user leaves. Preferences (layout, calendar mode ...) stay.
	clear_data() {
		this.closed = true;
		try {
			const mine = `:${frappe.session.user}`;
			const keys = [];
			for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
			keys
				.filter((k) => /^aura:(menu|dash):/.test(k) && k.endsWith(mine))
				.forEach((k) => localStorage.removeItem(k));
		} catch (e) {
			// storage unavailable: nothing was saved there
		}
	},
};

// "Log out" and an expired session both leave the desk through redirect_to_login.
// frappe.app does not exist yet at startup, so the class is patched.
aura_theme.watch_logout = function () {
	const proto = frappe.Application && frappe.Application.prototype;
	if (proto?._aura_logout || !can_patch(proto, "redirect_to_login", "Application")) return;
	proto._aura_logout = true;
	const redirect = proto.redirect_to_login;
	proto.redirect_to_login = function (...args) {
		aura_theme.store.clear_data();
		return redirect.apply(this, args);
	};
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
