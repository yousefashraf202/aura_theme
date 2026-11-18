// Navbar, assembled to match the reference design:
//   [Home chip] > crumbs ......... [search  Ctrl G]  [flag] [moon] [palette] [bell] [avatar]
// Everything is additive: if one part fails the stock navbar keeps working.
frappe.provide("aura_theme");

const esc = (s) => frappe.utils.escape_html(s == null ? "" : String(s));
const ico = (n, size = "sm") => frappe.utils.icon(n, size);

// ---- flags (inline SVG; emoji flags render as letters on Windows) ----
const flag_img = (c) => `<img class="aura-flag" src="/assets/aura_theme/images/flags/${c}.svg" alt="" aria-hidden="true">`;
const flag = {
	us: () => flag_img("us"),
	sa: () => flag_img("sa"),
	eg: () => flag_img("eg"),
	for(code) {
		const c = String(code || "").toLowerCase();
		if (c.startsWith("ar")) return (frappe.boot.aura_theme || {}).ar_flag === "eg" ? this.eg() : this.sa();
		if (c.startsWith("en")) return this.us();
		return `<span class="aura-flag aura-flag-globe">${ico("es-line-globe", "sm")}</span>`;
	},
};


aura_theme.navbar = {
	mac: () => /Mac|iPhone|iPad/.test(navigator.platform || ""),
	ar: () => String(frappe.boot.lang || "en").startsWith("ar"),

	// ---------- Home chip (replaces the logo in the navbar) ----------
	home_chip() {
		const $a = $(".navbar .navbar-home");
		if (!$a.length || $a.hasClass("aura-home-chip")) return;
		$a.addClass("aura-home-chip").attr("href", "/app/home").html(`<span class="aura-home-ico">${ico("es-line-home", "sm")}</span><span class="aura-home-txt">${__("Home")}</span>`);
	},

	// ---------- search ----------
	search() {
		const $bar = $(".navbar .search-bar");
		if (!$bar.length || $bar.find(".aura-kbd").length) return;
		// the hint lives in the badge, so the placeholder does not repeat the shortcut
		$("#navbar-search").attr("placeholder", __("Search or type a command"));
		$("#navbar-search").on("keydown", (e) => {
			if (e.key === "Escape") e.currentTarget.value = ""; // never leave the old query behind
		});
		$bar.append(`<kbd class="aura-kbd" aria-hidden="true">${this.mac() ? "⌘ G" : "Ctrl G"}</kbd>`);

		// Ctrl/Cmd+K also opens search (Ctrl+G stays as Frappe's own shortcut). Not inside editors.
		$(document).on("keydown", (e) => {
			if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== "k") return;
			if ($(e.target).closest(".ql-editor, .CodeMirror, .ace_editor, textarea").length) return;
			e.preventDefault();
			$("#navbar-search").trigger("focus").select();
		});
	},

	reminders() {
		aura_theme.reminders.mount();
	},

	// ---------- language ----------
	async switch_language(code) {
		if (!code) return;
		try {
			await frappe.xcall("frappe.client.set_value", {
				doctype: "User", name: frappe.session.user, fieldname: "language", value: code,
			});
			window.location.reload();
		} catch (err) {
			frappe.show_alert({ message: __("Could not change the language."), indicator: "red" });
		}
	},

	lang_menu() {
		const $nav = $(".navbar .navbar-nav:last");
		if (!$nav.length || $nav.find(".aura-lang").length) return;
		const cur = String(frappe.boot.lang || "en");
		const $li = $(`<li class="nav-item dropdown aura-lang">
			<button type="button" class="btn-reset nav-link aura-lang-btn" data-toggle="dropdown" aria-haspopup="true" aria-label="${__("Language")}" title="${__("Language")}">${flag.for(cur)}</button>
			<div class="dropdown-menu dropdown-menu-right aura-lang-menu" role="menu"></div>
		</li>`).prependTo($nav);

		const draw = (langs) => {
			$li.find(".aura-lang-menu").html(
				langs
					.map((l) => `<button type="button" class="btn-reset dropdown-item aura-lang-item" data-code="${esc(l.name)}">
						${flag.for(l.name)}<span>${esc(l.language_name || l.name)}</span>
						${l.name.toLowerCase() === cur.toLowerCase() ? `<span class="aura-lang-check">${ico("es-line-tick", "sm")}</span>` : ""}
					</button>`)
					.join("")
			);
		};
		draw([{ name: "en", language_name: "English" }, { name: "ar", language_name: "العربية" }]);
		$li.on("click", ".aura-lang-item", (e) => this.switch_language(e.currentTarget.dataset.code));
	},

	// ---------- user menu ----------
	user_menu() {
		const $menu = $("#toolbar-user");
		if (!$menu.length || $menu.find(".aura-profile").length) return;
		const user = frappe.session.user;
		const info = (frappe.user_info && frappe.user_info(user)) || {};
		const name = info.fullname || frappe.session.user_fullname || user;

		$menu.prepend(`<div class="aura-profile">
			<span class="aura-profile-av">${frappe.avatar ? frappe.avatar(user, "avatar-medium") : ""}</span>
			<span class="aura-profile-id"><b>${esc(name)}</b><small>${esc(user)}</small></span>
		</div>`);

		// an icon in front of every entry, picked from what the entry does (language independent)
		const icon_for = (el) => {
			const t = `${el.getAttribute("onclick") || ""} ${el.getAttribute("href") || ""}`;
			if (/user-profile/.test(t)) return "es-line-people";
			if (/route_to_user/.test(t)) return "es-line-settings";
			if (/session_defaults/i.test(t)) return "es-line-manage";
			if (/clear_cache/.test(t)) return "es-line-reload";
			if (/view_website/.test(t)) return "es-line-globe";
			if (/toggle_full_width/.test(t)) return "es-line-expand";
			if (/\/apps/.test(t)) return "es-line-all-apps";
			if (/ThemeSwitcher/.test(t)) return "es-line-darkmode";
			if (/logout/.test(t)) return "es-line-log-out";
			return null;
		};
		$menu.find(".dropdown-item").each((_, el) => {
			const name_ = icon_for(el);
			if (!name_) return;
			el.classList.add("aura-mi");
			if (/logout/.test(el.getAttribute("onclick") || "")) el.classList.add("aura-logout");
			$(el).prepend(`<span class="aura-mi-ico">${ico(name_, "sm")}</span>`);
		});

		// a guided tour entry, just above Log out
		const $tour = $(`<button type="button" class="btn-reset dropdown-item aura-mi aura-tour-item">
			<span class="aura-mi-ico">${ico("es-line-question", "sm")}</span><span>${__("Take a Tour")}</span></button>`);
		const $out = $menu.find(".aura-logout").first();
		if ($out.length) $tour.insertBefore($out);
		else $menu.append($tour);
		$tour.on("click", () => aura_theme.tour && aura_theme.tour.start());

		// "Log out" stays the last entry even when other apps add their own items later
		const keep_last = () => {
			const out = $menu.find(".aura-logout").get(0);
			if (out && out.parentNode && out !== out.parentNode.lastElementChild) out.parentNode.appendChild(out);
		};
		keep_last();
		new MutationObserver(keep_last).observe($menu[0], { childList: true });
	},
};

aura_theme.start_navbar = function () {
	if (aura_theme.safe_mode()) return;
	// each part on its own: one failing must not take the others with it
	["home_chip", "search", "reminders", "lang_menu", "user_menu"].forEach((part) => {
		try {
			aura_theme.navbar[part]();
		} catch (e) {
			console.warn(`[aura_theme] navbar ${part} skipped`, e);
		}
	});
};
