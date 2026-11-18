// Aura shell. Two layouts built from the same data (frappe.boot.allowed_workspaces):
//  - compact:  84px module rail + 248px child panel
//  - expanded: one full-width sidebar (rail + panel width) listing every module by its
//              full name, with the active module's menu opened inline beneath it.
// On mobile the shell is always the expanded layout, shown as a drawer.
// A module in the rail only switches the menu; pages open only from the menu.
frappe.provide("aura_theme");

const esc = (s) => frappe.utils.escape_html(s == null ? "" : String(s));
// links that could run script (javascript:, data: ...) are neutralised; relative, /path, http(s) and mailto pass
const safe_href = (u) => {
	const v = String(u == null ? "" : u);
	const m = v.replace(/[\u0000-\u0020\u007f]/g, "").match(/^([a-z][a-z0-9+.\-]*):/i);
	return m && !/^(https?|mailto)$/i.test(m[1]) ? "#" : v;
};
const slug = (s) => frappe.router.slug(s);

aura_theme.Shell = class Shell {
	constructor(cfg) {
		this.cfg = cfg;
		this.pages = frappe.boot.allowed_workspaces || [];
		this.roots = this.pages; // every workspace is its own entry, in Workspace order
		this.cache = {}; // workspace name -> get_workspace_menu response
		this.fresh = {}; // workspace name -> already revalidated this page load
		this.counts = {}; // doctype -> count
		this.active = null; // active workspace name
		this.mode = aura_theme.store.get("mode", "compact");
		this.panel_open = aura_theme.store.get("panel_open", true);
		this.collapsed = aura_theme.store.get("collapsed_groups_v2", {});
		this.mobile = window.matchMedia("(max-width: 991.98px)");
		this.render();
		this.bind();
		this.apply_state();
		this.sync(true);
	}

	expanded() {
		return this.mobile.matches || this.mode === "expanded";
	}

	// ---------- data helpers ----------
	page_href(p) {
		return `/app/${slug(p.title)}`;
	}

	module_from_route() {
		const route = frappe.get_route() || [];
		if (route[0] === "Workspaces") {
			const wanted = slug(route[route.length - 1] || "home");
			return this.pages.find((p) => slug(p.title) === wanted) || null;
		}
		if (["List", "Form", "Report"].includes(route[0]) && route[1]) {
			const meta = frappe.get_meta && frappe.get_meta(route[1]);
			const names = (frappe.boot.module_wise_workspaces || {})[meta && meta.module] || [];
			return this.pages.find((p) => names.includes(p.name)) || null;
		}
		return null; // unknown page: keep whatever was active
	}

	// ---------- render ----------
	render() {
		this.$el = $(`
			<aside id="aura-shell" class="aura-shell" aria-label="${__("Main navigation")}">
				<nav class="aura-rail">
					<a class="aura-rail-logo ${this.cfg.logo_dark_set ? "" : "on-light"} ${this.cfg.logo_is_default ? "is-default" : ""}" href="/app" title="${esc(__("Home"))}">
						<span class="aura-logo-tile"><img alt="" src="${esc(this.cfg.logo_dark)}"></span>
						${this.cfg.logo_is_default ? `<span class="aura-logo-name">${__("Gridify")}</span>` : ""}
					</a>
					<div class="aura-rail-search">
						<input type="search" class="form-control" placeholder="${__("Search menu")}"
							aria-label="${__("Search menu")}" autocomplete="off">
					</div>
					<ul class="aura-rail-list">${this.roots.map((p) => this.rail_item(p)).join("")}</ul>
					<button class="aura-rail-toggle" type="button"></button>
				</nav>
				<section class="aura-panel" aria-label="${__("Module menu")}">
					<header class="aura-panel-head">
						<span class="aura-panel-icon"></span>
						<h2 class="aura-panel-title"></h2>
						<button class="aura-panel-fold" type="button" title="${__("Collapse / expand all sections")}">
							${frappe.utils.icon("es-line-up", "sm")}
						</button>
						<button class="aura-panel-close" type="button" title="${__("Close panel")}">
							${frappe.utils.icon("es-line-close", "sm")}
						</button>
					</header>
					<div class="aura-panel-search">
						<span class="aura-search-icon">${frappe.utils.icon("es-line-search", "sm")}</span>
						<input type="search" class="form-control" placeholder="${__("Filter links")}"
							aria-label="${__("Filter links")}" autocomplete="off">
					</div>
					<div class="aura-panel-body"></div>
				</section>
			</aside>
			<div class="aura-backdrop" hidden></div>
		`).appendTo("body");

		this.$backdrop = $(".aura-backdrop");
		this.$title = this.$el.find(".aura-panel-title");
		this.$panel_body = this.$el.find(".aura-panel-body");
		this.$toggle = this.$el.find(".aura-rail-toggle");
		this.$searches = this.$el.find(".aura-rail-search input, .aura-panel-search input");

		// mobile menu button, placed first in the navbar
		$(`<button type="button" class="btn aura-shell-toggle" aria-label="${__("Open menu")}">
				${frappe.utils.icon("menu", "md")}
			</button>`).prependTo(".navbar > .container");

		document.body.classList.add("aura-shell-on");
	}

	rail_item(p) {
		return `<li class="aura-rail-row" data-name="${esc(p.name)}">
			<a class="aura-rail-item" href="${this.page_href(p)}" data-name="${esc(p.name)}" title="${esc(__(p.title))}">
				<span class="aura-rail-icon">${frappe.utils.icon(p.icon || "folder-normal", "md")}</span>
				<span class="aura-rail-label">${esc(__(p.title))}</span>
				<span class="aura-rail-caret">${frappe.utils.icon("es-line-down", "xs")}</span>
			</a>
			<div class="aura-sub"></div>
		</li>`;
	}

	// where the active module's groups are drawn for the current layout
	container() {
		if (!this.expanded()) return this.$panel_body;
		return this.$el.find(`.aura-rail-row[data-name="${CSS.escape(this.active || "")}"] .aura-sub`);
	}

	// ---------- module menu ----------
	async show_module(root) {
		if (!root) return;
		this.active = root.name;
		this.$el.find(".aura-rail-row").each((_, li) => {
			const on = li.dataset.name === root.name;
			li.classList.toggle("is-active", on);
			li.querySelector(".aura-rail-item").classList.toggle("active", on);
			if (!on) li.classList.remove("is-collapsed");
		});
		const $active = this.$el.find(`.aura-rail-item[data-name="${CSS.escape(root.name)}"]`);
		$active.attr("aria-current", "page")[0]?.scrollIntoView({ block: "nearest" });
		this.$el.find(".aura-rail-item").not($active).removeAttr("aria-current");
		this.$title.text(__(root.title));
		this.$el.find(".aura-panel-icon").html(frappe.utils.icon(root.icon || "folder-normal", "md"));
		this.$searches.val("");
		this.$el.find(".aura-sub").empty();

		// Instant paint from memory or the per-user browser cache, then refresh quietly.
		if (!this.cache[root.name]) {
			const hit = aura_theme.store.get(`menu:${root.name}`, null);
			if (hit && hit.data) this.cache[root.name] = hit.data;
		}
		if (this.cache[root.name]) this.render_body(root);
		else this.container().html(this.skeleton());
		if (!this.fresh[root.name]) this.refresh(root);
		this.prefetch();
	}

	skeleton() {
		return `<div class="aura-skeleton">${[70, 90, 80, 85, 60, 75]
			.map((w) => `<div class="aura-skel" style="width:${w}%"></div>`)
			.join("")}</div>`;
	}

	async refresh(root) {
		this.fresh[root.name] = 1;
		let data;
		try {
			data = await frappe.xcall("aura_theme.menu.get_workspace_menu", {
				page: JSON.stringify({ name: root.name, title: root.title, public: root.public }),
			});
		} catch (e) {
			this.fresh[root.name] = 0;
			if (!this.cache[root.name] && this.active === root.name) {
				this.container().html(`<div class="aura-panel-empty text-muted">${__("Could not load this menu.")}</div>`);
			}
			return;
		}
		const changed = JSON.stringify(data) !== JSON.stringify(this.cache[root.name]);
		this.cache[root.name] = data;
		aura_theme.store.set(`menu:${root.name}`, { t: Date.now(), data });
		if (changed && this.active === root.name) this.render_body(root);
	}

	// Warm the browser cache for every other module while the browser is idle, so opening
	// one later is instant. One request at a time; never blocks the UI.
	prefetch() {
		if (this._prefetching) return;
		this._prefetching = true;
		const queue = this.roots.filter((r) => {
			const hit = aura_theme.store.get(`menu:${r.name}`, null);
			return !hit || Date.now() - hit.t > 24 * 3600 * 1000;
		});
		const next = async () => {
			const r = queue.shift();
			if (!r) return;
			if (!this.fresh[r.name]) await this.refresh(r);
			setTimeout(next, 300);
		};
		(window.requestIdleCallback || ((fn) => setTimeout(fn, 1500)))(next);
	}

	render_body(root) {
		const data = this.cache[root.name] || {};
		// counts arrive with the menu; a doctype missing from them is simply not countable
		Object.keys(data.counts || {}).forEach((d) => (this.counts[d] = data.counts[d]));
		const shortcuts = ((data.shortcuts || {}).items || []).filter((x) => x.link_to || x.url);
		const cards = ((data.cards || {}).items || []).filter((c) => (c.links || []).some((l) => l.link_to));
		const sc_link = (x) => this.link(__(x.label), this.route_for(x), x.type === "DocType" ? x.link_to : null);
		const card_links = (c) =>
			(c.links || [])
				.filter((l) => l.link_to && l.type !== "Card Break")
				.map((l) => this.link(__(l.label), this.route_for(l), l.link_type === "DocType" ? l.link_to : null));

		// Walk the workspace's saved layout (Workspace.content) so sections appear in the
		// same order as on the real workspace. Charts, number cards etc. are dashboard
		// widgets, not navigation, so they are skipped.
		let blocks = [];
		try {
			blocks = JSON.parse(root.content || "[]");
		} catch (e) {
			blocks = [];
		}
		const sections = [];
		let heading = null;
		let run = null;
		const flush = () => {
			if (run && run.items.length) sections.push(this.group(`${root.name}:${run.label}`, run.label, run.items, true));
			run = null;
			heading = null;
		};
		blocks.forEach((b) => {
			const d = b.data || {};
			if (b.type === "header") {
				flush();
				heading = strip_html(d.text || "").trim();
			} else if (b.type === "shortcut") {
				const x = shortcuts.find((y) => y.label === d.shortcut_name);
				if (!x) return;
				if (!run) run = { label: heading || __("Shortcuts"), items: [] };
				run.items.push(sc_link(x));
			} else if (b.type === "card") {
				flush();
				const c = cards.find((y) => y.label === d.card_name);
				const items = c ? card_links(c) : [];
				if (items.length) sections.push(this.group(`${root.name}:${c.label}`, __(c.label), items));
			} else if (b.type !== "spacer") {
				flush();
			}
		});
		flush();

		// workspace without a usable layout: shortcuts first, then cards
		if (!sections.length) {
			if (shortcuts.length) sections.push(this.group(`${root.name}:shortcuts`, __("Shortcuts"), shortcuts.map(sc_link), true));
			cards.forEach((c) => {
				const items = card_links(c);
				if (items.length) sections.push(this.group(`${root.name}:${c.label}`, __(c.label), items));
			});
		}

		const overview = this.cfg.enable_module_dashboards
			? `<ul class="aura-group-items aura-top">${this.link(__("Overview"), this.page_href(root), null, "es-line-dashboard")}</ul>`
			: "";
		const html =
			overview +
			(sections.join("") ||
				`<div class="aura-panel-empty text-muted">${__("Nothing to show in this module yet.")}</div>`);
		this.container().html(html);
		this.mark_current();
		this.load_counts();
	}

	route_for(item) {
		try {
			return frappe.utils.generate_route({
				type: item.link_type || item.type,
				name: item.link_to,
				doctype: item.doctype,
				report_ref_doctype: item.report_ref_doctype || item.doctype,
				is_query_report: item.is_query_report,
				doc_view: item.doc_view,
				link: item.url,
			});
		} catch (e) {
			return "/app";
		}
	}

	// Sections start collapsed, except shortcut sections (open_default), so the most used
	// links are one click away. A user's own open/close choice always wins.
	group(key, label, items, open_default) {
		const stored = this.collapsed[key];
		const closed = stored === undefined ? !open_default : stored;
		return `<div class="aura-group ${closed ? "is-collapsed" : ""}" data-key="${esc(key)}">
			<button type="button" class="aura-group-head" aria-expanded="${!closed}">
				<span class="aura-group-caret">${frappe.utils.icon("es-line-down", "xs")}</span>
				<span class="aura-group-label">${esc(label)}</span>
				<span class="aura-group-n">${items.length}</span>
			</button>
			<ul class="aura-group-items">${items.join("")}</ul>
		</div>`;
	}

	link(label, href, doctype, icon) {
		return `<li class="aura-link-row" data-label="${esc(label.toLowerCase())}">
			<a class="aura-link" href="${esc(safe_href(href))}" ${doctype ? `data-doctype="${esc(doctype)}"` : ""}>
				${icon ? `<span class="aura-link-icon">${frappe.utils.icon(icon, "sm")}</span>` : ""}
				<span class="aura-link-label">${esc(label)}</span>
				<span class="aura-count" hidden></span>
			</a>
		</li>`;
	}

	// ---------- counts ----------
	load_counts() {
		if (!this.cfg.show_doc_counts) return;
		this.container()
			.find("a[data-doctype]")
			.each((_, a) => {
				const n = this.counts[a.dataset.doctype];
				const $n = $(a).find(".aura-count");
				if (n == null) return $n.prop("hidden", true);
				$n.text(this.short(n)).prop("hidden", false);
			});
	}

	short(n) {
		if (n > 10000) return "10K+";
		if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "")}K`;
		return String(n);
	}

	// ---------- state ----------
	mark_current() {
		return this.mark_current_in(this.container());
	}

	mark_current_in($c) {
		const path = decodeURIComponent(window.location.pathname);
		let best = null;
		$c.find("a.aura-link").each((_, a) => {
			a.classList.remove("active");
			const href = decodeURIComponent(a.getAttribute("href").split("?")[0]);
			if (path === href || path.startsWith(href + "/")) {
				if (!best || href.length > best.href.length) best = { a, href };
			}
		});
		if (best) {
			best.a.classList.add("active");
			$(best.a).closest(".aura-group").removeClass("is-collapsed"); // show where you are
		}
		return !!best;
	}

	sync(first) {
		const route = frappe.get_route() || [];

		// /app and /app/home show the dashboard; /app/<module> shows that module's
		// dashboard (when enabled). Stock workspace pages are never shown.
		if (route[0] === "Workspaces") {
			const wanted = route.length > 1 ? slug(route[route.length - 1]) : "home";
			if (wanted === "home") {
				aura_theme.show_dashboard();
				if (!this.active && first) this.show_module(this.roots[0]);
			} else {
				const root = this.module_from_route();
				if (!root || !this.cfg.enable_module_dashboards) {
					frappe.set_route("Workspaces", "home");
					return;
				}
				aura_theme.show_module_dashboard(root);
				if (root.name !== this.active) this.show_module(root);
				else this.mark_current();
			}
			return this.close_drawer();
		}

		// Opening a page from the open module's menu keeps that menu in place, even when the
		// page belongs to another module.
		if (this.active && !first && this.mark_current()) return this.close_drawer();
		const root = this.module_from_route() || (first && this.roots[0]) || null;
		if (root && root.name !== this.active) this.show_module(root);
		else this.mark_current();
		this.close_drawer();
	}

	apply_state() {
		const expanded = this.expanded();
		document.body.classList.toggle("aura-expanded", expanded);
		document.body.classList.toggle("aura-panel-open", !expanded && !!this.panel_open);
		const label = expanded ? __("Collapse menu") : __("Expand menu");
		this.$toggle
			.attr({ title: label, "aria-label": label, "aria-expanded": expanded })
			.html(frappe.utils.icon(expanded ? "es-line-sidebar-collapse" : "es-line-sidebar-expand", "md"));
		// charts and grids listen for resize to reflow after the layout shifts
		setTimeout(() => window.dispatchEvent(new Event("resize")), 250);
	}

	set_mode(mode) {
		this.mode = mode;
		aura_theme.store.set("mode", mode);
		this.apply_state();
		const root = this.roots.find((p) => p.name === this.active);
		if (root) this.show_module(root); // redraw the menu in the new location (cached, instant)
	}

	set_panel(open) {
		this.panel_open = open;
		aura_theme.store.set("panel_open", open);
		this.apply_state();
	}

	open_drawer() {
		document.body.classList.add("aura-drawer-open");
		this.$backdrop.prop("hidden", false);
	}

	close_drawer() {
		document.body.classList.remove("aura-drawer-open");
		this.$backdrop.prop("hidden", true);
	}

	filter(q) {
		q = q.trim().toLowerCase();
		const $c = this.container();
		// NB: block body on purpose. jQuery's .each() stops at the first callback that returns false,
		// and the old arrow returned the assigned value, so the loop ended at the first match.
		$c.find(".aura-link-row").each((_, li) => {
			li.hidden = !!q && !li.dataset.label.includes(q);
		});
		$c.find(".aura-group").each((_, g) => {
			const any = $(g).find(".aura-link-row:not([hidden])").length > 0;
			g.hidden = !any;
			if (q && any) g.classList.remove("is-collapsed");
		});
		// expanded layout: also narrow the module list itself
		if (this.expanded()) {
			this.$el.find(".aura-rail-row").each((_, li) => {
				const match = li.querySelector(".aura-rail-label").textContent.toLowerCase().includes(q);
				li.hidden = !!q && !match && li.dataset.name !== this.active;
			});
		}
	}

	// ---------- events ----------
	bind() {
		frappe.router.on("change", () => {
			this.close_drawer(); // phone: the drawer closes once you have picked a page
			this.sync();
		});
		this.mobile.addEventListener("change", () => {
			this.apply_state();
			const root = this.roots.find((p) => p.name === this.active);
			if (root) this.show_module(root);
		});

		this.$el.on("click", ".aura-rail-item", (e) => {
			// A module opens its Overview (its default page) and shows its menu next to it.
			e.preventDefault();
			e.stopPropagation(); // we route ourselves: Frappe's global link handler must not do it twice
			const li = e.currentTarget.closest(".aura-rail-row");
			const root = this.roots.find((p) => p.name === li.dataset.name);
			if (this.expanded()) {
				// clicking the module that is already open only folds / unfolds its list
				if (li.classList.contains("is-active")) return li.classList.toggle("is-collapsed");
			} else if (!this.panel_open) this.set_panel(true);
			this.show_module(root);
			// (with per-module dashboards switched off there is no Overview to open, so only the menu changes)
			if (this.cfg.enable_module_dashboards || root.name === "Home") frappe.set_route(this.page_href(root).replace(/^\/app\//, ""));
		});

		this.$toggle.on("click", () => this.set_mode(this.mode === "expanded" ? "compact" : "expanded"));
		this.$el.on("click", ".aura-panel-close", () => this.set_panel(false));
		this.$el.on("click", ".aura-panel-fold", () => {
			const $g = this.container().find(".aura-group");
			const close = $g.filter(":not(.is-collapsed)").length > 0; // any open -> close all, else open all
			$g.each((_, g) => {
				g.classList.toggle("is-collapsed", close);
				this.collapsed[g.dataset.key] = close;
			});
			aura_theme.store.set("collapsed_groups_v2", this.collapsed);
		});

		this.$el.on("click", ".aura-group-head", (e) => {
			const $g = $(e.currentTarget).closest(".aura-group");
			const closed = !$g.hasClass("is-collapsed");
			$g.toggleClass("is-collapsed", closed);
			$(e.currentTarget).attr("aria-expanded", !closed);
			this.collapsed[$g.data("key")] = closed;
			aura_theme.store.set("collapsed_groups_v2", this.collapsed);
		});

		this.$searches.on("input", (e) => {
			this.$searches.not(e.currentTarget).val(e.currentTarget.value);
			this.filter(e.currentTarget.value);
		});

		$(document).on("click", ".aura-shell-toggle", () => this.open_drawer());
		this.$backdrop.on("click", () => this.close_drawer());
		// NB: must not return a value; jQuery treats `return false` as preventDefault, which blocks typing
		$(document).on("keydown", (e) => {
			if (e.key === "Escape") this.close_drawer();
		});
	}
};

aura_theme.start_shell = function () {
	try {
		localStorage.removeItem(`aura:tabs:${frappe.session.user}`); // removed feature
	} catch (e) {
		/* ignore */
	}
	const cfg = frappe.boot.aura_theme;
	if (!cfg || !cfg.enable_shell || aura_theme.safe_mode() || frappe.session.user === "Guest") return;
	try {
		aura_theme.shell = new aura_theme.Shell(cfg);
	} catch (e) {
		// A shell failure must never block the desk: fall back to the stock sidebar.
		document.body.classList.remove("aura-shell-on");
		console.error("[aura_theme] shell failed to start", e);
	}
};
