// Enhancements for the screens people live in. Every piece is optional and fenced
// with try/catch: if Frappe changes something, the stock screen simply stays as it is.
//   1. List view  -> status tabs with live counts
//   2. Form       -> summary strip (party, dates, totals, status) above the fields
import { esc, can_patch } from "./utils";
frappe.provide("aura_theme");

const safe = (fn) => {
	try {
		return fn();
	} catch (e) {
		console.warn("[aura_theme] screen enhancement skipped", e);
	}
};

const STATUS_DOT = {
	paid: "#10B981", completed: "#10B981", submitted: "#10B981", closed: "#10B981", approved: "#10B981",
	delivered: "#10B981", billed: "#10B981", active: "#10B981", enabled: "#10B981",
	unpaid: "#F59E0B", pending: "#F59E0B", open: "#F59E0B", "to bill": "#F59E0B", "to deliver": "#F59E0B",
	"to deliver and bill": "#F59E0B", "partly paid": "#F59E0B", "in process": "#F59E0B",
	overdue: "#EF4444", cancelled: "#EF4444", rejected: "#EF4444", expired: "#EF4444", disabled: "#EF4444",
	draft: "#9CA3AF", return: "#3B82F6", "credit note issued": "#3B82F6", ordered: "#3B82F6",
};
const dot = (name) => STATUS_DOT[String(name).toLowerCase()] || "#8B5CF6";

// ======================================================================
// 1. List view: status tabs
// ======================================================================
const COUNTS_TTL = 5000; // ms a tab count answer is reused
const COUNTS_WAIT = 300; // ms of quiet before asking again

aura_theme.lists = {
	_counts: new Map(), // doctype + field + other filters -> { t, doctype, rows }

	// which field drives the tabs for a doctype
	field_for(doctype) {
		const meta = frappe.get_meta(doctype);
		if (!meta) return null;
		const has = (f) => !!frappe.meta.get_docfield(doctype, f);
		if (has("workflow_state") && frappe.workflow && frappe.workflow.workflows && frappe.workflow.workflows[doctype]) return "workflow_state";
		if (has("status")) return "status";
		if (frappe.model.is_submittable(doctype)) return "docstatus";
		return null;
	},

	label(field, name) {
		if (field !== "docstatus") return __(name);
		return { 0: __("Draft"), 1: __("Submitted"), 2: __("Cancelled") }[name] || name;
	},

	// dot colours are looked up by the stored value, never by the translated label
	dot_key(field, name) {
		return field === "docstatus" ? { 0: "draft", 1: "submitted", 2: "cancelled" }[name] : name;
	},

	enhance(list) {
		if (!list || list._aura || list.view !== "List" || !list.$frappe_list || !list.filter_area) return;
		const field = this.field_for(list.doctype);
		list._aura = { field };
		this.avatars(list);
		if (!field) return;
		list._aura.$tabs = $('<div class="aura-tabs" role="tablist"></div>').insertBefore(list.$frappe_list);

		// refresh the counts whenever the list refreshes
		if (can_patch(list, "refresh", "ListView")) {
			const orig = list.refresh.bind(list);
			list.refresh = (...args) => {
				const r = orig(...args);
				Promise.resolve(r).then(() => this.schedule(list), () => {});
				return r;
			};
		}

		list._aura.$tabs.on("click", ".aura-tab", (e) => this.pick(list, e.currentTarget.dataset.v));
		this.listen();
		this.update(list);
	},

	// several refreshes in a row become one count
	schedule(list) {
		this.listen();
		clearTimeout(list._aura.timer);
		list._aura.timer = setTimeout(() => this.update(list), COUNTS_WAIT);
	},

	// Frappe's list view drops every "list_update" listener when it sets up its own,
	// so this one is attached again after each refresh.
	listen() {
		if (!frappe.realtime) return;
		this._on_update = this._on_update || ((data) => this.forget(data && data.doctype));
		frappe.realtime.off("list_update", this._on_update);
		frappe.realtime.on("list_update", this._on_update);
	},

	forget(doctype) {
		this._counts.forEach((hit, key) => hit.doctype === doctype && this._counts.delete(key));
	},

	// A small picture (or coloured initials) in front of every row's title
	avatars(list) {
		const hues = ["#0388F7", "#10B981", "#F59E0B", "#8B5CF6", "#EF4444", "#06B6D4", "#EC4899", "#84CC16"];
		const decorate = () => {
			if (!list.$result || !list.$result.length) return;
			list.$result.find(".list-row-container:not([data-aura])").each((_, row) => {
				row.setAttribute("data-aura", "1");
				const $a = $(row).find(".list-subject a").first();
				if (!$a.length) return;
				const name = row.querySelector("[data-name]")?.getAttribute("data-name") || $(row).find("input[data-name]").attr("data-name");
				const doc = (list.data || []).find((d) => d.name === name);
				const url = doc && list.get_image_url ? list.get_image_url(doc) : null;
				const text = ($a.text() || "").trim();
				let html;
				if (url) {
					html = `<span class="aura-av"><img src="${esc(url)}" alt="" loading="lazy"></span>`;
				} else {
					const words = text.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean);
					const ini = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 2)).toUpperCase();
					let h = 0;
					for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
					const c = hues[h % hues.length];
					html = `<span class="aura-av" style="--av:${c}">${esc(ini)}</span>`;
				}
				$a.closest(".ellipsis, .level-item").first().before(html);
			});
		};
		new MutationObserver(decorate).observe(list.$result[0], { childList: true, subtree: true });
		decorate();
	},

	pick(list, value) {
		const { field } = list._aura;
		const fa = list.filter_area;
		if (value === "") return fa.remove(field);
		const v = field === "docstatus" ? Number(value) : value;
		// If the field is one of the boxes in the filter bar (Status usually is), set that box.
		// FilterArea.add() would not do: it treats any value in the box as "filter exists".
		const box = list.page.fields_dict && list.page.fields_dict[field];
		if (box) return box.set_value(v);
		const existing = fa.filter_list && fa.filter_list.get_filter && fa.filter_list.get_filter(field);
		if (existing) existing.remove();
		fa.add([[list.doctype, field, "=", v]]);
	},

	async update(list) {
		const a = list._aura;
		if (!a || !a.$tabs.length || !a.$tabs.closest("body").length) return;
		const { field } = a;
		const all = list.get_filters_for_args();
		const others = all.filter((f) => !(f[1] === field && f[0] === list.doctype));
		const current = all.find((f) => f[1] === field && f[0] === list.doctype && f[2] === "=");
		const active = current ? String(current[3]) : "";
		const key = JSON.stringify([list.doctype, field, others]);
		const seq = (a.seq = (a.seq || 0) + 1);
		const hit = this._counts.get(key);
		let rows = hit && Date.now() - hit.t < COUNTS_TTL ? hit.rows : null;
		if (!rows) {
			try {
				rows = await frappe.xcall("frappe.desk.listview.get_group_by_count", {
					doctype: list.doctype, current_filters: JSON.stringify(others), field,
				});
			} catch (e) {
				return;
			}
			this._counts.set(key, { t: Date.now(), doctype: list.doctype, rows });
			if (seq !== a.seq) return; // the filters changed while this was on its way
		}
		const total = rows.reduce((n, r) => n + r.count, 0);
		rows = rows.filter((r) => r.name !== null && r.name !== "").slice(0, 8);
		if (rows.length < 2 && !active) return a.$tabs.empty();
		const tab = (v, label, n, color) => `<button type="button" role="tab" class="aura-tab ${String(v) === active ? "on" : ""}" data-v="${esc(v)}" aria-selected="${String(v) === active}">
			${color ? `<i class="aura-tab-dot" style="background:${color}"></i>` : ""}<span>${esc(label)}</span><b>${n}</b></button>`;
		a.$tabs.html(
			tab("", __("All"), total) + rows.map((r) => tab(r.name, this.label(field, r.name), r.count, dot(this.dot_key(field, r.name)))).join("")
		);
	},

	watch(tries = 0) {
		const route = frappe.get_route() || [];
		if (route[0] !== "List") return;
		const list = window.cur_list;
		if (list && list.doctype === route[1] && list.$frappe_list) return safe(() => this.enhance(list));
		if (tries < 25) setTimeout(() => this.watch(tries + 1), 120);
	},
};

// ======================================================================
// 2. Form: summary strip
// ======================================================================
// the strip is built as HTML, so free text is escaped before Frappe formats it;
// links, currencies and dates keep Frappe's own markup
const FREE_TEXT = ["Data", "Small Text", "Text", "Long Text", "Read Only", "Select", "Autocomplete"];

aura_theme.forms = {
	first(frm, names) {
		for (const n of names) {
			const df = frappe.meta.get_docfield(frm.doctype, n);
			const v = frm.doc[n];
			if (df && v !== undefined && v !== null && v !== "") return { df, v, n };
		}
		return null;
	},

	fmt(frm, hit) {
		try {
			const v = typeof hit.v === "string" && FREE_TEXT.includes(hit.df.fieldtype) ? esc(hit.v) : hit.v;
			return frappe.format(v, hit.df, { only_value: true }, frm.doc);
		} catch (e) {
			return esc(hit.v);
		}
	},

	render(frm) {
		const $old = frm.wrapper && $(frm.wrapper).find(".aura-summary");
		if ($old && $old.length) $old.remove();
		if (!frm || frm.is_new() || !frm.layout || !frm.layout.wrapper) return;

		const party = this.first(frm, ["customer_name", "supplier_name", "employee_name", "party_name", "lead_name", "student_name", "patient_name", "customer", "supplier", "employee", "party", "title"]);
		const date = this.first(frm, ["posting_date", "transaction_date", "schedule_date", "start_date", "date"]);
		const due = this.first(frm, ["due_date", "delivery_date", "valid_till", "end_date", "expected_end_date"]);
		const total = this.first(frm, ["grand_total", "rounded_total", "total_amount", "amount", "total"]);
		const owing = this.first(frm, ["outstanding_amount"]);

		let status = null;
		try {
			status = frappe.get_indicator(frm.doc, frm.doctype);
		} catch (e) {
			status = null;
		}

		const today = frappe.datetime.get_today();
		const late = !!(due && owing && owing.v > 0 && frm.doc.docstatus === 1 && String(due.v) < today);

		const card = (cls, label, html) => `<div class="aura-sum ${cls || ""}"><span class="aura-sum-label">${esc(label)}</span><span class="aura-sum-value">${html}</span></div>`;
		const cards = [];
		if (party) cards.push(card("party", __(party.df.label), this.fmt(frm, party)));
		if (date) cards.push(card("", __(date.df.label), this.fmt(frm, date)));
		if (due) cards.push(card(late ? "bad" : "", late ? __("Overdue since") : __(due.df.label), this.fmt(frm, due)));
		if (total) cards.push(card("money", __(total.df.label), this.fmt(frm, total)));
		if (owing) cards.push(card(owing.v > 0 ? "owing" : "paid", __(owing.df.label), this.fmt(frm, owing)));
		if (cards.length < 3) return;

		$(`<section class="aura-summary" aria-label="${__("Summary")}">${cards.join("")}</section>`).insertBefore(frm.layout.wrapper);
	},
};

// ======================================================================
// 4. Link fields: link icon, "open" and "create new" buttons beside the input
// ======================================================================
aura_theme.links = {
	patch() {
		const C = frappe.ui.form.ControlLink;
		if (C?.prototype._aura_links || !can_patch(C?.prototype, "make_input", "ControlLink")) return;
		C.prototype._aura_links = true;
		const make_input = C.prototype.make_input;
		C.prototype.make_input = function (...a) {
			const r = make_input.apply(this, a);
			try {
				aura_theme.links.decorate(this);
			} catch (e) {
				console.warn("[aura_theme] link field decoration skipped", e);
			}
			return r;
		};
	},

	decorate(ctrl) {
		// main form fields only: not child-table cells, filters or bare inputs
		if (!ctrl.frm || ctrl.only_input || ctrl.frm.doctype !== ctrl.df.parent || !ctrl.$input_area) return;
		ctrl.$input_area.addClass("aura-link-field");
		ctrl.$input_area.find(".link-field").prepend(`<span class="aura-link-ico">${frappe.utils.icon("es-line-link", "sm")}</span>`);

		const $acts = $(`<span class="aura-link-actions">
			<button type="button" class="aura-link-open" title="${__("Open")}" hidden>${frappe.utils.icon("es-line-arrow-up-right", "sm")}</button>
			<button type="button" class="aura-link-add" title="${__("Create a new one")}" hidden>${frappe.utils.icon("es-line-add", "sm")}</button>
		</span>`).appendTo(ctrl.$input_area);

		const refresh = () => {
			let v = "";
			try {
				v = ctrl.get_value();
			} catch (e) {
				v = "";
			}
			const dt = ctrl.get_options && ctrl.get_options();
			const editable = !ctrl.df.read_only && !ctrl.disabled;
			$acts.find(".aura-link-open").prop("hidden", !(v && dt && frappe.model.can_read(dt)));
			$acts.find(".aura-link-add").prop("hidden", !(editable && dt && frappe.model.can_create(dt)));
		};
		$acts.on("click", ".aura-link-open", () => ctrl.$link_open && ctrl.$link_open[0] && ctrl.$link_open[0].click());
		$acts.on("click", ".aura-link-add", () => ctrl.new_doc && ctrl.new_doc());
		ctrl.$input.on("change blur focus input", () => setTimeout(refresh, 0));
		const sfi = ctrl.set_formatted_input.bind(ctrl);
		ctrl.set_formatted_input = (...a) => {
			const r = sfi(...a);
			setTimeout(refresh, 0);
			return r;
		};
		setTimeout(refresh, 0);
	},
};

aura_theme.start_screens = function () {
	if (aura_theme.safe_mode()) return;
	safe(() => aura_theme.links.patch());
	$(document).on("form-refresh", (e, frm) => safe(() => aura_theme.forms.render(frm)));
	frappe.router.on("change", () => aura_theme.lists.watch());
	aura_theme.lists.watch();
};
