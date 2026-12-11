export const DASHBOARD_STYLES = `<style>
  :root { color-scheme: dark; --bg: #0b0f19; --card: #131926; --card2: #0f1420; --sidebar: #0e1320; --btn-bg: #1b2234; --input-bg: #0d121d; --hover-bg: #1d263b; --border: #253047; --text: #e6edf3; --muted: #8b9bb4; --accent: #60a5fa; --accent2: #a78bfa; --accent-grad: linear-gradient(135deg, #60a5fa 0%, #a78bfa 55%, #f472b6 100%); --ambient-1: rgba(96, 165, 250, .14); --ambient-2: rgba(167, 139, 250, .10); --ok: #34d399; --warn: #fbbf24; --err: #f87171; --log-bg: #080b12; --glass-bg: rgba(19, 25, 38, .82); --shadow-sm: 0 2px 10px rgba(0, 0, 0, .24); --shadow-md: 0 10px 28px rgba(0, 0, 0, .36); }
  html[data-theme="light"] { color-scheme: light; --bg: #f1f5f9; --card: #ffffff; --card2: #f8fafc; --sidebar: #f8fafc; --btn-bg: #ffffff; --input-bg: #ffffff; --hover-bg: #e2e8f0; --border: #cbd5e1; --text: #0f172a; --muted: #64748b; --accent: #2563eb; --accent2: #7c3aed; --accent-grad: linear-gradient(135deg, #2563eb 0%, #7c3aed 55%, #db2777 100%); --ambient-1: rgba(37, 99, 235, .09); --ambient-2: rgba(124, 58, 237, .07); --ok: #059669; --warn: #d97706; --err: #dc2626; --log-bg: #f8fafc; --glass-bg: rgba(255, 255, 255, .86); --shadow-sm: 0 2px 8px rgba(15, 23, 42, .06); --shadow-md: 0 10px 26px rgba(15, 23, 42, .11); }
  html[data-accent="emerald"] { --accent: #34d399; --accent2: #06b6d4; --accent-grad: linear-gradient(135deg, #10b981 0%, #06b6d4 100%); --ambient-1: rgba(16, 185, 129, .14); --ambient-2: rgba(6, 182, 212, .10); }
  html[data-theme="light"][data-accent="emerald"] { --accent: #059669; --accent2: #0891b2; --accent-grad: linear-gradient(135deg, #059669 0%, #0891b2 100%); --ambient-1: rgba(5, 150, 105, .09); --ambient-2: rgba(8, 145, 178, .07); }
  html[data-accent="sunset"] { --accent: #fb923c; --accent2: #f472b6; --accent-grad: linear-gradient(135deg, #f97316 0%, #ec4899 100%); --ambient-1: rgba(249, 115, 22, .14); --ambient-2: rgba(236, 72, 153, .10); }
  html[data-theme="light"][data-accent="sunset"] { --accent: #ea580c; --accent2: #db2777; --accent-grad: linear-gradient(135deg, #ea580c 0%, #db2777 100%); --ambient-1: rgba(234, 88, 12, .09); --ambient-2: rgba(219, 39, 119, .07); }
  html[data-accent="mono"] { --accent: #cbd5e1; --accent2: #94a3b8; --accent-grad: linear-gradient(135deg, #94a3b8 0%, #e2e8f0 100%); --ambient-1: rgba(148, 163, 184, .11); --ambient-2: rgba(100, 116, 139, .08); }
  html[data-theme="light"][data-accent="mono"] { --accent: #334155; --accent2: #64748b; --accent-grad: linear-gradient(135deg, #1e293b 0%, #64748b 100%); --ambient-1: rgba(51, 65, 85, .07); --ambient-2: rgba(100, 116, 139, .05); }
  * { box-sizing: border-box; scrollbar-width: thin; scrollbar-color: var(--border) transparent; }
  *::-webkit-scrollbar { width: 8px; height: 8px; }
  *::-webkit-scrollbar-track { background: transparent; }
  *::-webkit-scrollbar-thumb { background: var(--border); border-radius: 999px; border: 2px solid transparent; background-clip: content-box; }
  *::-webkit-scrollbar-thumb:hover { background: var(--muted); border: 2px solid transparent; background-clip: content-box; }
  html { scrollbar-gutter: stable; }
  body { margin: 0; font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif; background: var(--bg); background-image: radial-gradient(ellipse 75% 48% at 18% -8%, var(--ambient-1), transparent 68%), radial-gradient(ellipse 65% 42% at 88% 4%, var(--ambient-2), transparent 65%), radial-gradient(ellipse 60% 38% at 50% 108%, var(--ambient-1), transparent 70%); background-attachment: fixed; color: var(--text); -webkit-font-smoothing: antialiased; transition: background-color .2s ease, color .2s ease; }
  header { position: sticky; top: 0; z-index: 20; padding: 10px 20px; border-bottom: 1px solid var(--border); background: var(--glass-bg); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); box-shadow: var(--shadow-sm); }
  header::before { content: ""; position: absolute; top: 0; left: 0; right: 0; height: 2px; background: var(--accent-grad); }
  .hdr-top { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
  .hdr-brand { display: flex; align-items: center; gap: 8px; min-width: 0; flex-shrink: 0; }
  .hdr-logo { border-radius: 6px; flex-shrink: 0; }
  header h1 { margin: 0; font-size: 1.02rem; font-weight: 700; letter-spacing: -0.01em; }
  .hdr-title-mobile { display: none; font-size: 0.96rem; font-weight: 700; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hdr-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .hdr-guild-select { max-width: 210px; }
  .hdr-billing-btn { white-space: nowrap; min-width: 158px; text-align: center; }
  .hdr-theme-btn { white-space: nowrap; min-width: 96px; text-align: center; }
  .drawer-close-btn { display: none; width: auto !important; padding: 4px 9px !important; font-size: 0.88rem; border: 1px solid var(--border) !important; background: var(--card2) !important; color: var(--muted) !important; }
  .layout { display: flex; min-height: calc(100vh - 53px); }
  nav.sidebar { width: 248px; flex-shrink: 0; display: flex; flex-direction: column; gap: 3px; padding: 14px 10px; border-right: 1px solid var(--border); background: var(--sidebar); }
  .nav-group { font-size: 0.7rem; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; padding: 12px 12px 4px; }
  .nav-group:first-child { padding-top: 2px; }
  nav.sidebar button { position: relative; width: 100%; text-align: left; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 8px 12px; border: 1px solid transparent; background: transparent; color: var(--text); border-radius: 9px; font-size: 0.85rem; transition: background .15s ease, border-color .15s ease, transform .15s ease, color .15s ease; }
  nav.sidebar button:hover { background: var(--hover-bg); transform: translateX(2px); }
  nav.sidebar button.active { background: linear-gradient(90deg, rgba(96, 165, 250, .18), rgba(167, 139, 250, .08)); color: var(--accent); border-color: rgba(96, 165, 250, .35); font-weight: 600; box-shadow: inset 0 1px 0 rgba(255, 255, 255, .06); }
  nav.sidebar button.active::before { content: ""; position: absolute; left: 0; top: 6px; bottom: 6px; width: 3.5px; border-radius: 0 4px 4px 0; background: var(--accent-grad); }
  .nav-badge { font-size: 0.7rem; padding: 1px 7px; border-radius: 999px; background: var(--hover-bg); color: var(--muted); font-weight: 600; font-variant-numeric: tabular-nums; }
  .nav-badge.alert { background: rgba(248, 113, 113, .2); color: var(--err); box-shadow: 0 0 0 1px rgba(248, 113, 113, .35); }
  button { background: var(--btn-bg); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 6px 12px; cursor: pointer; font-size: 0.84rem; font-weight: 600; transition: border-color .15s ease, background .15s ease, transform .12s ease, box-shadow .15s ease; }
  button:hover { border-color: var(--accent); background: var(--hover-bg); }
  button:active { transform: translateY(1px); }
  button.active { background: linear-gradient(135deg, var(--accent), var(--accent2)); color: #fff; border-color: transparent; font-weight: 600; box-shadow: 0 2px 10px rgba(96, 165, 250, .28); }
  button.danger { border-color: rgba(248, 113, 113, .5); color: var(--err); }
  button.danger:hover { background: rgba(248, 113, 113, .14); border-color: var(--err); }
  main { flex: 1; min-width: 0; padding: 20px 26px; max-width: 1280px; }
  .drawer-btn { display: none; padding: 6px 10px; font-size: 1rem; line-height: 1; }
  .drawer-backdrop { display: none; position: fixed; inset: 0; z-index: 940; background: rgba(0, 0, 0, .55); backdrop-filter: blur(4px); }
  .drawer-backdrop.open { display: block; }
  .pin-editor { position: fixed; inset: 0; z-index: 995; background: rgba(0, 0, 0, .6); backdrop-filter: blur(5px); display: none; align-items: center; justify-content: center; }
  .pin-editor.open { display: flex; }
  .pin-editor-box { width: min(460px, 92vw); max-height: 80vh; overflow-y: auto; background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 18px; box-shadow: var(--shadow-md); }
  .bell-btn { position: relative; display: inline-flex; align-items: center; gap: 5px; }
  .bell-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; font-size: 0.72rem; font-weight: 700; background: var(--err); color: #fff; }
  .bell-badge.warn { background: var(--warn); color: #0b0e14; }
  .bell-badge.zero { display: none; }
  .alert-item { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card2); margin-bottom: 8px; }
  .alert-item.critical { border-left: 4px solid var(--err); }
  .alert-item.warn { border-left: 4px solid var(--warn); }
  .alert-item.info { border-left: 4px solid var(--accent); }
  @media (max-width: 900px) {
    body { background-attachment: scroll; overscroll-behavior-y: contain; -webkit-tap-highlight-color: transparent; }
    header { padding: max(8px, env(safe-area-inset-top, 0px)) 12px 8px; }
    .hdr-top { display: flex; flex-direction: column; align-items: stretch; gap: 7px; }
    .hdr-brand { width: 100%; padding-right: 146px; }
    .hdr-title-pc { display: none; }
    .hdr-title-mobile { display: block; }
    .drawer-btn { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; border-radius: 10px; flex-shrink: 0; }
    .hdr-actions { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; width: 100%; }
    .hdr-guild-select { flex: 1; min-width: 0; max-width: none; height: 36px; font-size: 14px; padding: 4px 8px; border-radius: 10px; }
    .hdr-billing-btn { flex-shrink: 0; min-width: auto; height: 36px; padding: 0 10px; font-size: 0.76rem; white-space: nowrap; border-radius: 10px; }
    .hdr-icon-btn, .hdr-search-btn, .hdr-refresh-btn { position: absolute; top: max(8px, env(safe-area-inset-top, 0px)); width: 34px; height: 34px; min-height: 34px; padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: 10px; font-size: 0.92rem; }
    #alert-bell-btn { right: 122px; }
    #alert-bell-btn .bell-badge { position: absolute; top: -4px; right: -4px; min-width: 16px; height: 16px; font-size: 0.65rem; padding: 0 4px; }
    #cmd-palette-btn { right: 84px; }
    #refresh-btn { right: 46px; }
    #settings-btn { right: 10px; }
    .hdr-btn-lbl, .hdr-live-badge, .hdr-theme-btn, #status-line, .hud-pill { display: none !important; }
    .sidebar-mini-btn { display: none !important; }
    .drawer-close-btn { display: inline-flex !important; align-items: center; justify-content: center; }
    nav.sidebar { position: fixed; top: 0; left: 0; bottom: 0; width: 280px; max-width: 84vw; z-index: 950; transform: translateX(-105%); transition: transform .24s cubic-bezier(.16, 1, .3, 1); overflow-y: auto; box-shadow: 8px 0 32px rgba(0, 0, 0, .5); padding: max(14px, env(safe-area-inset-top, 0px)) 12px calc(18px + env(safe-area-inset-bottom, 0px)); }
    nav.sidebar.drawer-open { transform: translateX(0); }
    nav.sidebar button { padding: 10px 12px; font-size: 0.9rem; border-radius: 10px; }
    main { padding: 12px 12px calc(80px + env(safe-area-inset-bottom, 0px)); }
    .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; margin-bottom: 12px; }
    .grid-2, .mem-rings { grid-template-columns: 1fr; gap: 11px; }
    .card { padding: 13px; border-radius: 14px; margin-bottom: 12px; overflow-x: visible; scroll-margin-top: 108px; }
    .card:hover, .grid > .card:hover { transform: none; }
    .kpi { font-size: 1.22rem; }
    .subtabs { top: 90px; flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: none; padding: 6px 8px; border-radius: 12px; }
    .subtabs::-webkit-scrollbar, .toc-links::-webkit-scrollbar { display: none; }
    .subtab-btn { flex-shrink: 0; white-space: nowrap; padding: 7px 12px; font-size: 0.82rem; border-radius: 999px; }
    .toc-bar { position: static; box-shadow: none; padding: 6px 8px; gap: 6px; border-radius: 10px; }
    .toc-links { flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: none; padding-bottom: 1px; }
    .toc-chip { flex-shrink: 0; padding: 5px 10px; font-size: 0.76rem; }
    .hero-banner { padding: 14px; gap: 12px; border-radius: 14px; }
    .hero-left { min-width: 0; width: 100%; }
    .hero-title { font-size: 1rem; }
    .hero-ring-wrap { width: 100%; justify-content: flex-start; padding: 10px 12px; }
    .health-gauge-card { gap: 12px; }
    .donut-wrap { gap: 12px; }
    .donut-svg { width: 124px; height: 124px; }
    .hbar-row { grid-template-columns: minmax(86px, 120px) 1fr auto; gap: 6px; font-size: 0.76rem; }
    .gh-hm-wrap { padding: 10px; gap: 12px; }
    .gh-hm-grid { overflow-x: auto; max-width: 100%; }
    .cal-grid { gap: 3px; }
    .cal-cell, .cal-empty { min-height: 42px; padding: 3px 4px; }
    .cal-day { font-size: 0.72rem; }
    .cal-meta { font-size: 0.62rem; }
    .pet-roadmap { grid-template-columns: repeat(2, 1fr); }
    .table-toolbar { gap: 6px; }
    .table-toolbar-left { min-width: 100%; }
    .table-filter-input { max-width: none; }
    th, td { padding: 7px 8px; font-size: 0.8rem; }
    .tl-item { flex-direction: column; gap: 4px; padding: 9px 10px; }
    .tl-time { align-self: flex-end; font-size: 0.7rem; }
    button { min-height: 38px; }
    input, select, textarea { font-size: 16px; min-height: 40px; max-width: 100%; }
    .toast-container { left: 12px; right: 12px; bottom: calc(74px + env(safe-area-inset-bottom, 0px)); max-width: none; }
    .pin-editor { align-items: flex-end; }
    .pin-editor-box, .ud-modal { width: 100% !important; max-width: 100%; max-height: 86vh; border-radius: 18px 18px 0 0; border-bottom: none; padding: 16px 16px calc(18px + env(safe-area-inset-bottom, 0px)); animation: sheet-up .22s cubic-bezier(.16, 1, .3, 1); }
    .cp-backdrop { padding-top: max(12px, env(safe-area-inset-top, 0px)); }
    .cp-modal { width: 96vw; border-radius: 14px; }
    .cp-foot span:first-child { display: none; }
    .shortcut-row { flex-wrap: wrap; gap: 8px; }
    .dc-preview { padding: 10px; gap: 9px; }
    .dc-av { width: 32px; height: 32px; font-size: 0.95rem; }
  }
  @keyframes sheet-up { from { opacity: 0; transform: translateY(28px); } to { opacity: 1; transform: translateY(0); } }
  @media (max-width: 420px) {
    .grid { gap: 8px; }
    .card { padding: 11px; }
    .kpi { font-size: 1.12rem; }
    .hdr-billing-btn { padding: 0 8px; font-size: 0.72rem; }
  }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr)); gap: 12px; margin-bottom: 14px; }
  .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr)); gap: 14px; margin-bottom: 14px; }
  .grid > *, .grid-2 > * { min-width: 0; }
  .card { position: relative; min-width: 0; background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 14px; box-shadow: var(--shadow-sm), inset 0 1px 0 rgba(255, 255, 255, .04); transition: border-color .18s ease, box-shadow .18s ease, transform .18s ease; }
  .card code { overflow-wrap: anywhere; max-width: 100%; }
  .card:hover { border-color: rgba(96, 165, 250, .38); box-shadow: var(--shadow-md); }
  .grid > .card { overflow: hidden; margin-bottom: 0; border-top: 3px solid var(--accent); }
  .grid > .card:nth-child(4n+2) { border-top-color: var(--accent2); }
  .grid > .card:nth-child(4n+3) { border-top-color: var(--ok); }
  .grid > .card:nth-child(4n+4) { border-top-color: var(--warn); }
  .grid > .card:hover { transform: translateY(-2px); }
  .card h2, .card h3 { margin: 0 0 11px; font-size: 0.96rem; font-weight: 700; letter-spacing: -0.01em; }
  .kpi { font-size: 1.48rem; font-weight: 800; letter-spacing: -0.025em; font-variant-numeric: tabular-nums; margin-top: 3px; }
  .muted { color: var(--muted); font-size: 0.82rem; }
  .table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; border: 1px solid var(--border); border-radius: 8px; background: var(--card2); }
  .table-wrap.table-tall { max-height: 440px; overflow-y: auto; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.84rem; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; line-height: 1.45; }
  thead th { background: var(--card); color: var(--muted); font-size: 0.78rem; font-weight: 600; white-space: nowrap; border-bottom: 1px solid var(--border); }
  .table-wrap.table-tall thead th { position: sticky; top: 0; z-index: 2; box-shadow: 0 1px 0 var(--border); }
  tbody tr:nth-child(even) { background: rgba(127, 127, 127, .05); }
  tbody tr:hover { background: var(--hover-bg); }
  tbody tr:last-child td { border-bottom: none; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.74rem; font-weight: 600; }
  .badge.ok { background: rgba(63,185,80,.18); color: var(--ok); }
  .badge.warn { background: rgba(210,153,34,.2); color: var(--warn); }
  .badge.open { background: rgba(248,81,73,.18); color: var(--err); }
  .bar-bg { width: 100%; height: 9px; background: rgba(127, 127, 127, .18); border-radius: 999px; overflow: hidden; margin: 6px 0; }
  .bar-fill { height: 100%; background: linear-gradient(90deg, var(--accent), var(--accent2)); border-radius: 999px; transition: width .3s ease; }
  .bar-fill.ok { background: linear-gradient(90deg, #10b981, var(--ok)); }
  .bar-fill.warn { background: linear-gradient(90deg, #f59e0b, var(--warn)); }
  .bar-fill.err { background: linear-gradient(90deg, #ef4444, var(--err)); }
  .split-bar { display: flex; height: 11px; border-radius: 999px; overflow: hidden; background: rgba(127, 127, 127, .18); margin: 6px 0; }
  .split-in { background: var(--accent); }
  .split-out { background: var(--ok); }
  input, select, textarea { background: var(--input-bg); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 6px 9px; font-size: 0.84rem; max-width: 100%; transition: border-color .15s ease, box-shadow .15s ease; }
  input:focus, select:focus, textarea:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px rgba(96, 165, 250, .18); }
  input[type="range"] { padding: 0; border: none; background: transparent; box-shadow: none; min-height: auto; accent-color: var(--accent); cursor: pointer; }
  input[type="range"]:focus { outline: none; box-shadow: none; border-color: transparent; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .pet-card { display: grid; grid-template-columns: 240px 1fr; gap: 14px; background: var(--card2); border: 1px solid var(--border); border-radius: 10px; padding: 12px; margin-bottom: 12px; }
  @media (max-width: 680px) { .pet-card { grid-template-columns: 1fr; } }
  .pet-gif { width: 100%; max-width: 240px; border-radius: 8px; border: 1px solid var(--border); image-rendering: pixelated; background: #0b0e14; }
  .log-box { background: var(--log-bg); border: 1px solid var(--border); border-radius: 8px; padding: 10px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.78rem; max-height: 520px; overflow: auto; white-space: pre-wrap; word-break: break-all; line-height: 1.45; }
  .log-err { color: #ff7b72; }
  .log-warn { color: #e3b341; }
  .mini-bars { display: flex; align-items: flex-end; gap: 4px; height: 108px; padding-top: 8px; }
  .mini-bar-col { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; height: 100%; justify-content: flex-end; }
  .mini-bar { width: 100%; background: var(--accent); border-radius: 3px 3px 0 0; min-height: 3px; flex-shrink: 0; }
  .mini-bar-lbl { font-size: 0.68rem; color: var(--muted); height: 16px; line-height: 16px; white-space: nowrap; flex-shrink: 0; }
  .embed-preview { border-left: 4px solid var(--accent); background: var(--card2); border-radius: 6px; padding: 10px 12px; margin-top: 8px; }
  .embed-preview-title { font-weight: 700; margin-bottom: 4px; }
  .embed-preview-desc { white-space: pre-wrap; font-size: 0.85rem; }
  .embed-preview-footer { margin-top: 6px; font-size: 0.75rem; color: var(--muted); }
  textarea { background: var(--input-bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; font-size: 0.84rem; font-family: inherit; }
  .cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; margin-top: 8px; }
  .cal-head { text-align: center; font-size: 0.74rem; color: var(--muted); font-weight: 600; padding-bottom: 2px; }
  .cal-empty { min-height: 52px; }
  .cal-cell { min-height: 52px; border-radius: 7px; border: 1px solid var(--border); padding: 5px 6px; display: flex; flex-direction: column; justify-content: space-between; font-size: 0.74rem; transition: transform .1s, border-color .1s; }
  .cal-cell:hover { transform: translateY(-1px); border-color: var(--accent); }
  .cal-day { font-weight: 700; font-size: 0.76rem; }
  .cal-meta { font-size: 0.68rem; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cal-lv0 { background: var(--card2); }
  .cal-lv1 { background: rgba(63, 185, 80, .18); }
  .cal-lv2 { background: rgba(63, 185, 80, .36); }
  .cal-lv3 { background: rgba(63, 185, 80, .58); }
  .cal-lv4 { background: rgba(63, 185, 80, .82); color: #0b0e14; }
  .cal-lv4 .cal-meta { color: #0b0e14; }
  .cal-legend { display: inline-flex; align-items: center; gap: 4px; font-size: 0.74rem; color: var(--muted); }
  .cal-swatch { display: inline-block; width: 12px; height: 12px; border-radius: 3px; border: 1px solid var(--border); }
  .pg-output { background: var(--log-bg); border: 1px solid var(--border); border-radius: 8px; padding: 12px; white-space: pre-wrap; word-break: break-word; line-height: 1.55; font-size: 0.88rem; min-height: 80px; }
  .mx-btn { padding: 3px 10px; border-radius: 999px; font-size: 0.78rem; min-width: 72px; font-weight: 600; white-space: nowrap; }
  .mx-on { background: rgba(63, 185, 80, .18); color: var(--ok); border-color: rgba(63, 185, 80, .5); }
  .mx-off { background: var(--card2); color: var(--muted); border-color: var(--border); }
  .cp-backdrop { position: fixed; inset: 0; z-index: 999; background: rgba(0, 0, 0, .58); display: none; align-items: flex-start; justify-content: center; padding-top: 10vh; }
  .cp-backdrop.open { display: flex; }
  .cp-modal { width: min(620px, 92vw); background: var(--card); border: 1px solid var(--border); border-radius: 12px; box-shadow: 0 20px 50px rgba(0, 0, 0, .45); overflow: hidden; }
  .cp-head { padding: 12px 14px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 8px; }
  .cp-input { flex: 1; background: var(--input-bg); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 9px 12px; font-size: 0.95rem; outline: none; }
  .cp-input:focus { border-color: var(--accent); }
  .cp-list { max-height: 55vh; overflow-y: auto; padding: 6px; }
  .cp-item { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 9px 12px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--text); text-align: left; cursor: pointer; font-size: 0.88rem; }
  .cp-item:hover, .cp-item.active { background: var(--hover-bg); border-color: var(--accent); }
  .cp-cat { font-size: 0.74rem; color: var(--muted); white-space: nowrap; }
  .cp-foot { padding: 8px 14px; border-top: 1px solid var(--border); font-size: 0.76rem; color: var(--muted); display: flex; justify-content: space-between; }
  .user-link { background: transparent; border: none; padding: 0; min-height: 0; color: var(--accent); cursor: pointer; font: inherit; font-weight: 600; text-decoration: underline dotted rgba(88, 166, 255, .55); text-underline-offset: 2px; }
  .user-link:hover { color: var(--text); text-decoration: underline solid var(--accent); background: transparent; }
  .ud-modal { width: min(760px, 95vw); max-height: 86vh; overflow-y: auto; background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; box-shadow: 0 20px 50px rgba(0, 0, 0, .5); }
  .ud-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; margin: 10px 0 14px; }
  .ud-kpi { background: var(--card2); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; }
  .ud-kpi-val { font-size: 1.1rem; font-weight: 700; margin-top: 2px; }
  .ud-section { margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--border); }
  .ud-section h3 { margin: 0 0 8px; font-size: 0.92rem; }
  .subtabs { position: sticky; top: 53px; z-index: 6; display: flex; gap: 6px; flex-wrap: wrap; align-items: center; padding: 8px 10px; margin-bottom: 12px; background: var(--card); border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 4px 12px rgba(0, 0, 0, .18); }
  .subtab-btn { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--card2); color: var(--text); font-size: 0.84rem; font-weight: 600; cursor: pointer; }
  .subtab-btn:hover { background: var(--hover-bg); border-color: var(--accent); }
  .subtab-btn.active { background: var(--accent); color: #0b0e14; border-color: var(--accent); }
  .subtab-badge { display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 0.72rem; font-weight: 700; background: rgba(255, 255, 255, .14); color: inherit; }
  .subtab-btn.active .subtab-badge { background: rgba(11, 14, 20, .2); color: #0b0e14; }
  .card { scroll-margin-top: 118px; }
  .card-collapse-btn { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; margin-right: 6px; border-radius: 5px; border: 1px solid var(--border); background: var(--card2); color: var(--muted); font-size: 0.72rem; cursor: pointer; vertical-align: middle; flex-shrink: 0; }
  .card-collapse-btn:hover { color: var(--text); border-color: var(--accent); background: var(--hover-bg); }
  .card.card-collapsed { padding-bottom: 10px; }
  .card.card-collapsed > :not(.card-head-keep) { display: none !important; }
  .card.card-collapsed .card-head-keep { margin-bottom: 0 !important; }
  .toc-bar { position: sticky; top: 53px; z-index: 5; display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 7px 10px; margin-bottom: 12px; background: var(--card); border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 3px 10px rgba(0, 0, 0, .14); }
  .toc-bar.toc-below-subtabs { position: static; box-shadow: none; }
  .toc-links { display: flex; gap: 5px; flex-wrap: wrap; align-items: center; flex: 1; }
  .toc-chip { padding: 3px 9px; border-radius: 999px; border: 1px solid var(--border); background: var(--card2); color: var(--text); font-size: 0.76rem; cursor: pointer; white-space: nowrap; max-width: 210px; overflow: hidden; text-overflow: ellipsis; }
  .toc-chip:hover { border-color: var(--accent); background: var(--hover-bg); }
  .toc-chip.is-collapsed { opacity: .62; border-style: dashed; }
  .toc-actions { display: flex; gap: 4px; flex-shrink: 0; }
  .toc-actions button { padding: 3px 8px; font-size: 0.74rem; }
  .form-drawer { margin-bottom: 10px; }
  .form-drawer-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .form-drawer-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border-radius: 7px; border: 1px dashed var(--accent); background: rgba(88, 166, 255, .08); color: var(--accent); font-size: 0.8rem; font-weight: 600; cursor: pointer; }
  .form-drawer-toggle:hover { background: rgba(88, 166, 255, .16); }
  .form-drawer.open .form-drawer-toggle { border-style: solid; background: var(--hover-bg); color: var(--text); }
  .form-drawer-panel { display: none; margin-top: 8px; padding: 10px 12px; background: var(--card2); border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: 8px; }
  .form-drawer.open .form-drawer-panel { display: block; }
  .form-drawer-panel > .row:last-child { margin-bottom: 0 !important; }
  .empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 20px 14px; text-align: center; color: var(--muted); }
  .empty-state.empty-box { border: 1px dashed var(--border); border-radius: 8px; background: var(--card2); margin: 6px 0; }
  .empty-state-icon { font-size: 1.45rem; line-height: 1; opacity: .82; }
  .empty-state-title { font-size: 0.86rem; font-weight: 600; color: var(--text); opacity: .82; }
  .empty-state-hint { font-size: 0.76rem; color: var(--muted); }
  tbody tr.empty-row, tbody tr.empty-row:nth-child(even), tbody tr.empty-row:hover { background: transparent !important; }
  .chart-tooltip { position: fixed; z-index: 1200; pointer-events: none; opacity: 0; transition: opacity .12s ease; max-width: 280px; padding: 7px 10px; border-radius: 8px; background: var(--glass-bg); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); border: 1px solid var(--accent); color: var(--text); font-size: 0.78rem; line-height: 1.45; box-shadow: var(--shadow-md); white-space: pre-line; font-variant-numeric: tabular-nums; }
  .chart-tooltip.show { opacity: 1; }
  .donut-wrap { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; margin: 6px 0 12px; padding: 8px 4px; }
  .donut-svg { width: 148px; height: 148px; flex-shrink: 0; overflow: visible; }
  .donut-slice { transition: stroke-width .16s ease, opacity .16s ease; cursor: pointer; }
  .donut-slice:hover { stroke-width: 24 !important; opacity: 1; }
  .donut-legend { flex: 1; min-width: 150px; display: flex; flex-direction: column; gap: 5px; }
  .donut-legend-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 3px 6px; border-radius: 6px; font-size: 0.79rem; cursor: default; transition: background .12s; }
  .donut-legend-item:hover { background: var(--hover-bg); }
  .donut-legend-name { display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .donut-dot { width: 9px; height: 9px; border-radius: 999px; flex-shrink: 0; }
  .spark-hit { cursor: pointer; }
  .spark-dot { transition: r .12s ease, opacity .12s ease; pointer-events: none; }
  .spark-pt:hover .spark-dot { r: 4.8; opacity: 1; }
  .mini-bar-col { cursor: pointer; }
  .mini-bar-col:hover .mini-bar { filter: brightness(1.22); }
  .toast-container { position: fixed; right: 18px; bottom: 18px; z-index: 1300; display: flex; flex-direction: column; gap: 8px; max-width: min(380px, calc(100vw - 32px)); pointer-events: none; }
  .toast { pointer-events: auto; display: flex; align-items: flex-start; gap: 9px; padding: 11px 14px; border-radius: 10px; background: var(--glass-bg); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid var(--border); border-left: 4px solid var(--accent); color: var(--text); font-size: 0.84rem; line-height: 1.45; box-shadow: var(--shadow-md); cursor: pointer; white-space: pre-line; animation: toast-in .2s ease forwards; }
  .toast.ok { border-left-color: var(--ok); }
  .toast.warn { border-left-color: var(--warn); }
  .toast.err { border-left-color: var(--err); }
  .toast.leaving { animation: toast-out .18s ease forwards; }
  @keyframes toast-in { from { opacity: 0; transform: translateY(10px) scale(.97); } to { opacity: 1; transform: translateY(0) scale(1); } }
  @keyframes toast-out { from { opacity: 1; transform: translateY(0) scale(1); } to { opacity: 0; transform: translateY(6px) scale(.97); } }
  button.is-loading { position: relative; opacity: .76; pointer-events: none; color: transparent !important; }
  button.is-loading > * { opacity: 0; }
  button.is-loading::after { content: ""; position: absolute; left: 50%; top: 50%; width: 14px; height: 14px; margin: -7px 0 0 -7px; border: 2px solid var(--text); border-right-color: transparent; border-radius: 999px; animation: btn-spin .65s linear infinite; }
  button.active.is-loading::after { border-color: #fff; border-right-color: transparent; }
  button.danger.is-loading::after { border-color: var(--err); border-right-color: transparent; }
  @keyframes btn-spin { to { transform: rotate(360deg); } }
  .skeleton-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 14px; }
  .skeleton-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 14px; }
  .skeleton-line { height: 14px; border-radius: 6px; background: linear-gradient(90deg, var(--card2) 25%, var(--hover-bg) 50%, var(--card2) 75%); background-size: 200% 100%; animation: sk-shimmer 1.3s ease-in-out infinite; margin-bottom: 10px; }
  .skeleton-line.lg { height: 26px; width: 55%; }
  .skeleton-line.sm { height: 11px; width: 38%; }
  .skeleton-line:last-child { margin-bottom: 0; }
  @keyframes sk-shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
  .hero-banner { position: relative; overflow: hidden; display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; padding: 18px 20px; margin-bottom: 14px; border-radius: 14px; border: 1px solid rgba(96, 165, 250, .32); background: linear-gradient(135deg, rgba(96, 165, 250, .14) 0%, rgba(167, 139, 250, .09) 50%, var(--card) 100%); box-shadow: var(--shadow-md); }
  .hero-left { display: flex; flex-direction: column; gap: 6px; min-width: 240px; flex: 1; }
  .hero-title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .hero-title { font-size: 1.12rem; font-weight: 800; letter-spacing: -0.02em; }
  .pulse-dot { position: relative; display: inline-block; width: 10px; height: 10px; border-radius: 999px; background: var(--ok); flex-shrink: 0; }
  .pulse-dot::after { content: ""; position: absolute; inset: -4px; border-radius: 999px; border: 2px solid var(--ok); animation: pulse-ring 2s ease-out infinite; }
  @keyframes pulse-ring { 0% { transform: scale(.7); opacity: .9; } 100% { transform: scale(1.9); opacity: 0; } }
  .hero-meta { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .hero-ring-wrap { display: flex; align-items: center; gap: 12px; padding: 8px 14px; border-radius: 12px; background: var(--card); border: 1px solid var(--border); }
  .hero-ring-svg { width: 64px; height: 64px; flex-shrink: 0; }
  .tab-enter { animation: tab-fade-in .18s ease-out; }
  @keyframes tab-fade-in { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
  .shortcut-list { display: flex; flex-direction: column; gap: 8px; }
  .shortcut-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 10px; border-radius: 8px; background: var(--card2); border: 1px solid var(--border); font-size: 0.84rem; }
  kbd { display: inline-block; padding: 2px 7px; border-radius: 5px; border: 1px solid var(--border); background: var(--card); color: var(--text); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.76rem; font-weight: 700; box-shadow: inset 0 -1px 0 var(--border); }
  .sidebar-top-row { display: flex; align-items: center; justify-content: space-between; padding: 2px 8px 6px; }
  .sidebar-mini-btn { width: auto !important; padding: 2px 8px !important; font-size: 0.8rem; border: 1px solid var(--border) !important; background: var(--card2) !important; color: var(--muted) !important; }
  .sidebar-foot { margin-top: auto; padding-top: 12px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px; }
  .sidebar-foot-row { display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap; }
  .accent-swatch { width: 22px !important; height: 22px !important; min-height: 22px !important; padding: 0 !important; border-radius: 999px !important; border: 2px solid transparent !important; cursor: pointer; transition: transform .15s, box-shadow .15s; }
  .accent-swatch:hover { transform: scale(1.14); }
  .accent-swatch.active { border-color: var(--text) !important; box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--accent); }
  .density-btn { font-size: 0.76rem !important; padding: 5px 8px !important; justify-content: center !important; background: var(--card2) !important; border: 1px solid var(--border) !important; }
  @media (min-width: 901px) {
    html[data-sidebar="mini"] nav.sidebar { width: 66px; padding: 12px 6px; align-items: center; }
    html[data-sidebar="mini"] nav.sidebar .nav-group,
    html[data-sidebar="mini"] nav.sidebar .nav-badge,
    html[data-sidebar="mini"] .sidebar-top-row .nav-group { display: none !important; }
    html[data-sidebar="mini"] nav.sidebar > button { justify-content: center; padding: 8px 4px; width: 48px; }
    html[data-sidebar="mini"] nav.sidebar > button > span:first-child { display: inline-block; width: 22px; overflow: hidden; white-space: nowrap; text-align: center; font-size: 1.05rem; }
    html[data-sidebar="mini"] .density-btn { width: 44px !important; overflow: hidden; white-space: nowrap; }
    html[data-sidebar="mini"] .sidebar-foot-row { gap: 5px; }
    html[data-sidebar="mini"] .accent-swatch { width: 16px !important; height: 16px !important; min-height: 16px !important; }
  }
  html[data-density="compact"] main { padding: 12px 16px; }
  html[data-density="compact"] .card { padding: 11px 12px; margin-bottom: 10px; }
  html[data-density="compact"] .card h2, html[data-density="compact"] .card h3 { margin-bottom: 7px; font-size: 0.9rem; }
  html[data-density="compact"] .kpi { font-size: 1.24rem; }
  html[data-density="compact"] th, html[data-density="compact"] td { padding: 5px 8px; font-size: 0.8rem; }
  html[data-density="compact"] .hero-banner { padding: 12px 14px; }
  .health-gauge-card { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }
  .health-gauge-svg { width: 148px; height: 90px; flex-shrink: 0; }
  .copyable-code { cursor: pointer; position: relative; border-radius: 4px; padding: 1px 4px; transition: background .12s, color .12s; }
  .copyable-code:hover { background: rgba(96, 165, 250, .18); color: var(--accent); }
  .live-pulse-flash { animation: live-flash .75s ease-out; }
  @keyframes live-flash { 0% { box-shadow: 0 0 0 0 rgba(52, 211, 153, .75); } 100% { box-shadow: 0 0 0 12px rgba(52, 211, 153, 0); } }
  .top-progress-bar { position: fixed; top: 0; left: 0; height: 3px; width: 0%; z-index: 1500; background: var(--accent-grad); opacity: 0; pointer-events: none; transition: width .25s ease, opacity .25s ease; box-shadow: 0 0 8px var(--accent); }
  .top-progress-bar.loading { opacity: 1; width: 78%; }
  .top-progress-bar.done { opacity: 0; width: 100%; }
  .kpi-changed { animation: kpi-flash 1.1s ease-out; border-radius: 6px; }
  @keyframes kpi-flash { 0% { color: var(--accent); text-shadow: 0 0 12px rgba(96, 165, 250, .55); } 100% { color: inherit; text-shadow: none; } }
  .mobile-tabbar { display: none; }
  @media (max-width: 900px) {
    .mobile-tabbar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 930; display: grid; grid-template-columns: repeat(5, 1fr); gap: 2px; padding: 6px 6px calc(6px + env(safe-area-inset-bottom, 0px)); background: var(--glass-bg); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); border-top: 1px solid var(--border); box-shadow: 0 -6px 24px rgba(0, 0, 0, .3); }
    .mobile-tabbar button { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 6px 2px; min-height: 48px; border: none; background: transparent; color: var(--muted); font-size: 0.68rem; font-weight: 600; border-radius: 10px; }
    .mobile-tabbar button .mtab-ic { font-size: 1.15rem; line-height: 1; }
    .mobile-tabbar button.active { color: var(--accent); background: rgba(96, 165, 250, .14); box-shadow: none; }
    .mobile-tabbar button.active::before { content: ""; position: absolute; top: 0; left: 26%; right: 26%; height: 2.5px; border-radius: 0 0 4px 4px; background: var(--accent-grad); }
  }
  .cp-backdrop.open .cp-box, .ud-backdrop.open .ud-modal, .pin-editor.open .pin-editor-box { animation: modal-pop .18s cubic-bezier(.16, 1, .3, 1); }
  @keyframes modal-pop { from { opacity: 0; transform: translateY(8px) scale(.97); } to { opacity: 1; transform: translateY(0) scale(1); } }
  .kpi-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .kpi-delta { display: inline-flex; align-items: center; gap: 2px; font-size: 0.7rem; font-weight: 700; padding: 1px 6px; border-radius: 999px; font-variant-numeric: tabular-nums; }
  .kpi-delta.up { background: rgba(52, 211, 153, .16); color: var(--ok); }
  .kpi-delta.down { background: rgba(248, 113, 113, .16); color: var(--err); }
  .kpi-delta.flat { background: var(--hover-bg); color: var(--muted); }
  .kpi-spark { display: block; width: 100%; height: 28px; margin-top: 8px; overflow: visible; }
  .timeline-list { position: relative; display: flex; flex-direction: column; gap: 8px; padding-left: 20px; }
  .timeline-list::before { content: ""; position: absolute; left: 7px; top: 8px; bottom: 8px; width: 2px; background: linear-gradient(180deg, var(--accent), var(--border) 85%, transparent); border-radius: 999px; }
  .tl-item { position: relative; display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 9px 12px; border-radius: 9px; border: 1px solid var(--border); background: var(--card2); transition: border-color .15s ease, transform .15s ease, background .15s ease; }
  .tl-item:hover { border-color: var(--accent); background: var(--hover-bg); transform: translateX(2px); }
  .tl-item.tl-new { animation: tl-slide-in .32s cubic-bezier(.16, 1, .3, 1); }
  @keyframes tl-slide-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: translateY(0); } }
  .tl-dot { position: absolute; left: -18px; top: 14px; width: 10px; height: 10px; border-radius: 999px; background: var(--accent); border: 2px solid var(--card); box-shadow: 0 0 0 2px rgba(96, 165, 250, .28); }
  .tl-dot.ok { background: var(--ok); box-shadow: 0 0 0 2px rgba(52, 211, 153, .28); }
  .tl-dot.warn { background: var(--warn); box-shadow: 0 0 0 2px rgba(251, 191, 36, .28); }
  .tl-dot.err { background: var(--err); box-shadow: 0 0 0 2px rgba(248, 113, 113, .28); }
  .tl-dot.audit { background: var(--accent2); box-shadow: 0 0 0 2px rgba(167, 139, 250, .28); }
  .tl-main { flex: 1; min-width: 0; }
  .tl-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 0.78rem; margin-bottom: 3px; }
  .tl-summary { font-size: 0.84rem; word-break: break-word; }
  .tl-time { font-size: 0.74rem; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .gh-hm-wrap { display: flex; align-items: flex-start; gap: 18px; flex-wrap: wrap; margin-bottom: 12px; padding: 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--card2); }
  .gh-hm-grid { display: grid; grid-template-columns: 18px repeat(6, 18px); grid-auto-rows: 18px; gap: 4px; align-items: center; }
  .gh-hm-daylbl { font-size: 0.66rem; color: var(--muted); text-align: right; padding-right: 3px; }
  .gh-hm-tile { width: 16px; height: 16px; border-radius: 4px; border: 1px solid rgba(127, 127, 127, .18); cursor: pointer; transition: transform .12s ease, border-color .12s ease; }
  .gh-hm-tile:hover { transform: scale(1.22); border-color: var(--accent); z-index: 2; }
  .gh-hm-tile.empty { background: transparent; border-color: transparent; cursor: default; }
  .gh-hm-stats { flex: 1; min-width: 200px; display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
  .gh-hm-stat { padding: 8px 10px; border-radius: 8px; background: var(--card); border: 1px solid var(--border); }
  .gh-hm-stat-val { font-size: 1rem; font-weight: 800; font-variant-numeric: tabular-nums; margin-top: 2px; }
  .table-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 7px; }
  .table-toolbar-left { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 180px; }
  .table-filter-input { max-width: 240px; width: 100%; padding: 5px 9px; font-size: 0.8rem; border-radius: 7px; }
  .table-count { font-size: 0.75rem; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .table-csv-btn { padding: 4px 9px; font-size: 0.76rem; border-radius: 7px; }
  thead th.sortable { cursor: pointer; user-select: none; transition: color .12s ease, background .12s ease; }
  thead th.sortable:hover { color: var(--accent); background: var(--hover-bg); }
  thead th.sortable .sort-ind { display: inline-block; margin-left: 4px; font-size: 0.68rem; opacity: .55; }
  thead th.sortable.sort-asc .sort-ind, thead th.sortable.sort-desc .sort-ind { opacity: 1; color: var(--accent); }
  .cp-group-hdr { font-size: 0.7rem; font-weight: 700; color: var(--muted); padding: 8px 10px 4px; text-transform: uppercase; letter-spacing: 0.06em; }
  .cp-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 14px; border-top: 1px solid var(--border); font-size: 0.74rem; color: var(--muted); background: var(--card2); }
  .cp-mark { background: rgba(96, 165, 250, .28); color: var(--text); border-radius: 3px; padding: 0 2px; }
  .kpi-drill { cursor: pointer; }
  .kpi-drill-hint { font-size: 0.7rem; color: var(--accent); opacity: 0; transform: translateX(-4px); transition: opacity .15s ease, transform .15s ease; font-weight: 600; }
  .kpi-drill:hover .kpi-drill-hint { opacity: 1; transform: translateX(0); }
  .mem-rings { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 12px; }
  .mem-ring-card { display: flex; align-items: center; gap: 14px; padding: 11px 14px; border-radius: 10px; background: var(--card2); border: 1px solid var(--border); }
  .mem-ring-svg { width: 66px; height: 66px; flex-shrink: 0; }
  .pet-roadmap { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-top: 8px; }
  .pet-step { position: relative; padding: 5px 6px; border-radius: 7px; border: 1px solid var(--border); background: var(--card2); text-align: center; font-size: 0.71rem; color: var(--muted); }
  .pet-step.done { border-color: rgba(52, 211, 153, .45); color: var(--ok); background: rgba(52, 211, 153, .08); }
  .pet-step.current { border-color: var(--accent); color: var(--text); background: rgba(96, 165, 250, .14); font-weight: 700; box-shadow: 0 0 0 1px rgba(96, 165, 250, .25); }
  .log-ratio-bar { display: flex; width: 100%; height: 8px; border-radius: 999px; overflow: hidden; background: var(--card2); border: 1px solid var(--border); margin-top: 8px; }
  .log-ratio-err { background: var(--err); transition: width .25s ease; }
  .log-ratio-warn { background: var(--warn); transition: width .25s ease; }
  .log-ratio-info { background: var(--accent); opacity: .65; transition: width .25s ease; }
  .log-line { padding: 2px 6px; border-radius: 4px; line-height: 1.5; word-break: break-word; }
  .log-line:hover { background: rgba(127, 127, 127, .1); }
  .log-ts { color: var(--muted); margin-right: 6px; font-size: 0.76rem; }
  .log-lv { display: inline-block; padding: 0 5px; border-radius: 4px; font-size: 0.7rem; font-weight: 700; margin-right: 6px; }
  .log-lv-err { background: rgba(248, 113, 113, .22); color: var(--err); }
  .log-lv-warn { background: rgba(251, 191, 36, .22); color: var(--warn); }
  .log-lv-info { background: rgba(96, 165, 250, .18); color: var(--accent); }
  .log-tag { color: var(--accent2); font-weight: 600; margin-right: 4px; }
  .log-hl { background: rgba(251, 191, 36, .35); color: var(--text); border-radius: 3px; padding: 0 2px; }
  .hbar-list { display: flex; flex-direction: column; gap: 7px; margin-bottom: 12px; }
  .hbar-row { display: grid; grid-template-columns: minmax(110px, 160px) minmax(48px, 1fr) minmax(56px, auto); align-items: center; gap: 8px; font-size: 0.8rem; }
  .hbar-lbl { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hbar-track { height: 10px; border-radius: 999px; background: rgba(127, 127, 127, .16); overflow: hidden; }
  .hbar-fill { height: 100%; border-radius: 999px; background: var(--accent-grad); transition: width .3s ease; }
  .hbar-val { text-align: right; font-variant-numeric: tabular-nums; font-weight: 700; }
  .dc-preview { display: flex; gap: 12px; align-items: flex-start; padding: 12px 14px; border-radius: 10px; background: #2b2d31; color: #dbdee1; border: 1px solid #3f4147; margin-top: 10px; font-size: 0.86rem; }
  .dc-av { width: 38px; height: 38px; border-radius: 999px; background: var(--accent-grad); display: flex; align-items: center; justify-content: center; font-size: 1.15rem; flex-shrink: 0; }
  .dc-body { flex: 1; min-width: 0; }
  .dc-head { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; flex-wrap: wrap; }
  .dc-name { font-weight: 700; color: #f2f3f5; }
  .dc-bot-tag { font-size: 0.65rem; font-weight: 700; padding: 1px 5px; border-radius: 4px; background: #5865f2; color: #fff; }
  .dc-time { font-size: 0.72rem; color: #949ba4; }
  .dc-msg { margin-bottom: 6px; white-space: pre-wrap; word-break: break-word; line-height: 1.45; }
  .dc-embed { background: #232428; border-left: 4px solid #58a6ff; border-radius: 5px; padding: 10px 12px; max-width: 520px; }
  .dc-embed-title { font-weight: 700; color: #f2f3f5; margin-bottom: 4px; font-size: 0.92rem; }
  .dc-embed-desc { color: #dbdee1; white-space: pre-wrap; word-break: break-word; line-height: 1.48; font-size: 0.84rem; }
  .dc-embed-footer { margin-top: 8px; font-size: 0.74rem; color: #949ba4; }
  .hud-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; font-size: 0.76rem; font-weight: 600; border-radius: 999px; background: var(--card2); border: 1px solid var(--border); color: var(--text); font-variant-numeric: tabular-nums; }
  .hud-pill:hover { border-color: var(--accent); background: var(--hover-bg); }
  @media (max-width: 900px) { .hud-pill { display: none; } }
  .settings-section-title { font-size: 0.78rem; font-weight: 700; color: var(--muted); margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border); }
  .settings-checks { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 6px; padding: 6px 0; }
  .settings-checks label { display: flex; align-items: center; gap: 6px; font-size: 0.8rem; padding: 5px 8px; border-radius: 7px; background: var(--card2); border: 1px solid var(--border); cursor: pointer; }
  .toast-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .toast-undo-btn { padding: 3px 9px; font-size: 0.76rem; font-weight: 700; border-radius: 6px; background: rgba(96, 165, 250, .2); border: 1px solid var(--accent); color: var(--text); white-space: nowrap; flex-shrink: 0; }
  .toast-undo-btn:hover { background: var(--accent); color: #fff; }
  .readonly-badge { display: none; align-items: center; gap: 4px; padding: 3px 9px; font-size: 0.74rem; font-weight: 700; border-radius: 999px; background: rgba(251, 191, 36, .18); border: 1px solid var(--warn); color: var(--warn); }
  body.readonly-mode .readonly-badge { display: inline-flex; }
  body.readonly-mode .ro-disabled, body.readonly-mode button[disabled] { opacity: 0.42 !important; cursor: not-allowed !important; }
  .ro-banner { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 9px 14px; border-radius: 10px; background: rgba(251, 191, 36, .12); border: 1px solid var(--warn); color: var(--text); margin-bottom: 12px; font-size: 0.84rem; }
  .dc-v2-card { background: #232428; border: 1px solid #3f4147; border-left: 4px solid #5865f2; border-radius: 10px; padding: 12px 14px; max-width: 540px; }
  .dc-v2-sep { height: 1px; background: #3f4147; margin: 9px 0; }
  .dc-v2-btns { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .dc-v2-btn { display: inline-flex; align-items: center; gap: 5px; padding: 5px 12px; border-radius: 5px; background: #4e5058; color: #f2f3f5; font-size: 0.78rem; font-weight: 600; text-decoration: none; }
  /* Web DJ プレーヤー：グラスモーフィズム（ガラスデザイン＋ジャケット連動ダイナミックカラー） */
  .dj-glass-player {
    --dj-dyn: #1db954;
    --dj-dyn-rgb: 29, 185, 84;
    position: relative;
    overflow: hidden;
    padding: 14px 16px;
    border-radius: 16px;
    margin-bottom: 12px;
    background: linear-gradient(135deg, rgba(255, 255, 255, .10) 0%, rgba(255, 255, 255, .04) 55%, rgba(var(--dj-dyn-rgb), .12) 100%);
    border: 1px solid rgba(255, 255, 255, .18);
    box-shadow: 0 12px 32px rgba(0, 0, 0, .28), inset 0 1px 0 rgba(255, 255, 255, .24);
    backdrop-filter: blur(18px) saturate(150%);
    -webkit-backdrop-filter: blur(18px) saturate(150%);
    transition: border-color .55s ease, box-shadow .55s ease, background .55s ease;
  }
  .dj-glass-player::before {
    content: "";
    position: absolute;
    inset: 0 0 auto 0;
    height: 1px;
    background: linear-gradient(90deg, transparent, rgba(var(--dj-dyn-rgb), .65), rgba(255, 255, 255, .45), transparent);
    pointer-events: none;
    z-index: 2;
  }
  .dj-glass-player.is-playing {
    border-color: rgba(var(--dj-dyn-rgb), .42);
    box-shadow: 0 14px 36px rgba(0, 0, 0, .32), 0 0 28px rgba(var(--dj-dyn-rgb), .22), inset 0 1px 0 rgba(255, 255, 255, .28);
  }
  .dj-glass-player.is-playing input[type="range"] {
    accent-color: var(--dj-dyn);
  }
  .dj-glass-player.is-playing button.primary {
    background: linear-gradient(135deg, var(--dj-dyn), rgba(var(--dj-dyn-rgb), .78));
    border-color: rgba(var(--dj-dyn-rgb), .75);
    box-shadow: 0 4px 18px rgba(var(--dj-dyn-rgb), .48), inset 0 1px 0 rgba(255, 255, 255, .38);
  }
  .dj-glass-player.is-playing button.active:not(.primary):not(.danger) {
    background: rgba(var(--dj-dyn-rgb), .24);
    border-color: rgba(var(--dj-dyn-rgb), .58);
  }
  .dj-glass-bg {
    position: absolute;
    inset: -24px;
    background-size: cover;
    background-position: center;
    filter: blur(28px) saturate(1.55);
    opacity: .34;
    transform: scale(1.12);
    pointer-events: none;
    z-index: 0;
  }
  .dj-glass-bg.is-ambient {
    background:
      radial-gradient(circle at 14% 20%, rgba(29, 185, 84, .38), transparent 48%),
      radial-gradient(circle at 86% 24%, rgba(59, 130, 246, .34), transparent 50%),
      radial-gradient(circle at 52% 95%, rgba(168, 85, 247, .26), transparent 52%);
    opacity: .55;
  }
  .dj-glass-content {
    position: relative;
    z-index: 1;
  }
  .dj-glass-art {
    width: 52px;
    height: 52px;
    object-fit: cover;
    border-radius: 10px;
    flex-shrink: 0;
    border: 1px solid rgba(255, 255, 255, .22);
    box-shadow: 0 6px 16px rgba(0, 0, 0, .35);
  }
  .dj-glass-art-fallback {
    width: 52px;
    height: 52px;
    border-radius: 10px;
    background: linear-gradient(135deg, #1db954, #3b82f6);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 1.35rem;
    flex-shrink: 0;
    border: 1px solid rgba(255, 255, 255, .25);
    box-shadow: 0 6px 16px rgba(0, 0, 0, .32);
  }
  .dj-glass-player button:not(.primary):not(.danger) {
    background: rgba(255, 255, 255, .08);
    border-color: rgba(255, 255, 255, .16);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }
  .dj-glass-player button:not(.primary):not(.danger):hover:not(:disabled) {
    background: rgba(255, 255, 255, .16);
    border-color: rgba(255, 255, 255, .30);
  }
  .dj-glass-player button.active:not(.primary):not(.danger) {
    background: rgba(59, 130, 246, .28);
    border-color: rgba(96, 165, 250, .55);
  }
  .dj-glass-player button.primary {
    box-shadow: 0 4px 16px rgba(59, 130, 246, .42), inset 0 1px 0 rgba(255, 255, 255, .35);
  }
  .dj-glass-subcard {
    margin-top: 10px;
    padding: 10px 12px;
    border-radius: 12px;
    background: rgba(15, 23, 42, .42);
    border: 1px solid rgba(255, 255, 255, .14);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    font-size: 0.8rem;
  }
  html[data-theme="light"] .dj-glass-player {
    background: linear-gradient(135deg, rgba(255, 255, 255, .74) 0%, rgba(255, 255, 255, .52) 60%, rgba(16, 185, 129, .10) 100%);
    border-color: rgba(15, 23, 42, .12);
    box-shadow: 0 10px 28px rgba(15, 23, 42, .10), inset 0 1px 0 rgba(255, 255, 255, .85);
  }
  html[data-theme="light"] .dj-glass-bg { opacity: .20; }
  html[data-theme="light"] .dj-glass-bg.is-ambient { opacity: .28; }
  html[data-theme="light"] .dj-glass-player button:not(.primary):not(.danger) {
    background: rgba(255, 255, 255, .65);
    border-color: rgba(15, 23, 42, .14);
  }
  html[data-theme="light"] .dj-glass-player button:not(.primary):not(.danger):hover:not(:disabled) {
    background: rgba(255, 255, 255, .90);
    border-color: rgba(15, 23, 42, .24);
  }
  html[data-theme="light"] .dj-glass-subcard {
    background: rgba(255, 255, 255, .68);
    border-color: rgba(15, 23, 42, .12);
  }
  @media (prefers-reduced-transparency: reduce) {
    .dj-glass-player, .dj-glass-subcard { backdrop-filter: none; -webkit-backdrop-filter: none; background: var(--card); }
    .dj-glass-bg { display: none; }
  }
  /* Web DJ オーディオビジュアライザー（背面ガラススペクトラムバー） */
  .dj-glass-viz {
    position: absolute;
    top: 10px;
    left: 14px;
    right: 14px;
    height: 128px;
    display: flex;
    align-items: flex-end;
    gap: 3px;
    pointer-events: none;
    z-index: 0;
    opacity: .84;
    mask-image: linear-gradient(90deg, transparent 0%, #000 6%, #000 94%, transparent 100%);
    -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 6%, #000 94%, transparent 100%);
  }
  .dj-viz-bar {
    flex: 1;
    min-width: 2px;
    height: var(--viz-h, 12%);
    border-radius: 999px 999px 2px 2px;
    background: linear-gradient(180deg, rgba(var(--dj-dyn-rgb), .82) 0%, rgba(255, 255, 255, .28) 58%, rgba(var(--dj-dyn-rgb), .06) 100%);
    box-shadow: 0 0 10px rgba(var(--dj-dyn-rgb), .32);
    transform-origin: bottom center;
    transition: height 90ms cubic-bezier(.22, 1, .36, 1), opacity .2s ease;
    will-change: height;
  }
  .dj-glass-viz.is-paused .dj-viz-bar {
    height: 8% !important;
    opacity: .28;
  }
  html[data-theme="light"] .dj-glass-viz { opacity: .48; }
  @media (prefers-reduced-motion: reduce) {
    .dj-viz-bar { transition: none !important; }
  }
  /* 10バンド・パラメトリックイコライザー縦型フェーダーラック */
  .dj-eq-rack {
    display: flex;
    align-items: center;
    justify-content: safe center;
    gap: 8px;
    max-width: 640px;
    margin: 0 auto;
    overflow-x: auto;
    padding: 10px 12px 6px;
    border-radius: 10px;
    background: rgba(0, 0, 0, .18);
    border: 1px solid rgba(255, 255, 255, .10);
  }
  html[data-theme="light"] .dj-eq-rack {
    background: rgba(15, 23, 42, .04);
    border-color: rgba(15, 23, 42, .10);
  }
  .dj-eq-band {
    flex: 0 0 50px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    text-align: center;
  }
  .dj-eq-val {
    font-size: 0.68rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    min-height: 15px;
    text-align: center;
  }
  .dj-eq-vrange {
    writing-mode: vertical-lr;
    direction: rtl;
    display: block;
    width: 18px;
    height: 108px;
    margin: 0 auto;
    padding: 0 !important;
    border: none !important;
    background: transparent !important;
    cursor: pointer;
    accent-color: var(--dj-dyn, var(--accent));
  }
  .dj-eq-freq {
    font-size: 0.68rem;
    color: var(--muted);
    white-space: nowrap;
    text-align: center;
  }
  /* Web DJ リアルタイムリアクション弾幕＆視聴人数ピル */
  .dj-react-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
    z-index: 3;
  }
  .dj-float-emoji {
    position: absolute;
    bottom: 10px;
    font-size: 1.55rem;
    line-height: 1;
    filter: drop-shadow(0 4px 10px rgba(0, 0, 0, .35));
    will-change: transform, opacity;
    animation: djFloatUp 1.8s cubic-bezier(.2, .8, .25, 1) forwards;
  }
  @keyframes djFloatUp {
    0% { transform: translate3d(0, 0, 0) scale(.65); opacity: 0; }
    14% { transform: translate3d(var(--dx1, 6px), -26px, 0) scale(1.18); opacity: 1; }
    65% { transform: translate3d(var(--dx2, -8px), -110px, 0) scale(1.0); opacity: .92; }
    100% { transform: translate3d(var(--dx3, 4px), -175px, 0) scale(.85); opacity: 0; }
  }
  .dj-react-bar {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    flex-wrap: wrap;
    margin-top: 8px;
  }
  .dj-listener-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 0.74rem;
    font-weight: 600;
    background: rgba(255, 255, 255, .08);
    border: 1px solid rgba(255, 255, 255, .16);
  }
  html[data-theme="light"] .dj-listener-pill {
    background: rgba(255, 255, 255, .72);
    border-color: rgba(15, 23, 42, .14);
  }
  .dj-react-btn {
    padding: 3px 10px !important;
    border-radius: 999px !important;
    font-size: 0.84rem !important;
    line-height: 1.2;
    transition: transform .12s ease;
  }
  .dj-react-btn:active { transform: scale(1.22); }
</style>`;
