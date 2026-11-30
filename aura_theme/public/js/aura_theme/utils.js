// Helpers shared by the desk bundle.

export const esc = (s) => frappe.utils.escape_html(s == null ? "" : String(s));

// links that could run script (javascript:, data: ...) are neutralised; relative, /path, http(s) and mailto pass
export const safe_href = (u) => {
	const v = String(u == null ? "" : u);
	const m = v.replace(/[\u0000-\u0020\u007f]/g, "").match(/^([a-z][a-z0-9+.\-]*):/i);
	return m && !/^(https?|mailto)$/i.test(m[1]) ? "#" : v;
};

// The theme wraps a few Frappe methods. If an update renames one, say so and leave the stock
// behaviour alone.
export const can_patch = (owner, method, label) => {
	if (owner && typeof owner[method] === "function") return true;
	console.warn(`[aura_theme] ${label}.${method} not found: this Frappe version changed it, so that enhancement is off`);
	return false;
};
