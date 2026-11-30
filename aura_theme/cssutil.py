"""CSS helpers."""

import re

_UNSAFE_IN_CSS_URL = re.compile(r"""[\x00-\x1f\x7f\\()'"<>]""")


def css_url(url: str) -> str:
	"""Make `url` safe inside url('...') in a <style> element, still pointing at the same file.

	HTML entities are not decoded inside <style>, so HTML escaping would change the file name.
	Percent-encode only what could close the string, the url() or the tag.
	"""
	return _UNSAFE_IN_CSS_URL.sub(lambda m: f"%{ord(m.group()):02X}", url)
