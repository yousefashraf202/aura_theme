// A short guided tour of the interface (no dependencies). Opened from the dashboard's
// "Getting started" card. Steps whose target is not on screen are skipped.
frappe.provide("aura_theme");

aura_theme.tour = {
	steps() {
		return [
			[".aura-rail-logo", __("Home"), __("Click the logo any time to come back to your dashboard."), "right"],
			[".aura-rail-list", __("Modules"), __("Pick a module here. This only changes the menu next to it, so you never lose the page you are on."), "right"],
			[".aura-panel", __("Module menu"), __("Every section and page of the module. Click a page to open it. Use the filter box to find one fast."), "right"],
			[".search-bar", __("Search"), __("Find any document, page or report. Press Ctrl+G to jump to search from anywhere."), "bottom"],
			[".aura-appearance-btn", __("Appearance"), __("Choose light or dark mode and your own theme color."), "bottom"],
			[".dropdown-notifications", __("Notifications"), __("Mentions, assignments and approvals show up here."), "bottom"],
			[".aura-quick", __("Quick create"), __("One click to start the documents you create most."), "bottom"],
		]
			.map(([sel, title, text, side]) => ({ el: document.querySelector(sel), title, text, side }))
			.filter((s) => {
				if (!s.el) return false;
				const r = s.el.getBoundingClientRect();
				return r.width > 0 && r.height > 0;
			});
	},

	start() {
		this.stop();
		this.list = this.steps();
		if (!this.list.length) return;
		this.i = 0;
		this.$root = $(`<div class="aura-tour" role="dialog" aria-modal="true" aria-label="${__("Guided tour")}">
			<div class="aura-tour-hole"></div>
			<div class="aura-tour-pop">
				<div class="aura-tour-step"></div>
				<h3 class="aura-tour-title"></h3>
				<p class="aura-tour-text"></p>
				<div class="aura-tour-actions">
					<button type="button" class="btn btn-default btn-xs aura-tour-skip">${__("Skip")}</button>
					<span class="aura-tour-gap"></span>
					<button type="button" class="btn btn-default btn-xs aura-tour-back">${__("Back")}</button>
					<button type="button" class="btn btn-primary btn-xs aura-tour-next"></button>
				</div>
			</div>
		</div>`).appendTo("body");

		this.$root.on("click", ".aura-tour-next", () => (this.i + 1 >= this.list.length ? this.stop() : this.go(this.i + 1)));
		this.$root.on("click", ".aura-tour-back", () => this.go(this.i - 1));
		this.$root.on("click", ".aura-tour-skip", () => this.stop());
		this._key = (e) => {
			if (e.key === "Escape") this.stop();
			if (e.key === "ArrowRight") this.$root.find(".aura-tour-next").trigger("click");
			if (e.key === "ArrowLeft" && this.i > 0) this.go(this.i - 1);
		};
		this._resize = () => this.go(this.i);
		document.addEventListener("keydown", this._key);
		window.addEventListener("resize", this._resize);
		this.go(0);
	},

	go(i) {
		const s = this.list[i];
		if (!s || !this.$root) return;
		this.i = i;
		const fixed = !!s.el.closest(".aura-shell, .navbar");
		if (!fixed) s.el.scrollIntoView({ block: "center" });
		const r = s.el.getBoundingClientRect();
		const pad = 6;
		this.$root.find(".aura-tour-hole").css({
			top: r.top - pad, left: r.left - pad, width: r.width + pad * 2, height: r.height + pad * 2,
		});
		this.$root.find(".aura-tour-step").text(__("Step {0} of {1}", [i + 1, this.list.length]));
		this.$root.find(".aura-tour-title").text(s.title);
		this.$root.find(".aura-tour-text").text(s.text);
		this.$root.find(".aura-tour-back").prop("hidden", i === 0);
		this.$root.find(".aura-tour-next").text(i + 1 >= this.list.length ? __("Done") : __("Next"));

		const $pop = this.$root.find(".aura-tour-pop");
		const w = $pop.outerWidth();
		const h = $pop.outerHeight();
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		let top;
		let left;
		if (s.side === "right" && r.right + w + 24 < vw) {
			left = r.right + pad + 12;
			top = r.top;
		} else {
			left = r.left;
			top = r.bottom + pad + 12;
		}
		left = Math.max(12, Math.min(left, vw - w - 12));
		top = Math.max(12, Math.min(top, vh - h - 12));
		$pop.css({ top, left });
	},

	stop() {
		if (this.$root) this.$root.remove();
		this.$root = null;
		if (this._key) document.removeEventListener("keydown", this._key);
		if (this._resize) window.removeEventListener("resize", this._resize);
	},
};
