// Hijri (Umm al-Qura) dates on Date fields. Optional: Theme Settings > Enable Hijri Dates.
//  - the date picker gets a Gregorian | Hijri switch; the Hijri view shows each day's
//    Gregorian equivalent underneath
//  - a small line under the field shows the Hijri equivalent of the stored date
// The database always stores the Gregorian date: picking in Hijri converts first, then
// selects through the normal picker, so validation and formats are untouched.
import { can_patch } from "./utils";
frappe.provide("aura_theme");

const nfNum = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { year: "numeric", month: "numeric", day: "numeric" });

const H = (aura_theme.hijri = {
	ar: () => String(frappe.boot.lang || (frappe.boot.user && frappe.boot.user.language) || "en").startsWith("ar"),
	loc() {
		return `${this.ar() ? "ar" : "en"}-u-ca-islamic-umalqura-nu-latn`;
	},

	to_hijri(date) {
		const o = {};
		nfNum.formatToParts(date).forEach((p) => {
			if (p.type === "year" || p.type === "month" || p.type === "day") o[p.type] = parseInt(p.value, 10);
		});
		return o;
	},

	// Tabular estimate, then verified (and nudged) against the real Umm al-Qura calendar
	to_greg(hy, hm, hd) {
		const jd = hd + Math.ceil(29.5 * (hm - 1)) + (hy - 1) * 354 + Math.floor((3 + 11 * hy) / 30) + 1948439.5 - 1;
		const t0 = new Date(Math.round((jd - 2440587.5) * 86400000));
		const base = new Date(t0.getUTCFullYear(), t0.getUTCMonth(), t0.getUTCDate(), 12);
		for (let k = -4; k <= 4; k++) {
			const c = new Date(base.getFullYear(), base.getMonth(), base.getDate() + k, 12);
			const h = this.to_hijri(c);
			if (h.year === hy && h.month === hm && h.day === hd) return c;
		}
		return null;
	},

	month_length(hy, hm) {
		return this.to_greg(hy, hm, 30) ? 30 : 29;
	},

	month_name(hy, hm) {
		const d = this.to_greg(hy, hm, 1) || new Date();
		return new Intl.DateTimeFormat(this.loc(), { month: "long" }).format(d);
	},

	// "Jumada II 1, 1448 AH"  /  "1 جمادى الآخرة 1448 هـ"
	label(date) {
		const h = this.to_hijri(date);
		const m = this.month_name(h.year, h.month);
		return this.ar() ? `${h.day} ${m} ${h.year} ${__("AH")}` : `${m} ${h.day}, ${h.year} ${__("AH")}`;
	},

	dow_names() {
		const f = new Intl.DateTimeFormat(this.ar() ? "ar" : "en", { weekday: "short" });
		return [0, 1, 2, 3, 4, 5, 6].map((i) => f.format(new Date(2023, 0, 1 + i, 12))); // Sunday first
	},

	// ---------- field decoration ----------
	attach(ctrl) {
		if (ctrl._aura_h || !ctrl.datepicker || ctrl.df.fieldtype !== "Date") return;
		ctrl._aura_h = true;

		// 1. Hijri line under the field (not for bare inputs such as filter boxes)
		const $hint = $('<div class="aura-hijri-hint" hidden></div>');
		// after BOTH the input and the read-only value (shown instead of the input on
		// submitted documents), so the line always sits beneath what you see
		if (!ctrl.only_input && ctrl.$input_wrapper && ctrl.$input_wrapper.length) {
			const $value = ctrl.$input_wrapper.find(".control-value");
			if ($value.length) $hint.insertAfter($value);
			else ctrl.$input_wrapper.append($hint);
		}
		const update = () => {
			let v = null;
			try {
				v = ctrl.get_value();
			} catch (e) {
				v = null;
			}
			const d = v ? frappe.datetime.str_to_obj(v) : null;
			if (!d || isNaN(d.getTime())) return $hint.prop("hidden", true);
			$hint.text(`${__("Hijri")}: ${this.label(d)}`).prop("hidden", false);
		};
		const sfi = ctrl.set_formatted_input.bind(ctrl);
		ctrl.set_formatted_input = (...a) => {
			const r = sfi(...a);
			update();
			return r;
		};
		ctrl.$input.on("change blur", () => setTimeout(update, 0));
		update();

		// 2. every Gregorian day cell also shows its Hijri day, small, underneath
		const dp = ctrl.datepicker;
		const prev_render = dp.opts.onRenderCell;
		dp.opts.onRenderCell = (date, type) => {
			const base = (prev_render && prev_render(date, type)) || {};
			if (type !== "day") return base;
			try {
				const h = this.to_hijri(date);
				return {
					...base,
					html: `<b class="aura-g">${date.getDate()}</b><i class="aura-hj">${h.day === 1 ? `${h.day}/${h.month}` : h.day}</i>`,
				};
			} catch (e) {
				return base;
			}
		};
		try {
			dp.update("onRenderCell", dp.opts.onRenderCell);
		} catch (e) {
			/* cells pick it up the next time the month is drawn */
		}

		// 3. calendar switch inside the picker popup
		const prev = dp.opts.onShow;
		dp.opts.onShow = (...a) => {
			if (prev) prev(...a);
			this.mount(ctrl);
		};
	},

	mount(ctrl) {
		const $dp = ctrl.datepicker.$datepicker;
		if (!$dp.find(".aura-cal-seg").length) {
			$dp.prepend(`<div class="aura-cal-seg" role="tablist">
				<button type="button" data-m="g">${__("Gregorian")}</button>
				<button type="button" data-m="h">${__("Hijri")}</button>
			</div>`);
			$dp.append('<div class="aura-cal" hidden></div>');
			$dp.on("click", ".aura-cal-seg button", (e) => {
				e.preventDefault();
				e.stopPropagation();
				this.set_mode(ctrl, e.currentTarget.dataset.m);
			});
			$dp.on("click", ".aura-cal [data-act]", (e) => {
				e.preventDefault();
				e.stopPropagation();
				this.act(ctrl, e.currentTarget.dataset);
			});
		}
		this.set_mode(ctrl, aura_theme.store.get("cal_mode", "g"), true);
	},

	set_mode(ctrl, mode, init) {
		const $dp = ctrl.datepicker.$datepicker;
		if (!init) aura_theme.store.set("cal_mode", mode);
		$dp.toggleClass("aura-hijri-on", mode === "h"); // the switch highlight follows this class (CSS)
		$dp.find(".aura-cal-seg button").each((_, b) => b.setAttribute("aria-selected", String(b.dataset.m === mode)));
		$dp.find(".aura-cal").prop("hidden", mode !== "h");
		if (mode === "h") {
			let v = null;
			try {
				v = ctrl.get_value();
			} catch (e) {
				v = null;
			}
			const base = v ? frappe.datetime.str_to_obj(v) : new Date();
			const h = this.to_hijri(isNaN(base.getTime()) ? new Date() : base);
			ctrl._aura_view = { y: h.year, m: h.month, mode: "days" };
			this.draw(ctrl);
		}
	},

	// ---------- the Hijri panel ----------
	draw(ctrl) {
		const view = ctrl._aura_view;
		const $p = ctrl.datepicker.$datepicker.find(".aura-cal");
		const first_dow = frappe.datetime.get_first_day_of_the_week_index ? frappe.datetime.get_first_day_of_the_week_index() : 0;
		let selected = null;
		try {
			const v = ctrl.get_value();
			selected = v ? frappe.datetime.str_to_obj(v) : null;
		} catch (e) {
			selected = null;
		}
		const sel_key = selected && !isNaN(selected.getTime()) ? selected.toDateString() : null;
		const today_key = new Date().toDateString();

		const nav = (title, prev, next) => `<div class="aura-cal-nav">
			<button type="button" data-act="${prev}" aria-label="${__("Previous")}">‹</button>
			<button type="button" class="aura-cal-title" data-act="title">${title}</button>
			<button type="button" data-act="${next}" aria-label="${__("Next")}">›</button></div>`;

		let body;
		if (view.mode === "months") {
			const months = [];
			for (let m = 1; m <= 12; m++) {
				months.push(`<button type="button" class="aura-cal-month ${m === view.m ? "on" : ""}" data-act="month" data-m="${m}">${this.month_name(view.y, m)}</button>`);
			}
			body = `${nav(`${view.y} ${__("AH")}`, "prev-year", "next-year")}<div class="aura-cal-months">${months.join("")}</div>`;
		} else {
			const first = this.to_greg(view.y, view.m, 1);
			const len = this.month_length(view.y, view.m);
			const lead = first ? (first.getDay() - first_dow + 7) % 7 : 0;
			const dows = this.dow_names();
			const head = [0, 1, 2, 3, 4, 5, 6].map((i) => `<span>${dows[(first_dow + i) % 7]}</span>`).join("");
			const cells = [];
			for (let i = 0; i < lead; i++) cells.push("<span></span>");
			for (let d = 1; d <= len; d++) {
				const g = this.to_greg(view.y, view.m, d);
				if (!g) {
					cells.push("<span></span>");
					continue;
				}
				const key = g.toDateString();
				cells.push(`<button type="button" class="aura-cal-day ${key === sel_key ? "sel" : ""} ${key === today_key ? "today" : ""}" data-act="day" data-d="${d}">
					<b>${d}</b><i>${g.getDate()}</i></button>`);
			}
			body = `${nav(`${this.month_name(view.y, view.m)}, ${view.y} ${__("AH")}`, "prev", "next")}
				<div class="aura-cal-dow">${head}</div><div class="aura-cal-days">${cells.join("")}</div>`;
		}
		$p.html(`${body}<button type="button" class="aura-cal-today" data-act="today">${__("Today")}</button>`);
	},

	act(ctrl, data) {
		const v = ctrl._aura_view;
		const a = data.act;
		if (a === "title") v.mode = v.mode === "days" ? "months" : "days";
		else if (a === "prev") {
			v.m -= 1;
			if (v.m < 1) (v.m = 12), (v.y -= 1);
		} else if (a === "next") {
			v.m += 1;
			if (v.m > 12) (v.m = 1), (v.y += 1);
		} else if (a === "prev-year") v.y -= 1;
		else if (a === "next-year") v.y += 1;
		else if (a === "month") {
			v.m = parseInt(data.m, 10);
			v.mode = "days";
		} else if (a === "day") return this.pick(ctrl, this.to_greg(v.y, v.m, parseInt(data.d, 10)));
		else if (a === "today") return this.pick(ctrl, new Date());
		this.draw(ctrl);
	},

	// Select through the normal picker so the field stores the Gregorian date as usual
	pick(ctrl, date) {
		if (!date) return;
		const dp = ctrl.datepicker;
		const cur = dp.selectedDates && dp.selectedDates[0];
		if (!(cur && cur.toDateString() === date.toDateString())) dp.selectDate(date);
		dp.hide();
	},
});

aura_theme.start_hijri = function () {
	const cfg = frappe.boot.aura_theme;
	if (!cfg || !cfg.enable_hijri_dates || aura_theme.safe_mode() || !window.Intl) return;
	try {
		// the calendar must exist in this browser, otherwise leave dates alone
		if (new Intl.DateTimeFormat("en-u-ca-islamic-umalqura").resolvedOptions().calendar !== "islamic-umalqura") return;
	} catch (e) {
		return;
	}
	const proto = frappe.ui.form.ControlDate && frappe.ui.form.ControlDate.prototype;
	if (proto?._aura_hijri || !can_patch(proto, "make_picker", "ControlDate")) return;
	proto._aura_hijri = true;
	const make_picker = proto.make_picker;
	proto.make_picker = function (...a) {
		const r = make_picker.apply(this, a);
		try {
			aura_theme.hijri.attach(this);
		} catch (e) {
			console.warn("[aura_theme] hijri attach skipped", e);
		}
		return r;
	};
};
