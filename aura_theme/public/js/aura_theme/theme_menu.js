// Navbar "Appearance" menu: per-user colour preset + light/dark/automatic mode.
// The colour choice is saved on the server per user, so it follows them across devices.
frappe.provide("aura_theme");

const SVG_PALETTE = `<svg class="icon icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor"
	stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
	<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.6 0-.5-.2-.8-.5-1.2-.3-.4-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-3.9-4-7.4-9-7.4Z"/>
	<circle cx="7.5" cy="11" r="1" fill="currentColor"/><circle cx="10" cy="7" r="1" fill="currentColor"/>
	<circle cx="15" cy="7" r="1" fill="currentColor"/></svg>`;

const MODES = [
	["Light", __("Light")],
	["Dark", __("Dark")],
	["Automatic", __("Auto")],
];

aura_theme.ThemeMenu = class ThemeMenu {
	constructor(cfg) {
		this.cfg = cfg;
		this.$item = $(`
			<li class="nav-item aura-appearance">
				<button type="button" class="btn-reset nav-link aura-appearance-btn" aria-haspopup="dialog"
					aria-expanded="false" title="${__("Appearance")}" aria-label="${__("Appearance")}">${SVG_PALETTE}</button>
			</li>`);
		this.$item.prependTo(".navbar .navbar-nav:last");
		this.$btn = this.$item.find("button");
		this.$pop = $(`<div class="aura-pop" role="dialog" aria-label="${__("Appearance")}" hidden></div>`).appendTo("body");
		this.render();
		this.bind();
	}

	mode() {
		const m = document.documentElement.getAttribute("data-theme-mode") || "light";
		return m.charAt(0).toUpperCase() + m.slice(1);
	}

	render() {
		const cfg = this.cfg;
		const selected = cfg.user_preset || "";
		const swatch = (name, label, start, end) => `
			<button type="button" class="aura-swatch ${name === selected ? "is-selected" : ""}" data-preset="${frappe.utils.escape_html(name)}"
				style="--s:${start};--e:${end}" title="${frappe.utils.escape_html(label)}" aria-label="${frappe.utils.escape_html(label)}"
				aria-pressed="${name === selected}"></button>`;

		this.$pop.html(`
			<div class="aura-pop-section">
				<div class="aura-pop-title">${__("Mode")}</div>
				<div class="aura-seg" role="group" aria-label="${__("Mode")}">
					${MODES.map(([v, l]) => `<button type="button" data-mode="${v}" class="${v === this.mode() ? "is-on" : ""}">${l}</button>`).join("")}
				</div>
			</div>
			${
				cfg.allow_user_theme
					? `<div class="aura-pop-section">
						<div class="aura-pop-title">${__("Color")}</div>
						<div class="aura-swatches">
							${swatch("", __("Site default"), cfg.site_colors.start, cfg.site_colors.end)}
							${cfg.presets.map((p) => swatch(p.name, p.name, p.start, p.end)).join("")}
						</div>
						<div class="aura-pop-current text-muted">${frappe.utils.escape_html(selected || __("Site default"))}</div>
					</div>`
					: ""
			}`);
	}

	place() {
		const r = this.$btn[0].getBoundingClientRect();
		const rtl = document.documentElement.dir === "rtl";
		this.$pop.css({ top: r.bottom + 8, left: rtl ? r.left : "auto", right: rtl ? "auto" : window.innerWidth - r.right });
	}

	toggle(open) {
		open = open ?? this.$pop.prop("hidden");
		if (open) {
			this.render();
			this.place();
		}
		this.$pop.prop("hidden", !open);
		this.$btn.attr("aria-expanded", open);
	}

	async set_preset(name) {
		const cfg = this.cfg;
		try {
			const r = await frappe.xcall("aura_theme.api.set_user_preset", { preset: name });
			cfg.user_preset = r.user_preset;
			cfg.preset = r.preset;
			cfg.css = r.css;
			aura_theme.apply_palette(cfg);
			this.render();
		} catch (e) {
			frappe.show_alert({ message: __("Could not save your theme."), indicator: "red" });
		}
	}

	set_mode(mode) {
		document.documentElement.setAttribute("data-theme-mode", mode.toLowerCase());
		frappe.ui.set_theme();
		frappe.xcall("frappe.core.doctype.user.user.switch_theme", { theme: mode });
		this.render();
	}

	bind() {
		this.$btn.on("click", (e) => {
			e.stopPropagation();
			this.toggle();
		});
		this.$pop.on("click", ".aura-swatch", (e) => this.set_preset(e.currentTarget.dataset.preset));
		this.$pop.on("click", "[data-mode]", (e) => this.set_mode(e.currentTarget.dataset.mode));
		$(document).on("click", (e) => {
			if (!this.$pop.prop("hidden") && !$(e.target).closest(".aura-pop").length) this.toggle(false);
		});
		$(document).on("keydown", (e) => {
			if (e.key === "Escape" && !this.$pop.prop("hidden")) {
				this.toggle(false);
				this.$btn.trigger("focus");
			}
		});
		$(window).on("resize", () => !this.$pop.prop("hidden") && this.place());
	}
};

aura_theme.start_theme_menu = function () {
	const cfg = frappe.boot.aura_theme;
	if (!cfg || aura_theme.safe_mode() || frappe.session.user === "Guest") return;
	try {
		aura_theme.theme_menu = new aura_theme.ThemeMenu(cfg);
	} catch (e) {
		console.error("[aura_theme] appearance menu failed to start", e);
	}
};
