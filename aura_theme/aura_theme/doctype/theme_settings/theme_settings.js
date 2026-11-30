// Copyright (c) 2026, Gridify Systems and contributors
// For license information, please see license.txt

const esc = (s) => frappe.utils.escape_html(s == null ? "" : String(s));

function colors_of(frm) {
	const presets = (frappe.boot.aura_theme && frappe.boot.aura_theme.presets) || [];
	if (frm.doc.color_preset === "Custom" && /^#[0-9a-f]{3,6}$/i.test(frm.doc.custom_primary || "")) {
		return [frm.doc.custom_primary, /^#[0-9a-f]{3,6}$/i.test(frm.doc.custom_primary_end || "") ? frm.doc.custom_primary_end : frm.doc.custom_primary];
	}
	const p = presets.find((x) => x.name === frm.doc.color_preset) || presets[0];
	return p ? [p.start, p.end] : ["#0388F7", "#009EFF"];
}

function paint_preview(frm) {
	const f = frm.fields_dict.preview_html;
	if (!f) return;
	const [a, b] = colors_of(frm);
	const font = { Cairo: "Cairo", Tajawal: "Tajawal", "Readex Pro": "'Readex Pro'", Inter: "Inter", "System Default": "system-ui" }[frm.doc.font_family] || "Inter";
	const logo = frm.doc.logo ? `<img src="${esc(frm.doc.logo)}" style="max-width:26px;max-height:26px;object-fit:contain">` : "";
	f.$wrapper.html(`<div style="font-family:${font},sans-serif;border:1px solid var(--border-color);border-radius:14px;overflow:hidden;max-width:520px">
		<div style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:linear-gradient(135deg,${a},${b});color:#fff">
			<span style="width:34px;height:34px;border-radius:10px;background:#fff;display:grid;place-items:center">${logo}</span>
			<b>${esc(__("Preview"))}</b>
		</div>
		<div style="padding:14px;display:grid;gap:12px">
			<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
				<span style="padding:7px 16px;border-radius:10px;background:linear-gradient(135deg,${a},${b});color:#fff;font-weight:600">${esc(__("Save"))}</span>
				<span style="padding:6px 14px;border-radius:10px;border:1.5px solid ${a};color:${a};font-weight:600">${esc(__("Cancel"))}</span>
				<span style="padding:4px 12px;border-radius:99px;background:${a}22;color:${a};font-weight:600;font-size:12px">${esc(__("Open"))}</span>
				<a style="color:${a};font-weight:600">${esc(__("Link"))}</a>
			</div>
			<div style="display:flex;gap:8px">
				<div style="flex:1;padding:10px 12px;border-radius:12px;border:1px solid var(--border-color)"><div style="color:var(--text-muted);font-size:12px">${esc(__("Sales"))}</div><div style="font-size:20px;font-weight:700">128</div><div style="height:5px;border-radius:9px;margin-top:6px;background:linear-gradient(90deg,${a},${b});width:70%"></div></div>
				<div style="flex:1;padding:10px 12px;border-radius:12px;border:1px solid var(--border-color)"><div style="color:var(--text-muted);font-size:12px">${esc(__("Purchases"))}</div><div style="font-size:20px;font-weight:700">64</div><div style="height:5px;border-radius:9px;margin-top:6px;background:linear-gradient(90deg,${a},${b});width:45%"></div></div>
			</div>
		</div></div>`);
}

frappe.ui.form.on("Theme Settings", {
	refresh(frm) {
		paint_preview(frm);
		frm.add_custom_button(__("Translation Coverage"), () => {
			frappe.xcall("aura_theme.i18n.coverage", { lang: "ar" }).then((rows) => {
				const body = rows.map((r) => `<tr><td>${esc(__(r.kind))}</td><td class="text-right">${r.total}</td><td class="text-right">${r.done}</td><td class="text-right">${r.missing ? `<b style="color:var(--red-500)">${r.missing}</b>` : "0"}</td></tr>`).join("");
				frappe.msgprint({
					title: __("Arabic Translation Coverage"),
					message: `<table class="table table-sm"><thead><tr><th></th><th class="text-right">${__("Total names")}</th><th class="text-right">${__("Translated")}</th><th class="text-right">${__("Missing")}</th></tr></thead><tbody>${body}</tbody></table>`,
				});
			});
		}, __("Translations"));
		frm.add_custom_button(__("Download Missing Translations (CSV)"), () => {
			window.open(`/api/method/aura_theme.i18n.download_missing?lang=ar`);
		}, __("Translations"));
	},
	color_preset: paint_preview,
	custom_primary: paint_preview,
	custom_primary_end: paint_preview,
	font_family: paint_preview,
	logo: paint_preview,
	after_save() {
		frappe.msgprint({
			title: __("Theme saved"),
			message: __("Reload the page to apply the new look."),
			indicator: "green",
			primary_action: { label: __("Reload"), action: () => window.location.reload() },
		});
	},
});
