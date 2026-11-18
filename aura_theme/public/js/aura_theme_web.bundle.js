// Website / login: adds the brand panel next to the sign-in forms. Purely additive.
(function () {
	const brand = window.aura_brand || {};
	const t = (s) => (window.__ ? window.__(s) : s);
	const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

	function greeting() {
		const g = brand.greetings || [];
		const h = new Date().getHours();
		return h < 5 ? g[0] : h < 12 ? g[1] : h < 18 ? g[2] : g[3];
	}

	function panel() {
		if (document.body.getAttribute("data-path") !== "login" || document.querySelector(".aura-login-panel")) return;
		const wrap = document.querySelector(".page-content-wrapper");
		if (!wrap) return;
		document.body.classList.add("aura-login");
		// Arabic (and other right-to-left) pages read right to left, card included
		if (/^(ar|fa|he|ur)/.test(brand.lang || "")) wrap.setAttribute("dir", "rtl");
		const list = brand.messages || [];
		const logo = brand.logo ? `<span class="aura-lp-tile"><img src="${esc(brand.logo)}" alt=""></span>` : "";
		const name = brand.name ? `<span class="aura-lp-name">${esc(brand.name)}</span>` : "";
		const date = new Date().toLocaleDateString(brand.lang || undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
		const dd = brand.dash || [];
		const bars = [38, 56, 44, 70, 52, 84, 66].map((h, i) => `<i style="--h:${h}%;--d:${i * 0.08}s"></i>`).join("");
		const dash = dd.length ? `<div class="aura-lp-dash" aria-hidden="true">
			<div class="aura-d-bar"><b></b><b></b><b></b></div>
			<div class="aura-d-kpis">
				<div><span>${esc(dd[0])}</span><i style="--w:78%"></i></div>
				<div><span>${esc(dd[1])}</span><i style="--w:54%"></i></div>
				<div><span>${esc(dd[2])}</span><i style="--w:66%"></i></div>
			</div>
			<div class="aura-d-chart">${bars}<svg viewBox="0 0 100 40" preserveAspectRatio="none"><path d="M0 32 C 14 30 18 20 30 22 S 46 30 56 18 S 78 8 100 6" /></svg></div>
			<small>${esc(dd[3])}</small>
		</div>` : "";
		const el = document.createElement("aside");
		el.className = "aura-login-panel";
		el.innerHTML = `<div class="aura-lp-top">${logo}${name}</div>
			${dash}
			<div class="aura-lp-body">
				<span class="aura-lp-date">${esc(date)}</span>
				<h2>${esc(greeting())}</h2>
				<div class="aura-lp-quotes">${list.map((m, i) => `<p class="${i === 0 ? "on" : ""}">${esc(m)}</p>`).join("")}</div>
				<div class="aura-lp-dots">${list.map((_, i) => `<i class="${i === 0 ? "on" : ""}"></i>`).join("")}</div>
			</div>`;
		wrap.appendChild(el);
		if (brand.title) document.title = brand.title;
		if (brand.title) document.querySelectorAll(".for-login .page-card-head h4").forEach((h) => {
			h.textContent = brand.title;
			if (brand.subtitle) h.insertAdjacentHTML("afterend", `<p class="aura-sub">${esc(brand.subtitle)}</p>`);
		});

		// one quote at a time, starting from a random one so people do not always see the same
		const q = el.querySelectorAll(".aura-lp-quotes p"), d = el.querySelectorAll(".aura-lp-dots i");
		if (q.length < 2) return;
		let i = Math.floor(Math.random() * q.length);
		const show = (n) => { q.forEach((x, k) => x.classList.toggle("on", k === n)); d.forEach((x, k) => x.classList.toggle("on", k === n)); };
		show(i);
		setInterval(() => { i = (i + 1) % q.length; show(i); }, 6000);
		d.forEach((x, k) => x.addEventListener("click", () => { i = k; show(i); }));
	}
	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", panel);
	else panel();
})();
