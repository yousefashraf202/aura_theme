// Guards for frappe-charts redraws. Every chart redraws itself when the window or its box
// changes size, which throws or draws NaN sizes at the wrong moment. Nothing visible changes.
import { can_patch } from "./utils";

frappe.provide("aura_theme");

// frappe-charts keeps one base class for every chart type; it owns the redraw methods
aura_theme.guard_chart = function (chart) {
	let proto = chart && Object.getPrototypeOf(chart);
	while (proto && !Object.prototype.hasOwnProperty.call(proto, "makeChartArea")) proto = Object.getPrototypeOf(proto);
	if (proto?._aura_guard || !can_patch(proto, "draw", "Chart")) return;
	proto._aura_guard = true;
	const draw = proto.draw;
	proto.draw = function (only_resize, ...rest) {
		if (only_resize) {
			// removed or hidden: there is no width to draw into
			if (!this.parent.isConnected || !this.parent.clientWidth) return;
			// for 250ms of every animation the SVG is swapped out of its container, and a redraw
			// would fail in removeChild: wait until it is back
			if (this.svg && this.svg.parentNode !== this.container) {
				clearTimeout(this._aura_redraw);
				this._aura_redraw = setTimeout(() => this.draw(true), 300);
				return;
			}
		}
		return draw.call(this, only_resize, ...rest);
	};
};

// charts that Frappe builds itself (custom workspaces, reports, forms) get the same guard
aura_theme.start_charts = function () {
	if (aura_theme.safe_mode() || !can_patch(frappe.utils, "make_chart", "frappe.utils")) return;
	if (frappe.utils.make_chart._aura) return;
	const make_chart = frappe.utils.make_chart;
	frappe.utils.make_chart = function (...args) {
		const chart = make_chart.apply(this, args);
		aura_theme.guard_chart(chart);
		return chart;
	};
	frappe.utils.make_chart._aura = true;
};
