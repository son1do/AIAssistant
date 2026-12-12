import { DASHBOARD_LAYOUT } from "./ui/layout.js";
import { DASHBOARD_SCRIPT_ACTIONS_GUILD } from "./ui/scripts/actionsGuild.js";
import { DASHBOARD_SCRIPT_ACTIONS_OPS } from "./ui/scripts/actionsOps.js";
import { DASHBOARD_SCRIPT_ACTIONS_TOOLS } from "./ui/scripts/actionsTools.js";
import { DASHBOARD_SCRIPT_CORE } from "./ui/scripts/core.js";
import { DASHBOARD_SCRIPT_RENDER_COMMUNITY } from "./ui/scripts/renderCommunity.js";
import { DASHBOARD_SCRIPT_RENDER_GALLERY } from "./ui/scripts/renderGallery.js";
import { DASHBOARD_SCRIPT_RENDER_GAMES_AI } from "./ui/scripts/renderGamesAi.js";
import { DASHBOARD_SCRIPT_RENDER_GUILD_ADMIN } from "./ui/scripts/renderGuildAdmin.js";
import { DASHBOARD_SCRIPT_RENDER_WEB_DJ } from "./ui/scripts/renderWebDj.js";
import { DASHBOARD_SCRIPT_RENDER_MONITORS_TASKS } from "./ui/scripts/renderMonitorsTasks.js";
import { DASHBOARD_SCRIPT_RENDER_OPS_AUDIT } from "./ui/scripts/renderOpsAudit.js";
import { DASHBOARD_SCRIPT_RENDER_OVERVIEW_USAGE } from "./ui/scripts/renderOverviewUsage.js";
import { DASHBOARD_SCRIPT_RENDER_SMART_HOME } from "./ui/scripts/renderSmartHome.js";
import { DASHBOARD_STYLES } from "./ui/styles.js";
import { WEB_DJ_SHARED_CLIENT_SCRIPT } from "./ui/webDjShared.js";

const DASHBOARD_SCRIPT = [
  DASHBOARD_SCRIPT_CORE,
  DASHBOARD_SCRIPT_ACTIONS_OPS,
  DASHBOARD_SCRIPT_ACTIONS_GUILD,
  DASHBOARD_SCRIPT_ACTIONS_TOOLS,
  DASHBOARD_SCRIPT_RENDER_OVERVIEW_USAGE,
  DASHBOARD_SCRIPT_RENDER_COMMUNITY,
  DASHBOARD_SCRIPT_RENDER_GALLERY,
  DASHBOARD_SCRIPT_RENDER_MONITORS_TASKS,
  DASHBOARD_SCRIPT_RENDER_SMART_HOME,
  DASHBOARD_SCRIPT_RENDER_GAMES_AI,
  DASHBOARD_SCRIPT_RENDER_GUILD_ADMIN,
  WEB_DJ_SHARED_CLIENT_SCRIPT,
  DASHBOARD_SCRIPT_RENDER_WEB_DJ,
  DASHBOARD_SCRIPT_RENDER_OPS_AUDIT,
].join("\n");

export const DASHBOARD_HTML = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="#0b1120" />
<meta name="mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-title" content="Bot管理" />
<link rel="manifest" href="/manifest.webmanifest" />
<link rel="icon" type="image/svg+xml" href="/icon.svg?v=2" />
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png?v=2" />
<link rel="apple-touch-icon" href="/icon-192.png?v=2" />
<title>Discord Gemini Bot — 管理ダッシュボード</title>
${DASHBOARD_STYLES}
${DASHBOARD_LAYOUT}
<script>
${DASHBOARD_SCRIPT}
</script>
</body>
</html>`;
