// Dashboards drawn in the page body:
//   /app, /app/home       -> personal dashboard  (aura_theme.dashboard.get_dashboard)
//   /app/<module>         -> module overview     (aura_theme.menu.get_module_dashboard)
// Both paint instantly from the per-user browser cache, then refresh in the background.
frappe.provide("aura_theme");

const esc = (s) => frappe.utils.escape_html(s == null ? "" : String(s));
const safe_href = (u) => {
	const v = String(u == null ? "" : u);
	const m = v.replace(/[\u0000-\u0020\u007f]/g, "").match(/^([a-z][a-z0-9+.\-]*):/i);
	return m && !/^(https?|mailto)$/i.test(m[1]) ? "#" : v;
};
const ico = (n, size = "md") => frappe.utils.icon(n, size);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const _pct = (cur, prev) => (prev ? Math.round((100 * (cur - prev)) / prev) : cur ? 100 : null);

const num = (n) => {
	try {
		return Number(n).toLocaleString();
	} catch (e) {
		return String(n);
	}
};
const short = (n) => {
	try {
		return frappe.utils.shorten_number(n, frappe.sys_defaults && frappe.sys_defaults.country, 2);
	} catch (e) {
		return num(n);
	}
};

const KIND = {
	todo: { icon: "es-line-tick", label: __("ToDo") },
	approval: { icon: "es-line-double-check", label: __("Approval") },
	mention: { icon: "es-line-chat", label: __("Mention") },
	draft: { icon: "es-line-edit", label: __("Draft") },
	shared: { icon: "es-line-share", label: __("Shared") },
};

function palette() {
	const css = getComputedStyle(document.documentElement);
	const primary = (css.getPropertyValue("--aura-primary") || "#0388F7").trim();
	return [primary, "#F59E0B", "#10B981", "#8B5CF6", "#EF4444", "#06B6D4"];
}

function skeleton() {
	return `<div class="aura-dash-skel">
		<div class="aura-skel-block hero"></div>
		<div class="aura-skel-row">${'<div class="aura-skel-block card"></div>'.repeat(4)}</div>
		<div class="aura-skel-row two"><div class="aura-skel-block tall"></div><div class="aura-skel-block tall"></div></div>
	</div>`;
}

aura_theme.Dashboards = class Dashboards {
	constructor() {
		this.kind = null; // "home" | module name currently shown
		this.filter = "all";
		this.mem = {}; // payload per kind this page load
		this.revalidated = {};
		this.tries = 0;
	}

	host(cb, tries = 0) {
		const $main = $("#page-Workspaces .layout-main");
		if (!$main.length) {
			if (tries < 20) setTimeout(() => this.host(cb, tries + 1), 100);
			return;
		}
		let $el = $main.children(".aura-dash");
		if (!$el.length) {
			$el = $('<div class="aura-dash"></div>').appendTo($main);
			this.bind($el);
			this.kind = null;
		}
		this.$el = $el;
		cb($el);
	}

	// ---------- entry points ----------
	show_home() {
		this.open("home", () => this.fetch_home(), (d) => this.render_home(d), `dash:home`);
	}

	show_module(root) {
		this.current_root = root;
		const period = aura_theme.store.get("dash_period", "month");
		this.period = period;
		this.open(
			`mod:${root.name}:${period}`,
			() =>
				frappe.xcall("aura_theme.menu.get_module_dashboard", {
					page: JSON.stringify({ name: root.name, title: root.title, public: root.public }),
					period,
				}),
			(d) => this.render_module(root, d),
			`dash:mod:${root.name}:${period}`
		);
	}

	open(kind, fetcher, render, store_key) {
		this.host(($el) => {
			const switching = this.kind !== kind;
			this.kind = kind;
			this.render_fn = render;
			if (switching) {
				this.filter = "all";
				const cached = this.mem[kind] || (aura_theme.store.get(store_key, null) || {}).data;
				if (cached) {
					this.mem[kind] = cached;
					render(cached);
				} else {
					$el.html(skeleton());
				}
			}
			if (this.revalidated[kind] && Date.now() - this.revalidated[kind] < 20000) return;
			this.revalidated[kind] = Date.now();
			fetcher()
				.then((data) => {
					if (this.kind !== kind) return;
					const changed = !same(data, this.mem[kind]);
					this.mem[kind] = data;
					aura_theme.store.set(store_key, { t: Date.now(), data });
					if (changed || switching) render(data);
				})
				.catch(() => {
					this.revalidated[kind] = 0;
					if (!this.mem[kind]) this.$el.html(`<div class="aura-dash-loading text-muted">${__("Could not load the dashboard.")}</div>`);
				});
		});
	}

	fetch_home() {
		return frappe.xcall("aura_theme.dashboard.get_dashboard");
	}

	// ---------- home ----------
	render_home(d) {
		if (!this.$el || !d) return;
		this.destroy_charts();
		const hour = new Date().getHours();
		const hello = hour < 12 ? __("Good morning") : hour < 18 ? __("Good afternoon") : __("Good evening");
		const c = d.counts;
		const chip = (key, n, label, tone) =>
			`<button type="button" class="aura-hero-chip ${tone || ""}" data-jump="${key}"><b>${num(n)}</b><span>${label}</span></button>`;

		this.$el.html(`
			<header class="aura-hero">
				<div class="aura-hero-text">
					<span class="aura-hero-date">${esc(frappe.datetime.str_to_user(d.today))}</span>
					<h1>${hello}${frappe.utils.is_rtl() ? "،" : ","} <bdi>${esc(d.user.first_name)}</bdi></h1>
					<p>${
						d.pending
							? __("{0} items need your attention", [num(d.pending)]) + (d.overdue ? ` · ${__("{0} overdue", [num(d.overdue)])}` : "")
							: __("You're all caught up. Nice work.")
					}</p>
				</div>
				<div class="aura-hero-chips">
					${chip("todo", c.todos, __("To do"))}
					${chip("overdue", d.overdue, __("Overdue"), d.overdue ? "warn" : "")}
					${chip("approval", c.approvals, __("Approvals"))}
					${chip("mention", c.mentions, __("Mentions"))}
				</div>
			</header>
			${d.getting_started.show ? this.getting_started(d.getting_started) : ""}
			<section class="aura-kpis">${this.kpis(d)}</section>
			${this.quick(d.quick_create)}
			${d.pending ? this.work(d) : this.caught_up(d)}
		`);
		this.draw_home_charts(d);
		this.apply_filter();
	}

	kpis(d) {
		const c = d.cards;
		const groups = (gs) =>
			gs.length
				? `<ul class="aura-kpi-list">${gs
						.slice(0, 3)
						.map((g) => `<li><a href="${esc(g.route)}"><span>${esc(g.label)}</span><b>${g.count}</b></a></li>`)
						.join("")}</ul>`
				: `<div class="aura-kpi-sub text-muted">${__("Nothing here")}</div>`;
		const card = (key, icon, label, count, body, link) => `
			<article class="aura-kpi aura-kpi-${key} ${count ? "has" : ""}" data-filter="${key}">
				<div class="aura-kpi-top">
					<span class="aura-kpi-icon">${ico(icon)}</span>
					<span class="aura-kpi-label">${label}</span>
					<span class="aura-kpi-go">${ico("es-line-arrow-up-right", "sm")}</span>
				</div>
				<div class="aura-kpi-num">${num(count)}</div>
				${body}
				${link ? `<a class="aura-kpi-link" href="${esc(link)}">${__("Open list")} <span class="aura-arrow">→</span></a>` : ""}
			</article>`;
		const todoShare = c.todos.count ? Math.round((100 * c.todos.overdue) / c.todos.count) : 0;
		return [
			card(
				"todo", "es-line-tick", __("My ToDos"), c.todos.count,
				`<div class="aura-kpi-bar" title="${__("Overdue share")}"><i style="width:${todoShare}%"></i></div>
				 <div class="aura-kpi-sub ${c.todos.overdue ? "aura-bad" : "text-muted"}">${
					c.todos.overdue ? __("{0} overdue", [c.todos.overdue]) : __("None overdue")
				}</div>`,
				c.todos.count ? c.todos.route : ""
			),
			card("approval", "es-line-double-check", __("Waiting for my approval"), c.approvals.count, groups(c.approvals.groups)),
			card("draft", "es-line-edit", __("My drafts"), c.drafts.count, groups(c.drafts.groups)),
			card(
				"inbox", "es-line-email", __("Mentions & shared"), c.inbox.mentions + c.inbox.shared,
				`<div class="aura-kpi-sub text-muted">${__("{0} mentions · {1} shared", [c.inbox.mentions, c.inbox.shared])}</div>`,
				c.inbox.mentions ? c.inbox.mentions_route : ""
			),
		].join("");
	}

	quick(list) {
		if (!list || !list.length) return "";
		return this.quick_html(list.map((q) => ({ route: q.route, label: q.label })));
	}

	quick_html(items) {
		return `<section class="aura-quick">
			<span class="aura-quick-title">${__("Quick actions")}</span>
			${items
				.map((q) => `<a class="aura-quick-btn" href="${esc(q.route)}" title="${esc(__("New {0}", [q.label]))}">
					<span class="aura-quick-plus">${ico("es-line-add", "xs")}</span><span>${esc(q.label)}</span>
				</a>`)
				.join("")}
		</section>`;
	}

	work(d) {
		const chips = [["all", __("All")], ["overdue", __("Overdue")], ["todo", __("ToDos")], ["approval", __("Approvals")],
			["mention", __("Mentions")], ["draft", __("Drafts")], ["shared", __("Shared")]];
		return `<section class="aura-split">
			<div class="aura-panelbox aura-list">
				<div class="aura-box-head">
					<span class="aura-section-title">${__("Needs you now")}</span>
					<div class="aura-chips" role="group" aria-label="${__("Filter")}">${chips.map(([k, l]) => `<button type="button" class="aura-chip" data-chip="${k}" aria-pressed="false"><span>${l}</span><i class="aura-chip-n">0</i></button>`).join("")}</div>
				</div>
				<div class="aura-showing" hidden><span class="aura-showing-text"></span><button type="button" class="aura-showing-clear" data-chip="all">${__("Show all")}</button></div>
				<ul class="aura-rows">${d.items.map((i) => this.row(i)).join("")}</ul>
				<div class="aura-empty text-muted aura-none" hidden>${__("Nothing in this view.")}</div>
			</div>
			<div class="aura-side">
				<div class="aura-panelbox"><span class="aura-section-title">${__("Pending by type")}</span><div class="aura-chart" data-chart="donut"></div></div>
				<div class="aura-panelbox"><span class="aura-section-title">${__("ToDos due this week")}</span><div class="aura-chart" data-chart="week"></div></div>
			</div>
		</section>`;
	}

	row(i) {
		const k = KIND[i.kind];
		return `<li class="aura-row ${i.overdue ? "is-overdue" : ""}" data-kind="${i.kind}" data-overdue="${i.overdue ? 1 : 0}">
			<a href="${esc(i.route)}">
				<span class="aura-row-icon aura-k-${i.kind}">${ico(k.icon, "sm")}</span>
				<span class="aura-row-main">
					<span class="aura-row-title">${esc(i.title)}</span>
					<span class="aura-row-meta">${esc(i.meta)}</span>
				</span>
				<span class="aura-row-note">${esc(i.note)}</span>
			</a>
		</li>`;
	}

	caught_up(d) {
		const f = d.fallback || { cards: [], charts: [], recent: [] };
		return `<section class="aura-panelbox aura-caught">
				<div class="aura-caught-mark">${ico("es-line-double-check", "xl")}</div>
				<div><h2>${__("You're all caught up")}</h2><p class="text-muted">${__("Nothing is waiting on you. Here is where things stand.")}</p></div>
			</section>
			<section class="aura-counts">${f.cards
				.map((c) => `<a class="aura-count-card" href="${esc(c.route)}"><span class="aura-count-label">${esc(c.label)}</span><b>${num(c.total)}</b><span class="text-muted">${__("{0} this month", [num(c.month)])}</span></a>`)
				.join("")}</section>
			${f.charts.length ? `<section class="aura-charts">${f.charts.map((c) => `<div class="aura-panelbox"><span class="aura-section-title">${esc(c.title)}</span><div class="aura-chart" data-dchart="${esc(c.name)}" data-type="${esc(c.type)}" data-color="${esc(c.color || "")}"></div></div>`).join("")}</section>` : ""}
			${f.recent.length ? `<section class="aura-panelbox"><span class="aura-section-title">${__("Recently opened")}</span><ul class="aura-rows">${f.recent.map((r) => `<li class="aura-row"><a href="${esc(r.route)}"><span class="aura-row-main"><span class="aura-row-title">${esc(r.title)}</span></span></a></li>`).join("")}</ul></section>` : ""}`;
	}

	getting_started(g) {
		const boards = (g.boards || [])
			.map((b) => `<div class="aura-board">
				<div class="aura-board-head"><b>${esc(b.title)}</b><span class="text-muted">${b.done}/${b.steps.length}</span></div>
				<div class="aura-progress"><i style="width:${b.steps.length ? (100 * b.done) / b.steps.length : 0}%"></i></div>
				<ul>${b.steps.map((s) => this.step(s)).join("")}</ul>
			</div>`)
			.join("");
		return `<section class="aura-panelbox aura-gs">
			<div class="aura-gs-head">
				<div><span class="aura-section-title">${__("Getting started")}</span>
					<p class="text-muted">${__("New here? Take a two-minute tour, then follow the setup checklists below.")}</p></div>
				<div class="aura-gs-actions">
					<button type="button" class="btn btn-primary btn-sm aura-tour-btn">${__("Take the tour")}</button>
					<button type="button" class="btn btn-default btn-sm aura-gs-dismiss">${__("Dismiss")}</button>
				</div>
			</div>
			${boards ? `<div class="aura-boards">${boards}</div>` : ""}
		</section>`;
	}

	step(s) {
		const body = `<span class="aura-step-dot ${s.done ? "done" : ""}">${s.done ? ico("es-line-tick", "xs") : ""}</span><span>${esc(s.title)}</span>`;
		if (s.video) return `<li><a href="${esc(safe_href(s.video))}" target="_blank" rel="noopener">${body}</a></li>`;
		if (s.route) return `<li><a href="${esc(s.route)}">${body}</a></li>`;
		return `<li><span class="aura-step-static">${body}</span></li>`;
	}

	// Charts are drawn only once their box has a width (frappe-charts truncates every axis
	// label to "..." when it measures 0) and are unbound again before the next render, so a
	// window resize never calls into DOM that has been replaced.
	chart(el, cfg, tries = 0) {
		if (!el) return;
		if (el.clientWidth < 40 && tries < 30) return setTimeout(() => this.chart(el, cfg, tries + 1), 100);
		if (!document.body.contains(el)) return;
		try {
			const c = new frappe.Chart(el, cfg);
			// frappe-charts redraws on every window resize and throws once its container has been
			// replaced by a re-render; the dashboard sizes itself with CSS, so drop the listener.
			if (c.unbindWindowEvents) c.unbindWindowEvents();
			(this._charts = this._charts || []).push(c);
			return c;
		} catch (e) {
			console.warn("[aura_theme] chart skipped", e);
		}
	}

	destroy_charts() {
		(this._charts || []).forEach((c) => {
			try {
				c.unbindWindowEvents && c.unbindWindowEvents();
			} catch (e) {
				/* already gone */
			}
		});
		this._charts = [];
	}

	draw_home_charts(d) {
		this.destroy_charts();
		if (!frappe.Chart) return;
		const colors = palette();
		const donut = this.$el.find('[data-chart="donut"]')[0];
		if (donut && d.pending_by_type.length) {
			this.chart(donut, {
				type: "donut", height: 200, colors,
				data: { labels: d.pending_by_type.map((p) => p.label), datasets: [{ values: d.pending_by_type.map((p) => p.value) }] },
			});
		}
		const week = this.$el.find('[data-chart="week"]')[0];
		if (week) {
			// plain HTML bars: the labels are real text and nothing can truncate them
			const vals = d.due_week.values || [];
			const max = Math.max(1, ...vals);
			week.innerHTML = `<div class="aura-weekbars">${(d.due_week.labels || [])
				.map((l, i) => `<div class="aura-weekbar${vals[i] ? "" : " is-empty"}">
					<b>${vals[i] || ""}</b><i style="--h:${Math.round(((vals[i] || 0) / max) * 100)}%"></i><span>${esc(l)}</span></div>`)
				.join("")}</div>`;
		}
		this.draw_standard_charts();
	}

	// Dashboard Charts the user is permitted to see, fetched one by one so the page is
	// already usable while they appear.
	draw_standard_charts() {
		if (!frappe.Chart) return;
		const colors = palette();
		this.$el.find("[data-dchart]").each((_, el) => {
			const name = el.dataset.dchart;
			frappe
				.xcall("frappe.desk.doctype.dashboard_chart.dashboard_chart.get", { chart_name: name })
				.then((r) => {
					this.chart(el, {
						type: ["bar", "line", "pie", "percentage", "donut"].includes(el.dataset.type) ? el.dataset.type : "bar",
						height: 220,
						colors: el.dataset.color ? [el.dataset.color] : colors,
						data: r,
					});
				})
				.catch(() => (el.innerHTML = `<div class="text-muted">${__("Chart unavailable")}</div>`));
		});
	}

	// ---------- module overview ----------
	money(v, currency) {
		let txt;
		try {
			txt = short(v);
		} catch (e) {
			txt = num(v);
		}
		return `${esc(txt)}${currency ? ` <small>${esc(currency)}</small>` : ""}`;
	}

	delta(p) {
		if (p == null) return "";
		const up = p >= 0;
		return `<span class="aura-delta ${up ? "up" : "down"}">${up ? "▲" : "▼"} ${Math.abs(p)}%</span>`;
	}

	// 30-day area sparkline as inline SVG; colour comes from currentColor
	spark(values, w = 220, h = 44) {
		const max = Math.max(1, ...values);
		const step = w / (values.length - 1);
		const pts = values.map((v, i) => [i * step, h - 4 - ((h - 8) * v) / max]);
		const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
		return `<svg class="aura-spark2" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
			<path d="${line} L${w} ${h} L0 ${h} Z" fill="currentColor" opacity="0.12"/>
			<path d="${line}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
		</svg>`;
	}

	render_module(root, d) {
		if (!this.$el || !d) return;
		const cur = d.currency;
		const periods = [["month", __("This month")], ["30d", __("Last 30 days")], ["quarter", __("This quarter")], ["year", __("This year")]];
		const quick = (d.docs || []).filter((s) => s.new).slice(0, 4);

		const tiles = (d.highlights || [])
			.map((h) => `<a class="aura-hl tone-${h.tone}" href="${esc(h.route)}">
				<span class="aura-hl-label">${esc(h.label)}</span>
				<span class="aura-hl-value">${h.kind === "money" ? this.money(h.value, cur) : num(h.value)}</span>
				<span class="aura-hl-foot">${h.delta != null ? `${this.delta(h.delta)} <span class="text-muted">${__("vs previous period")}</span>` : `<span class="text-muted">${__("Open list")} →</span>`}</span>
			</a>`)
			.join("");

		const numbers = (d.number_cards || [])
			.map((n) => `<a class="aura-hl tone-primary" href="${esc(n.route)}"><span class="aura-hl-label">${esc(n.label)}</span><span class="aura-hl-value">${esc(short(n.value))}</span><span class="aura-hl-foot text-muted">${__("From this workspace")}</span></a>`)
			.join("");

		const attention = (d.attention || [])
			.map((a) => `<li class="aura-row"><a href="${esc(a.route)}">
				<span class="aura-dot tone-${a.tone}"></span>
				<span class="aura-row-main"><span class="aura-row-title">${esc(a.name)}</span><span class="aura-row-meta">${esc(a.label)} · ${esc(a.note)}</span></span>
				${a.amount ? `<span class="aura-row-note">${this.money(a.amount, cur)}</span>` : ""}</a></li>`)
			.join("");

		const docs = (d.docs || [])
			.map((s) => `<article class="aura-stat">
				<div class="aura-stat-top">
					<span class="aura-stat-label">${esc(s.label)}</span>
					${this.delta(_pct(s.period, s.prev))}
				</div>
				<div class="aura-stat-num">${num(s.period)}<small>${__("in period")}</small></div>
				<div class="aura-stat-spark">${this.spark(s.series)}</div>
				<ul class="aura-stat-facts">
					<li><span>${__("Total")}</span><b>${num(s.total)}</b></li>
					${s.amount != null ? `<li><span>${__("Value")}</span><b>${this.money(s.amount, cur)}</b></li>` : ""}
					${s.outstanding ? `<li><span>${__("Outstanding")}</span><b>${this.money(s.outstanding, cur)}</b></li>` : ""}
					${s.overdue ? `<li class="bad"><span>${__("Overdue")}</span><b>${num(s.overdue)}</b></li>` : ""}
					${s.drafts ? `<li><span>${__("Drafts")}</span><b>${num(s.drafts)}</b></li>` : ""}
				</ul>
				<div class="aura-stat-actions">
					<a class="btn btn-default btn-xs" href="${esc(s.route)}">${__("Open")}</a>
					${s.new ? `<a class="btn btn-primary-light btn-xs" href="${esc(s.new)}">+ ${__("New")}</a>` : ""}
				</div>
			</article>`)
			.join("");

		const masters = (d.masters || [])
			.map((m) => `<a class="aura-chipcount" href="${esc(m.route)}"><span>${esc(m.label)}</span><b>${num(m.total)}</b></a>`)
			.join("");

		const recent = (d.recent || [])
			.map((r) => `<li class="aura-row"><a href="${esc(r.route)}">
				<span class="aura-row-main"><span class="aura-row-title">${esc(r.name)}</span><span class="aura-row-meta">${esc(r.label)} · ${esc(r.by)}</span></span>
				${r.status ? `<span class="aura-badge">${esc(r.status)}</span>` : ""}
				<span class="aura-row-note">${esc(frappe.datetime.prettyDate(r.modified))}</span></a></li>`)
			.join("");

		const charts = []
			.concat(d.trend ? [`<div class="aura-panelbox wide"><span class="aura-section-title">${__("Activity · last 30 days")}</span><div class="aura-chart" data-trend></div></div>`] : [])
			.concat(d.value_by_month ? [`<div class="aura-panelbox"><span class="aura-section-title">${esc(d.value_by_month.title)}</span><div class="aura-chart" data-vbm></div></div>`] : [])
			.concat((d.status_charts || []).map((c, i) => `<div class="aura-panelbox"><span class="aura-section-title">${esc(c.title)}</span><div class="aura-chart" data-schart="${i}"></div></div>`))
			.concat((d.widget_charts || []).map((c) => `<div class="aura-panelbox"><span class="aura-section-title">${esc(c.title)}</span><div class="aura-chart" data-dchart="${esc(c.name)}" data-type="${esc(c.type)}" data-color="${esc(c.color || "")}"></div></div>`));

		this.$el.html(`
			<header class="aura-hero module">
				<div class="aura-hero-text">
					<span class="aura-hero-date">${__("Overview")}</span>
					<h1><span class="aura-hero-icon">${ico(root.icon || "folder-normal", "lg")}</span>${esc(__(root.title))}</h1>
					<p>${__("Performance, trends and what needs attention in this module.")}</p>
				</div>
				<div class="aura-seg-hero" role="tablist">${periods.map(([k, l]) => `<button type="button" role="tab" class="${d.period === k ? "on" : ""}" data-period="${k}">${l}</button>`).join("")}</div>
			</header>
			${quick.length ? this.quick_html(quick.map((x) => ({ route: x.new, label: x.label }))) : ""}
			${tiles || numbers ? `<section class="aura-hls">${tiles}${numbers}</section>` : ""}
			${attention ? `<section class="aura-split">
				<div class="aura-panelbox"><span class="aura-section-title">${__("Needs attention")}</span><ul class="aura-rows">${attention}</ul></div>
				<div class="aura-panelbox"><span class="aura-section-title">${__("Latest activity")}</span><ul class="aura-rows">${recent || `<li class="aura-empty text-muted">${__("Nothing yet.")}</li>`}</ul></div>
			</section>` : ""}
			${charts.length ? `<section class="aura-mcharts">${charts.join("")}</section>` : ""}
			${docs ? `<section><div class="aura-section-head"><span class="aura-section-title">${__("Documents")}</span></div><div class="aura-stats">${docs}</div></section>` : ""}
			${masters ? `<section class="aura-panelbox"><span class="aura-section-title">${__("Masters & setup")}</span><div class="aura-chipcounts">${masters}</div></section>` : ""}
			${!attention && recent ? `<section class="aura-panelbox"><span class="aura-section-title">${__("Latest activity")}</span><ul class="aura-rows">${recent}</ul></section>` : ""}
			${!docs && !masters ? `<div class="aura-empty text-muted">${__("No documents to summarise yet.")}</div>` : ""}
		`);

		if (frappe.Chart) {
			this.destroy_charts();
			const colors = palette();
			const trend = this.$el.find("[data-trend]")[0];
			if (trend && d.trend) {
				this.chart(trend, {
					type: "line", height: 240, colors,
					data: { labels: d.trend.labels, datasets: d.trend.datasets.map((x) => ({ name: x.name, values: x.values })) },
					lineOptions: { regionFill: 1, hideDots: 1, spline: 1 },
					axisOptions: { xIsSeries: 1, xAxisMode: "tick" },
				});
			}
			const vbm = this.$el.find("[data-vbm]")[0];
			if (vbm && d.value_by_month) {
				this.chart(vbm, {
					type: "bar", height: 240, colors: [colors[0]],
					data: { labels: d.value_by_month.labels, datasets: [{ values: d.value_by_month.values }] },
					barOptions: { spaceRatio: 0.45 },
				});
			}
			(d.status_charts || []).forEach((c, i) => {
				const el = this.$el.find(`[data-schart="${i}"]`)[0];
				if (el) this.chart(el, { type: "donut", height: 240, colors: c.colors, data: { labels: c.labels, datasets: [{ values: c.values }] } });
			});
			this.draw_standard_charts();
		}
	}

	// ---------- filter + events ----------
	apply_filter() {
		const f = this.filter;
		const rows = this.$el.find(".aura-row[data-kind]").toArray();
		const counts = { all: rows.length, overdue: 0 };
		let shown = 0;
		rows.forEach((li) => {
			counts[li.dataset.kind] = (counts[li.dataset.kind] || 0) + 1;
			if (li.dataset.overdue === "1") counts.overdue++;
			const ok = f === "all" || li.dataset.kind === f || (f === "overdue" && li.dataset.overdue === "1");
			li.hidden = !ok;
			if (ok) shown++;
		});
		let label = "";
		this.$el.find(".aura-chip").each((_, b) => {
			const on = b.dataset.chip === f;
			const n = counts[b.dataset.chip] || 0;
			b.classList.toggle("on", on);
			b.classList.toggle("is-zero", !n && !on);
			b.setAttribute("aria-pressed", on ? "true" : "false");
			b.querySelector(".aura-chip-n").textContent = n;
			if (on) label = b.querySelector("span").textContent;
		});
		const $s = this.$el.find(".aura-showing");
		$s.prop("hidden", f === "all");
		$s.find(".aura-showing-text").html(`${__("Showing")}: <b>${esc(label)}</b> · ${__("{0} items", [shown])}`);
		this.$el.find(".aura-none").prop("hidden", shown > 0 || !rows.length);
	}

	set_filter(f, scroll) {
		this.filter = f;
		this.apply_filter();
		if (scroll) this.$el.find(".aura-list")[0]?.scrollIntoView({ behavior: "smooth", block: "start" });
	}

	bind($el) {
		$el.on("click", "[data-period]", (e) => {
			aura_theme.store.set("dash_period", e.currentTarget.dataset.period);
			this.kind = null; // force a fresh open for the new period
			const root = this.current_root;
			if (root) this.show_module(root);
		});
		$el.on("click", ".aura-chip, .aura-showing-clear", (e) => this.set_filter(e.currentTarget.dataset.chip));
		$el.on("click", "[data-jump]", (e) => this.set_filter(e.currentTarget.dataset.jump, true));
		$el.on("click", ".aura-kpi", (e) => {
			if ($(e.target).closest("a").length) return; // real links keep their own target
			const map = { todo: "todo", approval: "approval", draft: "draft", inbox: "mention" };
			this.set_filter(map[e.currentTarget.dataset.filter] || "all", true);
		});
		$el.on("click", ".aura-tour-btn", () => aura_theme.tour && aura_theme.tour.start());
		$el.on("click", ".aura-gs-dismiss", async () => {
			const d = this.mem.home;
			if (d) {
				d.getting_started.show = false;
				aura_theme.store.set("dash:home", { t: Date.now(), data: d });
				this.render_home(d);
			}
			try {
				await frappe.xcall("aura_theme.dashboard.dismiss_getting_started");
			} catch (e) {
				/* shown again next visit; harmless */
			}
		});
	}
};

aura_theme.show_dashboard = function () {
	if (!aura_theme.dashboards) aura_theme.dashboards = new aura_theme.Dashboards();
	aura_theme.dashboards.show_home();
};

aura_theme.show_module_dashboard = function (root) {
	if (!aura_theme.dashboards) aura_theme.dashboards = new aura_theme.Dashboards();
	aura_theme.dashboards.show_module(root);
};
