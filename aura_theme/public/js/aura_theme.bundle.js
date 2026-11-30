// Aura Theme - desk bootstrap. Styling lives in SCSS; JS only builds the shell and menus.
import "./aura_theme/theme";
import "./aura_theme/store";
import "./aura_theme/charts";
import "./aura_theme/dashboard";
import "./aura_theme/tour";
import "./aura_theme/screens";
import "./aura_theme/hijri";
import "./aura_theme/reminders";
import "./aura_theme/navbar";
import "./aura_theme/shell";
import "./aura_theme/theme_menu";

// "startup" fires once boot data is loaded and the desk container exists.
$(document).on("startup", () => {
	aura_theme.watch_logout();
	aura_theme.start_charts();
	aura_theme.start_shell();
	aura_theme.start_theme_menu();
	aura_theme.start_screens();
	aura_theme.start_hijri();
	aura_theme.start_navbar();
	aura_theme.sync_logo();
});
