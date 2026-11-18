"""Palette engine for Aura Theme.

Single source of truth for the preset colours and for deriving every shade the
theme needs from a start/end colour pair. All contrast maths follows WCAG 2.1
so white-on-primary surfaces (buttons, active menu items) always reach 4.5:1.
"""

import colorsys
import re

HEX_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")

DEFAULT_PRESET = "Gridify Blue"

# label -> (start, end)
PRESETS = {
	"Gridify Blue": ("#0388F7", "#009EFF"),
	"Indigo Blue": ("#4F46E5", "#2563EB"),
	"Violet Purple": ("#7C3AED", "#8B5CF6"),
	"Ocean Teal": ("#0D9488", "#06B6D4"),
	"Emerald Green": ("#059669", "#10B981"),
	"Sunset Orange": ("#EA580C", "#F97316"),
	"Rose Red": ("#E11D48", "#F43F5E"),
	"Sapphire Blue": ("#1D4ED8", "#3B82F6"),
	"Fuchsia Pink": ("#C026D3", "#D946EF"),
	"Amber Gold": ("#D97706", "#F59E0B"),
	"Slate Charcoal": ("#334155", "#475569"),
	"Crimson": ("#DC2626", "#EF4444"),
	"Sky Cyan": ("#0284C7", "#0EA5E9"),
}

FONTS = {
	"Inter": '"Inter", "Cairo", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
	"Cairo": '"Cairo", "Inter", -apple-system, "Segoe UI", Tahoma, sans-serif',
	"Tajawal": '"Tajawal", "Inter", -apple-system, "Segoe UI", Tahoma, sans-serif',
	"Readex Pro": '"Readex Pro", "Inter", -apple-system, "Segoe UI", Tahoma, sans-serif',
	"System Default": '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Tahoma, sans-serif',
}

LIGHT_BG = "#ffffff"
DARK_BG = "#171717"  # Frappe dark page background


def normalize_hex(value: str) -> str:
	value = (value or "").strip()
	if not HEX_RE.match(value):
		raise ValueError(f"Invalid hex colour: {value!r}")
	if len(value) == 4:
		value = "#" + "".join(c * 2 for c in value[1:])
	return value.lower()


def _rgb(hex_: str):
	h = normalize_hex(hex_)[1:]
	return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def _to_hex(rgb) -> str:
	return "#{:02x}{:02x}{:02x}".format(*[max(0, min(255, round(c))) for c in rgb])


def luminance(hex_: str) -> float:
	def chan(c):
		c /= 255
		return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

	r, g, b = (chan(c) for c in _rgb(hex_))
	return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
	la, lb = luminance(a), luminance(b)
	hi, lo = max(la, lb), min(la, lb)
	return (hi + 0.05) / (lo + 0.05)


def _shift_lightness(hex_: str, delta: float) -> str:
	r, g, b = (c / 255 for c in _rgb(hex_))
	h, l, s = colorsys.rgb_to_hls(r, g, b)
	l = max(0.0, min(1.0, l + delta))
	return _to_hex(tuple(c * 255 for c in colorsys.hls_to_rgb(h, l, s)))


def ensure_contrast(hex_: str, against: str, minimum: float = 4.5) -> str:
	"""Darken (on light bg) or lighten (on dark bg) until `minimum` contrast is met."""
	step = -0.02 if luminance(against) > 0.5 else 0.02
	color = normalize_hex(hex_)
	for _ in range(60):
		if contrast(color, against) >= minimum:
			return color
		color = _shift_lightness(color, step)
	return color


def _rgba(hex_: str, alpha: float) -> str:
	r, g, b = _rgb(hex_)
	return f"rgba({r}, {g}, {b}, {alpha})"


def build_palette(start: str, end: str) -> dict:
	"""Derive light/dark variable maps from a start/end colour pair."""
	start, end = normalize_hex(start), normalize_hex(end)
	strong = ensure_contrast(start, LIGHT_BG)  # white text on this passes AA
	text_dark = ensure_contrast(start, DARK_BG)  # brand text on dark surfaces
	common = {
		"--aura-primary": start,
		"--aura-primary-end": end,
		"--aura-gradient": f"linear-gradient(135deg, {strong}, {ensure_contrast(end, LIGHT_BG, 3.0)})",
	}
	light = {
		"--aura-strong": strong,
		"--aura-hover": _shift_lightness(strong, -0.06),
		"--aura-text": strong,
		"--aura-soft": _rgba(start, 0.10),
		"--aura-soft-strong": _rgba(start, 0.18),
		"--aura-ring": _rgba(start, 0.28),
		"--aura-on-primary": "#ffffff",
	}
	dark = {
		"--aura-strong": strong,
		"--aura-hover": _shift_lightness(strong, 0.06),
		"--aura-text": text_dark,
		"--aura-soft": _rgba(start, 0.16),
		"--aura-soft-strong": _rgba(start, 0.26),
		"--aura-ring": _rgba(start, 0.40),
		"--aura-on-primary": "#ffffff",
	}
	return {"common": common, "light": light, "dark": dark}


def _block(selector: str, variables: dict) -> str:
	body = "".join(f"{k}:{v};" for k, v in variables.items())
	return f"{selector}{{{body}}}"


def build_css(start: str, end: str, font_family: str = "Inter") -> str:
	"""CSS that defines only --aura-* variables; the bundle maps them to Frappe tokens."""
	palette = build_palette(start, end)
	common = dict(palette["common"])
	common["--aura-font"] = FONTS.get(font_family, FONTS["Inter"])
	return "".join(
		[
			_block("html", common),
			_block('html[data-theme="light"]', palette["light"]),
			_block('html[data-theme="dark"]', palette["dark"]),
		]
	)
