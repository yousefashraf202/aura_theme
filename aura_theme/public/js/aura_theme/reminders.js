// Reminders in the navbar, on top of Frappe's own Reminder doctype.
//  - alarm button with a live countdown to the next reminder and a count badge
//  - dropdown list (with delete) and a "New Reminder" dialog with quick time chips
//  - when a reminder falls due: an in-app alert plus a browser notification, after asking
//    the user's permission once. Frappe's scheduler additionally adds it to the bell.
import { esc } from "./utils";
frappe.provide("aura_theme");

const ALARM = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="7"/><path d="M12 9.5V13l2.4 1.6"/><path d="M4.5 4.5 2.5 6.5M19.5 4.5l2 2"/></svg>';

aura_theme.reminders = {
	list: [],
	fired: new Set(),

	tz() {
		const t = frappe.boot.time_zone || {};
		return { system: t.system || "UTC", user: t.user || t.system || "UTC" };
	},

	moment_of(r) {
		return moment.tz(r.remind_at, this.tz().system);
	},

	left(r) {
		return Math.round(this.moment_of(r).diff(moment()) / 1000);
	},

	fmt(sec) {
		sec = Math.max(0, sec);
		const h = Math.floor(sec / 3600);
		const m = Math.floor((sec % 3600) / 60);
		const s = sec % 60;
		const pad = (n) => String(n).padStart(2, "0");
		if (h >= 24) return __("{0}d {1}h", [Math.floor(h / 24), h % 24]);
		if (h >= 1) return __("{0}h {1}m", [h, pad(m)]);
		return `${pad(m)}:${pad(s)}`;
	},

	when(r) {
		const m = this.moment_of(r).tz(this.tz().user);
		return frappe.datetime.str_to_user(m.format("YYYY-MM-DD HH:mm:ss"));
	},

	// ---------- data ----------
	async load() {
		try {
			const rows = await frappe.xcall("frappe.client.get_list", {
				doctype: "Reminder",
				filters: { user: frappe.session.user },
				fields: ["name", "description", "remind_at", "notified"],
				order_by: "remind_at asc",
				limit_page_length: 50,
			});
			// upcoming ones, plus anything that fell due in the last minute (so it can still alert)
			this.list = rows.filter((r) => this.left(r) > -60);
		} catch (e) {
			this.list = [];
		}
		this.paint();
	},

	async create(description, remind_at) {
		await frappe.xcall("frappe.automation.doctype.reminder.reminder.create_new_reminder", { remind_at, description });
		await this.load();
	},

	// Removes the row at once; a second click while the delete is in flight is ignored, and
	// a failure only brings the row back (no error dialog for a reminder that is already gone).
	async remove(name) {
		this.deleting = this.deleting || new Set();
		if (this.deleting.has(name)) return;
		this.deleting.add(name);
		const before = this.list;
		this.list = this.list.filter((r) => r.name !== name);
		this.paint();
		try {
			await new Promise((resolve, reject) =>
				frappe.call({
					method: "frappe.client.delete",
					args: { doctype: "Reminder", name },
					silent: true,
					callback: (r) => (r && r.exc ? reject(r.exc) : resolve()),
					error: reject,
				})
			);
		} catch (e) {
			/* gone already, or deleted by the server in the meantime: the reload below shows the truth */
			if (before.length === this.list.length) this.list = before;
		} finally {
			this.deleting.delete(name);
		}
		await this.load();
	},

	// ---------- browser notifications ----------
	notify_supported: () => "Notification" in window,

	async ask_permission() {
		if (!this.notify_supported()) return "unsupported";
		if (Notification.permission !== "default") return Notification.permission;
		try {
			return await Notification.requestPermission();
		} catch (e) {
			return "default";
		}
	},

	fire(r) {
		if (this.fired.has(r.name)) return;
		this.fired.add(r.name);
		// every open tab gets here; one of them claims the alert, and a visible tab goes first
		const go = () => this.claim(r).then((mine) => mine && this.alert(r));
		if (document.hidden) setTimeout(go, 1500);
		else go();
	},

	// resolves to true in exactly one tab per reminder
	claim(r) {
		const prefix = "aura:rem-fired:";
		const key = `${prefix}${r.name}:${frappe.session.user}`;
		const take = () => {
			try {
				if (localStorage.getItem(key)) return false;
				const old = [];
				for (let i = 0; i < localStorage.length; i++) {
					const k = localStorage.key(i);
					if (k.startsWith(prefix) && Date.now() - localStorage.getItem(k) > 24 * 3600 * 1000) old.push(k);
				}
				old.forEach((k) => localStorage.removeItem(k));
				localStorage.setItem(key, Date.now());
			} catch (e) {
				/* storage blocked: better to alert twice than not at all */
			}
			return true;
		};
		// Web Locks (https and localhost) makes check-and-set safe across tabs
		if (!navigator.locks) return Promise.resolve(take());
		return navigator.locks.request(key, take).catch(take);
	},

	alert(r) {
		frappe.show_alert({ message: `<b>${__("Reminder")}</b><br>${esc(r.description)}`, indicator: "blue" }, 15);
		if (this.notify_supported() && Notification.permission === "granted") {
			try {
				new Notification(__("Reminder"), { body: r.description, icon: (frappe.boot.aura_theme || {}).logo });
			} catch (e) {
				/* some browsers only allow notifications from a service worker */
			}
		}
	},

	// ---------- button + menu ----------
	mount() {
		const $nav = $(".navbar .navbar-nav:last");
		if (!$nav.length || $nav.find(".aura-rem").length) return;
		this.$li = $(`<li class="nav-item dropdown aura-rem">
			<button type="button" class="btn-reset nav-link aura-rem-btn" data-toggle="dropdown" aria-haspopup="true" aria-label="${__("Reminders")}" title="${__("Reminders")}">
				${ALARM}<span class="aura-rem-time" hidden></span><span class="aura-rem-badge" hidden></span>
			</button>
			<div class="dropdown-menu dropdown-menu-right aura-rem-menu" role="menu"></div>
		</li>`).prependTo($nav);

		// handlers live on the menu itself: the menu stops clicks from bubbling so the
		// dropdown stays open while you interact inside it
		this.$menu = this.$li.find(".aura-rem-menu");
		this.$menu.on("click", (e) => e.stopPropagation());
		this.$menu.on("click", ".aura-rem-new", (e) => {
			e.preventDefault();
			this.$li.removeClass("show").find(".aura-rem-menu").removeClass("show");
			this.$li.find(".aura-rem-btn").attr("aria-expanded", "false");
			this.dialog();
		});
		this.$menu.on("click", ".aura-rem-del", (e) => this.remove(e.currentTarget.dataset.name));
		this.$menu.on("click", ".aura-rem-perm button", async () => {
			await this.ask_permission();
			this.paint();
		});

		this.load();
		setInterval(() => this.tick(), 1000);
		setInterval(() => this.load(), 5 * 60 * 1000);
	},

	tick() {
		if (!this.$li) return;
		let changed = false;
		this.list.forEach((r) => {
			if (this.left(r) <= 0 && !this.fired.has(r.name)) {
				this.fire(r);
				changed = true;
			}
		});
		if (changed) setTimeout(() => this.load(), 61000); // drop it from the list a minute later
		this.paint_counts();
	},

	upcoming() {
		return this.list.filter((r) => this.left(r) > 0);
	},

	paint_counts() {
		const up = this.upcoming();
		const $t = this.$li.find(".aura-rem-time");
		const $b = this.$li.find(".aura-rem-badge");
		this.$li.find(".aura-rem-btn").toggleClass("has-next", up.length > 0);
		if (up.length) {
			$t.text(this.fmt(this.left(up[0]))).prop("hidden", false);
			$b.text(up.length).prop("hidden", false);
		} else {
			$t.prop("hidden", true);
			$b.prop("hidden", true);
		}
		// live countdowns inside an open menu
		this.$li.find(".aura-rem-left").each((_, el) => {
			const r = this.list.find((x) => x.name === el.dataset.name);
			if (r) el.textContent = this.fmt(this.left(r));
		});
	},

	paint() {
		if (!this.$li) return;
		const up = this.upcoming();
		const perm = this.notify_supported() ? Notification.permission : "unsupported";
		const banner =
			perm === "default"
				? `<div class="aura-rem-perm"><span>${__("Get a desktop notification when a reminder is due.")}</span><button type="button" class="btn btn-xs btn-primary-light">${__("Allow")}</button></div>`
				: perm === "denied"
				? `<div class="aura-rem-perm denied"><span>${__("Browser notifications are blocked. Allow them in your browser's site settings.")}</span></div>`
				: "";
		const rows = up
			.map((r) => `<div class="aura-rem-row">
				<div class="aura-rem-main"><b>${esc(r.description)}</b><small>${esc(this.when(r))}</small></div>
				<span class="aura-rem-left" data-name="${esc(r.name)}">${this.fmt(this.left(r))}</span>
				<button type="button" class="aura-rem-del" data-name="${esc(r.name)}" aria-label="${__("Delete")}">${frappe.utils.icon("es-line-close", "sm")}</button>
			</div>`)
			.join("");
		this.$li.find(".aura-rem-menu").html(`
			<div class="aura-rem-head"><span class="aura-rem-title">${ALARM}${__("Reminders")}</span>
				<button type="button" class="btn btn-primary btn-xs aura-rem-new">+ ${__("New")}</button></div>
			${banner}
			${rows ? `<div class="aura-rem-list">${rows}</div>` : `<div class="aura-rem-empty">${ALARM}<p>${__("No reminders yet")}</p>
				<button type="button" class="btn btn-default btn-xs aura-rem-new">+ ${__("Add a reminder")}</button></div>`}
		`);
		this.paint_counts();
	},

	// ---------- dialog ----------
	dialog() {
		const me = this;
		const sys = this.tz().system;
		const at = (add) => moment().tz(sys).add(add.n, add.unit).format(frappe.defaultDatetimeFormat);
		const tomorrow = () => moment().tz(sys).add(1, "day").hour(9).minute(0).second(0).format(frappe.defaultDatetimeFormat);
		const chips = [
			[__("{0} min", [5]), () => at({ n: 5, unit: "minutes" })],
			[__("{0} min", [15]), () => at({ n: 15, unit: "minutes" })],
			[__("{0} min", [30]), () => at({ n: 30, unit: "minutes" })],
			[__("1 hour"), () => at({ n: 1, unit: "hours" })],
			[__("Tomorrow 9:00"), tomorrow],
		];

		const d = new frappe.ui.Dialog({
			title: __("New Reminder"),
			fields: [
				{ fieldname: "description", fieldtype: "Small Text", label: __("Remind me to"), reqd: 1 },
				{ fieldname: "chips", fieldtype: "HTML" },
				{ fieldname: "remind_at", fieldtype: "Datetime", label: __("At"), reqd: 1, default: at({ n: 15, unit: "minutes" }) },
				{ fieldname: "info", fieldtype: "HTML" },
			],
			primary_action_label: __("Save"),
			primary_action: async (v) => {
				await me.ask_permission();
				try {
					await me.create(v.description, v.remind_at);
					d.hide();
					frappe.show_alert({ message: __("Reminder set"), indicator: "green" });
				} catch (e) {
					/* Frappe already shows the error (for example: a time in the past) */
				}
			},
		});

		d.fields_dict.chips.$wrapper.html(
			`<div class="aura-chiprow">${chips.map(([l], i) => `<button type="button" class="aura-qchip" data-i="${i}">${esc(l)}</button>`).join("")}</div>`
		);
		const mark = () => {
			const cur = d.get_value("remind_at");
			d.fields_dict.chips.$wrapper.find(".aura-qchip").each((i, b) => b.classList.toggle("on", chips[i][1]() === cur));
			const m = cur ? moment.tz(cur, sys) : null;
			const sec = m ? Math.round(m.diff(moment()) / 1000) : null;
			d.fields_dict.info.$wrapper.html(`${sec !== null && sec > 0 ? `<span class="aura-rem-pill">${ALARM}${__("in {0}", [me.fmt(sec)])}</span>` : ""}`);
		};
		d.fields_dict.chips.$wrapper.on("click", ".aura-qchip", (e) => {
			d.set_value("remind_at", chips[e.currentTarget.dataset.i][1]());
			setTimeout(mark, 50);
		});
		d.fields_dict.remind_at.df.onchange = mark;
		d.show();
		setTimeout(mark, 100);
		const t = setInterval(() => (d.$wrapper.is(":visible") ? mark() : clearInterval(t)), 1000);
	},
};
