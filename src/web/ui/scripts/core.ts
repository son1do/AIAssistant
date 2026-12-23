export const DASHBOARD_SCRIPT_CORE = `const token = new URLSearchParams(location.search).get("token") || "";
if (token && typeof history !== "undefined" && typeof history.replaceState === "function") {
  try {
    const cleanUrl = new URL(location.href);
    cleanUrl.searchParams.delete("token");
    history.replaceState(null, "", cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
  } catch {}
}
if (typeof navigator !== "undefined" && navigator.serviceWorker && typeof navigator.serviceWorker.register === "function") {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("mousemove", (ev) => {
    const tipEl = document.getElementById("chart-tooltip");
    if (!tipEl) return;
    const target = ev.target && typeof ev.target.closest === "function"
      ? ev.target.closest("[data-tip]")
      : null;
    const tip = target ? target.getAttribute("data-tip") : "";
    if (!tip) {
      tipEl.classList.remove("show");
      return;
    }
    tipEl.textContent = tip;
    tipEl.classList.add("show");
    const pad = 14;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const rect = typeof tipEl.getBoundingClientRect === "function" ? tipEl.getBoundingClientRect() : { width: 180, height: 48 };
    let left = ev.clientX + pad;
    let top = ev.clientY + pad;
    if (left + rect.width + 8 > vw) left = Math.max(8, ev.clientX - rect.width - pad);
    if (top + rect.height + 8 > vh) top = Math.max(8, ev.clientY - rect.height - pad);
    tipEl.style.left = left + "px";
    tipEl.style.top = top + "px";
  });
  document.addEventListener("mouseleave", () => {
    document.getElementById("chart-tooltip")?.classList.remove("show");
  });
}
let lastClickedButton = null;
let lastClickedButtonAt = 0;
let lastToastAt = 0;
if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("click", (ev) => {
    const btn = ev.target && typeof ev.target.closest === "function"
      ? ev.target.closest("button")
      : null;
    if (btn) {
      lastClickedButton = btn;
      lastClickedButtonAt = Date.now();
    }
  }, true);
}
function inferToastType(msg) {
  const s = String(msg || "");
  if (s.includes("エラー") || s.includes("失敗") || s.startsWith("❌")) return "err";
  if (s.includes("してください") || s.includes("できません") || s.includes("以上") || s.includes("最大") || s.includes("すでに") || s.includes("対応していません") || s.includes("許可されませんでした") || s.includes("ブロックされています") || s.startsWith("⚠️")) return "warn";
  return "ok";
}
function showToast(message, type, options) {
  lastToastAt = Date.now();
  const container = typeof document !== "undefined" ? document.getElementById("toast-container") : null;
  if (!container || typeof document.createElement !== "function") return;
  const text = String(message ?? "").trim();
  if (!text) return;
  const kind = type || inferToastType(text);
  const hasEmoji = /^[✅❌⚠️ℹ️🎉📣📰📌🧪💹▶️🤖⚖️🗑️💾🔄🚪↩️📲🔐]/u.test(text);
  const icon = hasEmoji ? "" : (kind === "err" ? "❌ " : kind === "warn" ? "⚠️ " : "✅ ");
  const el = document.createElement("div");
  el.className = "toast " + kind;
  const removeToast = () => {
    if (!el.parentNode) return;
    el.classList.add("leaving");
    setTimeout(() => { try { el.remove(); } catch {} }, 190);
  };
  const onUndo = options && typeof options.onUndo === "function" ? options.onUndo : null;
  if (onUndo) {
    const row = document.createElement("div");
    row.className = "toast-row";
    const span = document.createElement("span");
    span.textContent = icon + text;
    const undoBtn = document.createElement("button");
    undoBtn.type = "button";
    undoBtn.className = "toast-undo-btn";
    undoBtn.textContent = options.undoLabel || "↩️ 元に戻す";
    undoBtn.onclick = async (ev) => {
      ev.stopPropagation();
      undoBtn.disabled = true;
      undoBtn.textContent = "復元中...";
      try {
        await onUndo();
        removeToast();
      } catch (err) {
        undoBtn.disabled = false;
        undoBtn.textContent = options.undoLabel || "↩️ 元に戻す";
        showToast("復元に失敗しました: " + (err instanceof Error ? err.message : String(err)), "err");
      }
    };
    row.appendChild(span);
    row.appendChild(undoBtn);
    el.appendChild(row);
  } else {
    el.textContent = icon + text;
    el.onclick = removeToast;
  }
  container.appendChild(el);
  while (container.children && container.children.length > 4) {
    try { container.children[0].remove(); } catch { break; }
  }
  const duration = onUndo ? 7500 : (kind === "err" ? 5500 : 3600);
  setTimeout(removeToast, duration);
}
function alert(msg) {
  showToast(msg);
}
let appDialogState = null;
function resolveAppDialog(result) {
  const cur = appDialogState;
  appDialogState = null;
  document.getElementById("app-dialog-backdrop")?.classList.remove("open");
  if (cur && typeof cur.resolve === "function") {
    cur.resolve(cur.mode === "confirm" ? Boolean(result) : result);
  }
}
function confirmAppDialog() {
  if (!appDialogState) return;
  if (appDialogState.mode === "prompt") {
    const val = document.getElementById("app-dialog-input")?.value ?? "";
    resolveAppDialog(val);
    return;
  }
  resolveAppDialog(true);
}
function showConfirmDialog(message, opts) {
  const backdrop = typeof document !== "undefined" ? document.getElementById("app-dialog-backdrop") : null;
  if (!backdrop) return Promise.resolve(true);
  if (appDialogState) resolveAppDialog(null);
  return new Promise((resolve) => {
    appDialogState = { mode: "confirm", resolve };
    const titleEl = document.getElementById("app-dialog-title");
    const msgEl = document.getElementById("app-dialog-message");
    const inputWrap = document.getElementById("app-dialog-input-wrap");
    const okBtn = document.getElementById("app-dialog-ok-btn");
    const cancelBtn = document.getElementById("app-dialog-cancel-btn");
    if (titleEl) titleEl.textContent = (opts && opts.title) || "⚠️ 確認";
    if (msgEl) msgEl.textContent = String(message || "");
    if (inputWrap) inputWrap.style.display = "none";
    if (okBtn) {
      okBtn.textContent = (opts && opts.okLabel) || "実行する";
      okBtn.className = opts && opts.danger === false ? "" : "danger";
    }
    backdrop.classList.add("open");
    if (cancelBtn && typeof cancelBtn.focus === "function") {
      setTimeout(() => cancelBtn.focus(), 0);
    }
  });
}
function showPromptDialog(message, defaultValue, opts) {
  const backdrop = typeof document !== "undefined" ? document.getElementById("app-dialog-backdrop") : null;
  if (!backdrop) return Promise.resolve(defaultValue ?? "");
  if (appDialogState) resolveAppDialog(null);
  return new Promise((resolve) => {
    appDialogState = { mode: "prompt", resolve };
    const titleEl = document.getElementById("app-dialog-title");
    const msgEl = document.getElementById("app-dialog-message");
    const inputWrap = document.getElementById("app-dialog-input-wrap");
    const inputEl = document.getElementById("app-dialog-input");
    const okBtn = document.getElementById("app-dialog-ok-btn");
    if (titleEl) titleEl.textContent = (opts && opts.title) || "✏️ 入力";
    if (msgEl) msgEl.textContent = String(message || "");
    if (inputWrap) inputWrap.style.display = "block";
    if (inputEl) {
      inputEl.value = defaultValue == null ? "" : String(defaultValue);
      inputEl.placeholder = (opts && opts.placeholder) || "";
    }
    if (okBtn) {
      okBtn.textContent = (opts && opts.okLabel) || "保存する";
      okBtn.className = opts && opts.danger ? "danger" : "";
    }
    backdrop.classList.add("open");
    if (inputEl && typeof inputEl.focus === "function") {
      setTimeout(() => { inputEl.focus(); if (typeof inputEl.select === "function") inputEl.select(); }, 0);
    }
  });
}
let activeTab = "overview";
let guildAdminSubTab = (() => {
  try {
    const v = localStorage.getItem("dashboard-guildadmin-subtab");
    if (v === "calendar" || v === "community" || v === "events" || v === "all") return v;
  } catch {}
  return "calendar";
})();
let vcMixerGuildId = "";
let vcMixerSelectedVcId = "";
let vcMixerJoiningVc = false;
let cmdCtrlGuildId = "";
let cmdCtrlQuery = "";
let unifiedCalMonth = new Date().toISOString().slice(0, 7);
let unifiedCalSelectedDate = new Date().toISOString().slice(0, 10);
let unifiedCalFilter = "all";
let unifiedCalData = null;
let arenaScope = "all";
let arenaMonth = new Date().toISOString().slice(0, 7);
let arenaCustomData = null;
function setGuildAdminSubTab(sub) {
  if (sub === "vcmixer") {
    showTab("webdj");
    return;
  }
  if (sub === "settings") {
    showTab("guildsettings");
    return;
  }
  if (sub !== "calendar" && sub !== "community" && sub !== "events" && sub !== "all") return;
  guildAdminSubTab = sub;
  try { localStorage.setItem("dashboard-guildadmin-subtab", sub); } catch {}
  render();
}
function openGuildAdminSubTab(sub) {
  if (sub === "vcmixer") {
    showTab("webdj");
    return;
  }
  if (sub === "settings") {
    showTab("guildsettings");
    return;
  }
  if (sub === "calendar" || sub === "community" || sub === "events" || sub === "all") {
    guildAdminSubTab = sub;
    try { localStorage.setItem("dashboard-guildadmin-subtab", sub); } catch {}
  }
  showTab("guildadmin");
}
let overviewSubTab = (() => {
  try {
    const v = localStorage.getItem("dashboard-overview-subtab");
    if (v === "summary" || v === "monitor" || v === "env" || v === "all") return v;
  } catch {}
  return "summary";
})();
function setOverviewSubTab(sub) {
  if (sub !== "summary" && sub !== "monitor" && sub !== "env" && sub !== "all") return;
  overviewSubTab = sub;
  try { localStorage.setItem("dashboard-overview-subtab", sub); } catch {}
  render();
}
let usageSubTab = (() => {
  try {
    const v = localStorage.getItem("dashboard-usage-subtab");
    if (v === "summary" || v === "breakdown" || v === "alerts" || v === "all") return v;
  } catch {}
  return "summary";
})();
function setUsageSubTab(sub) {
  if (sub !== "summary" && sub !== "breakdown" && sub !== "alerts" && sub !== "all") return;
  usageSubTab = sub;
  try { localStorage.setItem("dashboard-usage-subtab", sub); } catch {}
  render();
}
let opsSubTab = (() => {
  try {
    const v = localStorage.getItem("dashboard-ops-subtab");
    if (v === "backup" || v === "access" || v === "bot" || v === "all") return v;
  } catch {}
  return "backup";
})();
function setOpsSubTab(sub) {
  if (sub !== "backup" && sub !== "access" && sub !== "bot" && sub !== "all") return;
  opsSubTab = sub;
  try { localStorage.setItem("dashboard-ops-subtab", sub); } catch {}
  render();
}
const COLLAPSED_CARDS_KEY = "dashboard-collapsed-cards";
let collapsedCardsMap = (() => {
  try {
    const raw = localStorage.getItem(COLLAPSED_CARDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {}
  return {};
})();
function persistCollapsedCards() {
  try { localStorage.setItem(COLLAPSED_CARDS_KEY, JSON.stringify(collapsedCardsMap)); } catch {}
}
function normalizeCardCollapseKey(tab, titleText) {
  const cleaned = String(titleText || "")
    .replace(/[（(][^）)]*\\d+[^）)]*[）)]/g, "")
    .replace(/\\s+/g, " ")
    .trim()
    .slice(0, 60);
  return tab + ":" + (cleaned || "section");
}
function toggleCardCollapse(cardKey, cardId) {
  const next = !collapsedCardsMap[cardKey];
  if (next) collapsedCardsMap[cardKey] = true;
  else delete collapsedCardsMap[cardKey];
  persistCollapsedCards();
  const cardEl = document.getElementById(cardId);
  if (cardEl) {
    cardEl.classList.toggle("card-collapsed", next);
    const btn = cardEl.querySelector(".card-collapse-btn");
    if (btn) {
      btn.textContent = next ? "▶" : "▼";
      btn.setAttribute("aria-expanded", next ? "false" : "true");
    }
  }
}
function jumpToSectionCard(cardKey, cardId) {
  if (collapsedCardsMap[cardKey]) {
    toggleCardCollapse(cardKey, cardId);
  }
  const cardEl = document.getElementById(cardId);
  if (cardEl && typeof cardEl.scrollIntoView === "function") {
    cardEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}
function setAllVisibleCardsCollapsed(collapse) {
  const cards = document.querySelectorAll("#app .card[data-collapse-key]");
  for (const cardEl of cards) {
    const key = cardEl.getAttribute("data-collapse-key");
    const id = cardEl.id;
    if (!key || !id) continue;
    if (collapse) collapsedCardsMap[key] = true;
    else delete collapsedCardsMap[key];
    cardEl.classList.toggle("card-collapsed", collapse);
    const btn = cardEl.querySelector(".card-collapse-btn");
    if (btn) {
      btn.textContent = collapse ? "▶" : "▼";
      btn.setAttribute("aria-expanded", collapse ? "false" : "true");
    }
  }
  persistCollapsedCards();
}
function enhanceCardsAndToc() {
  const appEl = document.getElementById("app");
  if (!appEl) return;
  const allCards = Array.from(appEl.querySelectorAll(".card"));
  let idx = 0;
  for (const card of allCards) {
    if (card.parentElement && card.parentElement.closest(".card")) continue;
    const firstChild = card.firstElementChild;
    if (!firstChild) continue;
    const h2 = firstChild.tagName === "H2" ? firstChild : firstChild.querySelector(":scope > h2");
    if (!h2) continue;
    const rawTitle = (h2.textContent || "").trim();
    if (!rawTitle) continue;
    const cardKey = normalizeCardCollapseKey(activeTab, rawTitle);
    const cardId = "sec-card-" + activeTab + "-" + (++idx);
    card.id = cardId;
    card.setAttribute("data-collapse-key", cardKey);
    firstChild.classList.add("card-head-keep");
    const isCollapsed = Boolean(collapsedCardsMap[cardKey]);
    if (isCollapsed) card.classList.add("card-collapsed");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "card-collapse-btn";
    btn.textContent = isCollapsed ? "▶" : "▼";
    btn.title = "このカードを開閉";
    btn.setAttribute("aria-expanded", isCollapsed ? "false" : "true");
    btn.onclick = () => toggleCardCollapse(cardKey, cardId);
    h2.insertBefore(btn, h2.firstChild);
  }
}
const openFormDrawers = new Set();
function toggleFormDrawer(drawerKey, drawerId) {
  const isOpen = openFormDrawers.has(drawerKey);
  if (isOpen) openFormDrawers.delete(drawerKey);
  else openFormDrawers.add(drawerKey);
  const el = document.getElementById(drawerId);
  if (!el) return;
  const next = !isOpen;
  el.classList.toggle("open", next);
  const btn = el.querySelector(".form-drawer-toggle");
  if (btn) {
    const baseLabel = btn.getAttribute("data-label") || "新規追加";
    btn.textContent = next ? "✕ フォームを閉じる" : "＋ " + baseLabel;
    btn.setAttribute("aria-expanded", next ? "true" : "false");
  }
}
function isAddOrCreateFormRow(el) {
  if (!el || el.tagName !== "DIV" || !el.classList.contains("row")) return false;
  if (el.classList.contains("card-head-keep")) return false;
  const inputs = el.querySelectorAll("input, select, textarea");
  if (inputs.length === 0) return false;
  for (const inp of inputs) {
    const id = (inp.id || "").toLowerCase();
    const ph = (inp.getAttribute("placeholder") || "").toLowerCase();
    if (id.includes("search") || id.includes("filter") || ph.includes("検索") || ph.includes("絞り込")) {
      return false;
    }
  }
  const buttons = Array.from(el.querySelectorAll("button"));
  if (buttons.length === 0) return false;
  return buttons.some((b) => {
    const txt = (b.textContent || "").trim();
    return txt.startsWith("＋") || txt.includes("追加") || txt.includes("登録") || txt.includes("保存");
  });
}
function enhanceFormDrawers() {
  const appEl = document.getElementById("app");
  if (!appEl) return;
  const cards = Array.from(appEl.querySelectorAll(".card[data-collapse-key]"));
  let drawerSeq = 0;
  for (const card of cards) {
    const table = card.querySelector(":scope > table");
    if (!table) continue;
    const cardKey = card.getAttribute("data-collapse-key") || activeTab;
    const children = Array.from(card.children);
    const tableIdx = children.indexOf(table);
    if (tableIdx <= 0) continue;
    let rowIdx = 0;
    for (let i = 0; i < tableIdx; i++) {
      const child = children[i];
      if (!isAddOrCreateFormRow(child)) continue;
      rowIdx++;
      const submitBtn = Array.from(child.querySelectorAll("button")).find((b) => {
        const txt = (b.textContent || "").trim();
        return txt.startsWith("＋") || txt.includes("追加") || txt.includes("登録") || txt.includes("保存");
      });
      const rawBtnLabel = (submitBtn?.textContent || "新規追加")
        .replace(/^[＋+💾🚀📌]\\s*/, "")
        .trim() || "新規追加";
      const drawerKey = cardKey + "::form::" + rowIdx;
      const drawerId = "form-drawer-" + activeTab + "-" + (++drawerSeq);
      const isOpen = openFormDrawers.has(drawerKey);
      const wrapper = document.createElement("div");
      wrapper.id = drawerId;
      wrapper.className = "form-drawer" + (isOpen ? " open" : "");
      const bar = document.createElement("div");
      bar.className = "form-drawer-bar";
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "form-drawer-toggle";
      toggleBtn.setAttribute("data-label", rawBtnLabel);
      toggleBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
      toggleBtn.textContent = isOpen ? "✕ フォームを閉じる" : "＋ " + rawBtnLabel;
      toggleBtn.onclick = () => toggleFormDrawer(drawerKey, drawerId);
      bar.appendChild(toggleBtn);
      const panel = document.createElement("div");
      panel.className = "form-drawer-panel";
      child.parentNode.insertBefore(wrapper, child);
      panel.appendChild(child);
      wrapper.appendChild(bar);
      wrapper.appendChild(panel);
    }
  }
}
function parseTableCellSortKey(text) {
  const s = String(text || "").replace(/\\s+/g, " ").trim();
  if (!s || s === "-" || s === "なし") return { num: null, str: s };
  const stripped = s.replace(/^[#¥$€£+]/, "").replace(/^(Lv\\.|LV\\.)\\s*/i, "");
  const numMatch = stripped.match(/^(-?\\d{1,3}(?:,\\d{3})*(?:\\.\\d+)?|-?\\d+(?:\\.\\d+)?)/);
  if (numMatch) {
    const n = Number(numMatch[1].replace(/,/g, ""));
    if (Number.isFinite(n)) return { num: n, str: s };
  }
  return { num: null, str: s };
}
function exportTableToCsv(tbl, filenameHint) {
  const rows = [];
  const headCells = Array.from(tbl.querySelectorAll("thead th"));
  if (headCells.length > 0) {
    rows.push(headCells.map((th) => String(th.getAttribute("data-col-label") || th.textContent || "").replace(/[▲▼⇅]/g, "").trim()));
  }
  const bodyRows = Array.from(tbl.querySelectorAll("tbody tr")).filter((tr) => tr.style.display !== "none" && !tr.classList.contains("empty-row"));
  for (const tr of bodyRows) {
    const cells = Array.from(tr.children).filter((c) => c.tagName === "TD");
    rows.push(cells.map((td) => String(td.textContent || "").replace(/\\s+/g, " ").trim()));
  }
  const csv = "\\uFEFF" + rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(",")).join("\\r\\n");
  if (typeof Blob === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    showToast("CSV 出力はこの環境では利用できません", "warn");
    return;
  }
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = String(filenameHint || activeTab || "table").replace(/[^a-zA-Z0-9_\\-\\u3040-\\u30ff\\u4e00-\\u9faf]+/g, "_").slice(0, 40) || "table";
  a.href = url;
  a.download = safeName + "_" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try { a.remove(); URL.revokeObjectURL(url); } catch {}
  }, 100);
  showToast("📥 CSV をダウンロードしました (" + bodyRows.length + "件)", "ok");
}
function enhanceTables(rootEl) {
  const root = rootEl || document.getElementById("app");
  if (!root) return;
  const tables = Array.from(root.querySelectorAll("table"));
  for (const tbl of tables) {
    let wrap = tbl.parentElement;
    if (!wrap || !wrap.classList.contains("table-wrap")) {
      wrap = document.createElement("div");
      wrap.className = "table-wrap";
      tbl.parentNode.insertBefore(wrap, tbl);
      wrap.appendChild(tbl);
    }
    const tbody = tbl.querySelector("tbody");
    const dataRows = tbody
      ? Array.from(tbody.children).filter((tr) => tr.tagName === "TR" && !tr.classList.contains("empty-row") && !(tr.children.length === 1 && tr.children[0].hasAttribute("colspan")))
      : [];
    wrap.classList.toggle("table-tall", dataRows.length >= 10);
    if (dataRows.length < 2 || tbl.getAttribute("data-enhanced-table") === "1") continue;
    tbl.setAttribute("data-enhanced-table", "1");

    const ths = Array.from(tbl.querySelectorAll("thead th"));
    ths.forEach((th, colIdx) => {
      const label = (th.textContent || "").trim();
      if (!label || label === "操作" || label === "アクション" || label === "削除") return;
      th.setAttribute("data-col-label", label);
      th.classList.add("sortable");
      const ind = document.createElement("span");
      ind.className = "sort-ind";
      ind.textContent = "⇅";
      th.appendChild(ind);
      th.onclick = () => {
        const curDir = th.getAttribute("data-sort-dir") === "asc" ? "desc" : "asc";
        ths.forEach((other) => {
          other.removeAttribute("data-sort-dir");
          other.classList.remove("sort-asc", "sort-desc");
          const oi = other.querySelector(".sort-ind");
          if (oi) oi.textContent = "⇅";
        });
        th.setAttribute("data-sort-dir", curDir);
        th.classList.add(curDir === "asc" ? "sort-asc" : "sort-desc");
        ind.textContent = curDir === "asc" ? "▲" : "▼";
        const currentRows = Array.from(tbody.children).filter((tr) => tr.tagName === "TR" && !tr.classList.contains("empty-row"));
        currentRows.sort((a, b) => {
          const ka = parseTableCellSortKey(a.children[colIdx]?.textContent || "");
          const kb = parseTableCellSortKey(b.children[colIdx]?.textContent || "");
          let cmp = 0;
          if (ka.num !== null && kb.num !== null) cmp = ka.num - kb.num;
          else cmp = ka.str.localeCompare(kb.str, "ja");
          return curDir === "asc" ? cmp : -cmp;
        });
        for (const r of currentRows) tbody.appendChild(r);
      };
    });

    if (dataRows.length >= 5 && (!wrap.previousElementSibling || !wrap.previousElementSibling.classList.contains("table-toolbar"))) {
      const cardH2 = wrap.closest(".card")?.querySelector("h2")?.textContent || activeTab;
      const toolbar = document.createElement("div");
      toolbar.className = "table-toolbar";
      const left = document.createElement("div");
      left.className = "table-toolbar-left";
      const inp = document.createElement("input");
      inp.type = "search";
      inp.className = "table-filter-input";
      inp.placeholder = "🔍 テーブル内を絞り込み...";
      const cnt = document.createElement("span");
      cnt.className = "table-count";
      cnt.textContent = dataRows.length + " 件";
      inp.oninput = () => {
        const q = (inp.value || "").trim().toLowerCase();
        let shown = 0;
        const rowsNow = Array.from(tbody.children).filter((tr) => tr.tagName === "TR" && !tr.classList.contains("empty-row"));
        for (const tr of rowsNow) {
          const match = !q || String(tr.textContent || "").toLowerCase().includes(q);
          tr.style.display = match ? "" : "none";
          if (match) shown++;
        }
        cnt.textContent = q ? (shown + " / " + rowsNow.length + " 件") : (rowsNow.length + " 件");
      };
      left.appendChild(inp);
      left.appendChild(cnt);
      const csvBtn = document.createElement("button");
      csvBtn.type = "button";
      csvBtn.className = "table-csv-btn";
      csvBtn.textContent = "📥 CSV";
      csvBtn.title = "表示中のテーブルを CSV ダウンロード";
      csvBtn.onclick = () => exportTableToCsv(tbl, cardH2);
      toolbar.appendChild(left);
      toolbar.appendChild(csvBtn);
      wrap.parentNode.insertBefore(toolbar, wrap);
    }
  }
}
function resolveEmptyStateMeta(rawText) {
  const t = String(rawText || "").trim();
  if (t.includes("誕生日")) return { icon: "🎂", hint: "/birthday set または上の「＋ 登録」フォームから登録できます" };
  if (t.includes("イベント")) return { icon: "📅", hint: "/event または上の「＋ イベント追加」フォームから作成できます" };
  if (t.includes("日程調整") || t.includes("投票")) return { icon: "📆", hint: "Discord で /schedule を実行すると集計が表示されます" };
  if (t.includes("電車")) return { icon: "🚃", hint: "/train または上の「＋ 路線追加」フォームから登録できます" };
  if (t.includes("意見") || t.includes("提案")) return { icon: "📮", hint: "Discord で /suggest が投稿されるとここに集計されます" };
  if (t.includes("名言")) return { icon: "⭐", hint: "メッセージに ⭐ リアクションが集まると自動保存されます" };
  if (t.includes("ペット")) return { icon: "🐾", hint: "Discord で /pet を実行すると育成が始まります" };
  if (t.includes("リマインダー")) return { icon: "⏰", hint: "/remind または上の追加フォームから登録できます" };
  if (t.includes("記憶メモ") || t.includes("メモ")) return { icon: "🧠", hint: "/memory または上の追加フォームから登録できます" };
  if (t.includes("ログ") || t.includes("エラー")) return { icon: "🪵", hint: "対象の記録が発生すると自動で表示されます" };
  if (t.includes("監査")) return { icon: "🕵️", hint: "ダッシュボードから設定変更を行うと操作履歴が記録されます" };
  if (t.includes("監視") || t.includes("アラート")) return { icon: "📡", hint: "/monitor コマンドまたは監視タブから登録できます" };
  if (t.includes("TempVC") || t.includes("一時 VC")) return { icon: "🔊", hint: "ロビー VC に入室すると一時 VC が自動生成されます" };
  if (t.includes("カウントダウン")) return { icon: "⏳", hint: "上の「＋ 追加」フォームまたは /countdown から登録できます" };
  if (t.includes("バックアップ")) return { icon: "💾", hint: "「今すぐバックアップ」ボタンで手動スナップショットを作成できます" };
  return { icon: "📭", hint: "データが追加されるとここに一覧表示されます" };
}
function isEmptyStateText(text) {
  const t = String(text || "").trim();
  if (!t || t.length > 90) return false;
  return (
    t === "データなし" ||
    t === "登録なし" ||
    t === "なし" ||
    t === "該当なし" ||
    t === "未登録" ||
    t.endsWith("はありません") ||
    t.endsWith("ありません") ||
    t.endsWith("見つかりません") ||
    t.endsWith("なし")
  );
}
function buildEmptyStateNode(text, boxed) {
  const meta = resolveEmptyStateMeta(text);
  const box = document.createElement("div");
  box.className = "empty-state" + (boxed ? " empty-box" : "");
  const ic = document.createElement("div");
  ic.className = "empty-state-icon";
  ic.textContent = meta.icon;
  const ti = document.createElement("div");
  ti.className = "empty-state-title";
  ti.textContent = text;
  const hi = document.createElement("div");
  hi.className = "empty-state-hint";
  hi.textContent = meta.hint;
  box.appendChild(ic);
  box.appendChild(ti);
  box.appendChild(hi);
  return box;
}
function enhanceEmptyStates(rootEl) {
  const root = rootEl || document.getElementById("app");
  if (!root) return;
  const tbodies = Array.from(root.querySelectorAll("tbody"));
  for (const tb of tbodies) {
    const rows = Array.from(tb.children).filter((el) => el.tagName === "TR");
    if (rows.length !== 1) continue;
    const cells = Array.from(rows[0].children).filter((el) => el.tagName === "TD");
    if (cells.length !== 1) continue;
    const td = cells[0];
    if (!td.hasAttribute("colspan") && !td.classList.contains("muted")) continue;
    if (td.querySelector(".empty-state")) continue;
    const text = (td.textContent || "").trim();
    if (!isEmptyStateText(text)) continue;
    rows[0].classList.add("empty-row");
    td.textContent = "";
    td.appendChild(buildEmptyStateNode(text, false));
  }
  const mutedDivs = Array.from(root.querySelectorAll(".card > div.muted, .ud-section > div.muted"));
  for (const div of mutedDivs) {
    if (div.children.length > 0 || div.querySelector(".empty-state")) continue;
    const text = (div.textContent || "").trim();
    if (!isEmptyStateText(text)) continue;
    div.classList.remove("muted");
    div.textContent = "";
    div.appendChild(buildEmptyStateNode(text, true));
  }
}
function copyTextWithToast(text) {
  const val = String(text ?? "").trim();
  if (!val) return;
  const done = () =>
    showToast(
      "📋 コピーしました" +
        (val.length > 48 ? "（全" + val.length + "文字）: " + val.slice(0, 40) + "…" : ": " + val),
      "ok",
    );
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard.writeText(val).then(done).catch(() => {
      showToast("コピーに失敗しました", "err");
    });
    return;
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = val;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    done();
  } catch {
    showToast("コピーに失敗しました", "err");
  }
}
function enhanceCopyableCode(rootEl) {
  const root = rootEl || document.getElementById("app");
  if (!root) return;
  const codes = Array.from(root.querySelectorAll("code"));
  for (const el of codes) {
    if (el.classList.contains("copyable-code")) continue;
    if (el.hasAttribute("data-no-copy")) continue;
    const fullVal = (el.getAttribute("data-copy") || el.textContent || "").trim();
    if (!el.hasAttribute("data-copy") && (fullVal.endsWith("…") || fullVal.endsWith("..."))) {
      continue;
    }
    if (fullVal.length < 4 || fullVal.length > 260) continue;
    el.classList.add("copyable-code");
    el.setAttribute("data-tip", "📋 クリックで全文コピー");
    el.onclick = (ev) => {
      ev.stopPropagation();
      copyTextWithToast(fullVal);
    };
  }
}
function applyAccentTheme(name) {
  const valid = name === "emerald" || name === "sunset" || name === "mono" ? name : "ocean";
  if (valid === "ocean") document.documentElement.removeAttribute("data-accent");
  else document.documentElement.setAttribute("data-accent", valid);
  document.querySelectorAll(".accent-swatch").forEach((el) => {
    el.classList.toggle("active", el.getAttribute("data-accent-pick") === valid);
  });
}
function setAccentTheme(name) {
  const valid = name === "emerald" || name === "sunset" || name === "mono" ? name : "ocean";
  try { localStorage.setItem("dashboard-accent", valid); } catch {}
  applyAccentTheme(valid);
  const labels = { ocean: "🌌 オーシャン", emerald: "🌿 エメラルド", sunset: "🌅 サンセット", mono: "🖤 モノクロ" };
  showToast("カラーテーマを " + labels[valid] + " に変更しました", "ok");
}
function applyDensity(mode) {
  const isCompact = mode === "compact";
  if (isCompact) document.documentElement.setAttribute("data-density", "compact");
  else document.documentElement.removeAttribute("data-density");
  const btn = document.getElementById("density-btn");
  if (btn) btn.textContent = isCompact ? "📐 表示: コンパクト" : "📐 表示: 標準";
}
function toggleDensity() {
  const cur = document.documentElement.getAttribute("data-density") === "compact" ? "normal" : "compact";
  try { localStorage.setItem("dashboard-density", cur); } catch {}
  applyDensity(cur);
  showToast("表示密度を「" + (cur === "compact" ? "コンパクト" : "標準") + "」に切り替えました", "ok");
}
function applySidebarMini(mini) {
  if (mini) document.documentElement.setAttribute("data-sidebar", "mini");
  else document.documentElement.removeAttribute("data-sidebar");
  const btn = document.getElementById("sidebar-mini-btn");
  if (btn) btn.textContent = mini ? "»" : "«";
  document.querySelectorAll("#sidebar-nav > button[id^='tab-']").forEach((b) => {
    const label = (b.querySelector("span")?.textContent || "").trim();
    if (mini && label) b.setAttribute("data-tip", label);
    else b.removeAttribute("data-tip");
  });
}
function toggleSidebarMini() {
  const next = document.documentElement.getAttribute("data-sidebar") !== "mini";
  try { localStorage.setItem("dashboard-sidebar-mini", next ? "1" : "0"); } catch {}
  applySidebarMini(next);
}
try {
  applyAccentTheme(localStorage.getItem("dashboard-accent") || "ocean");
  applyDensity(localStorage.getItem("dashboard-density") || "normal");
  applySidebarMini(localStorage.getItem("dashboard-sidebar-mini") === "1");
} catch {}
let selectedMonth = "";
let selectedGuildId = "";
let selectedVcMonth = "";
let galleryGuildId = "";
let galleryQuery = "";
let galleryCategory = "all";
let galleryTag = "";
let galleryPreviewId = "";
let logLevel = "WARN";
let logDate = "";
let logLines = 50;
let logQuery = "";
let logFollow = true;
let logSound = false;
let logNotify = false;
let actKindFilter = "";
let actGuildFilter = "";
let auditCatFilter = "";
let auditResultFilter = "";
let auditQuery = "";
let cmdQuery = "";
let cmdRankScope = "30d";
let memberQuery = "";
let selectedMemberId = "";
let ogiriHofQuery = "";
let ogiriStudio = {
  mode: "text",
  channelId: "",
  theme: "",
  topic: "",
  judgeStyle: "standard",
  timeInput: "1h",
  photoUrl: "",
  photoAlt: "",
  photoPageUrl: "",
  photoPreviewDataUrl: "",
  generating: false,
  publishing: false,
  lastPublished: null,
  history: [],
};
let monitorCreateKind = "watch";
let watchCreatePlatform = "youtube";
let editingWatchId = "";
let editingSchedId = "";
let memQuery = "";
let memChannelFilter = "";
let editingMemKey = "";
let copyingMemKey = "";
let memSugShowResolved = false;
let memSugScanning = false;
let memSugScanChannelId = "";
let memSugDraftTexts = {};
let permMatrixOnlyMissing = false;
let permMatrixKind = "all";
let permMatrixQuery = "";
let goldenTimeMode = "combined";
let liveTailEvents = [];
let liveTailSeeded = false;
let liveTailKind = "all";
let liveTailQuery = "";
let liveTailPaused = false;
let liveTailAutoScroll = true;
let vcAccessLogLimit = 10;
let vcTopUsersLimit = 5;
let vcAccessLogFilter = "all";
let vcMusicSearchResults = [];
let vcMusicSearching = false;
let vcMusicUploading = false;
let vcMusicImportingPl = false;
let vcMusicDragIndex = -1;
let vcMusicAiDjLoading = false;
let vcMusicAiDjMood = "";
let vcMusicAiDjTracks = [];
let vcMusicTriviaLoading = false;
let vcMusicTriviaData = null;
let guildAdminFetchedAt = Date.now();
let vcMusicSeeking = false;
let vcMusicEndedSyncTrackId = "";
let vcMusicPanelSection = "";
let vcMusicShareUrlByGuild = {};
let vcMusicShareLoading = false;
let vcMusicLyricsLoading = false;
let vcMusicLyricsData = null;
let vcMusicAdding = false;
let vcMusicAddingLabel = "";
let vcMusicUpNextLoading = false;
let vcMusicUpNextData = null;
let vcMusicUpNextRequestedKey = "";
let vcMusicUpNextEnabled = (() => {
  try {
    return localStorage.getItem("vcm-upnext-enabled") === "1";
  } catch {
    return false;
  }
})();

function computeLiveMusicElapsedSec(mState) {
  if (!mState || !mState.current) return 0;
  const dur = Math.max(1, Number(mState.activeDurationSec || mState.current.durationSec || 1));
  const base = Math.max(0, Number(mState.elapsedSec || 0));
  if (mState.paused) return Math.min(dur, Math.floor(base));
  const delta = Math.max(0, (Date.now() - guildAdminFetchedAt) / 1000);
  return Math.min(dur, Math.floor(base + delta));
}
let matrixOnlyIncomplete = false;
let schedulePollOnlyOpen = false;
let expandedEventId = "";
let matrixPendingEnable = null;
const rolePanelDraft = {
  channelId: "",
  title: "",
  description: "",
  items: [],
};
const verifyPanelDraft = {
  channelId: "",
  roleId: "",
  title: "",
  description: "",
  challenge: false,
};
let gifCacheBust = Date.now();
let sugStatusFilter = "all";
let sugSortOrder = "newest";
let bdCalendarGuildFilter = "all";
let usageNotifyTargetType = "channel";
let cmdUnusedMode = "all";
let recapPreview = null;
let recapPreviewMonth = new Date().toISOString().slice(0, 7);
let recapCustomEditorial = "";
let recapUseAi = true;
let rankSimXp = 0;
let rankSimTargetLv = 10;
let rankSimDailyMsgs = 15;
let backupDiffPreview = null;
let tokenAlertScope = "guild";
let globalGuildFilter = (() => {
  try { return localStorage.getItem("dashboard-global-guild") || ""; } catch { return ""; }
})();

function getAllKnownGuilds() {
  const map = new Map();
  for (const g of (state.guildadmin?.guilds || [])) {
    if (g.guildId) map.set(g.guildId, g.guildName || g.guildId);
  }
  for (const g of (state.community?.guilds || [])) {
    if (g.guildId && !map.has(g.guildId)) map.set(g.guildId, g.guildName || g.guildId);
  }
  for (const ch of (state.overview?.textChannels || [])) {
    if (ch.guildId && !map.has(ch.guildId)) map.set(ch.guildId, ch.guildName || ch.guildId);
  }
  for (const ch of (state.overview?.voiceChannels || [])) {
    if (ch.guildId && !map.has(ch.guildId)) map.set(ch.guildId, ch.guildName || ch.guildId);
  }
  return [...map.entries()].map(([guildId, guildName]) => ({ guildId, guildName }));
}

function getGlobalGuildName() {
  if (!globalGuildFilter) return "";
  const found = getAllKnownGuilds().find((g) => g.guildId === globalGuildFilter);
  return found ? found.guildName : globalGuildFilter;
}

function getChannelGuildId(channelId) {
  if (!channelId) return "";
  const tc = (state.overview?.textChannels || []).find((c) => c.id === channelId);
  if (tc && tc.guildId) return tc.guildId;
  const vc = (state.overview?.voiceChannels || []).find((c) => c.id === channelId);
  if (vc && vc.guildId) return vc.guildId;
  return "";
}

function isInGlobalGuild(guildId) {
  if (!globalGuildFilter) return true;
  return guildId === globalGuildFilter;
}

function isChannelInGlobalGuild(channelId) {
  if (!globalGuildFilter) return true;
  const gid = getChannelGuildId(channelId);
  return gid === globalGuildFilter;
}

function syncGlobalGuildSelect() {
  const sel = document.getElementById("global-guild-select");
  if (!sel) return;
  const guilds = getAllKnownGuilds();
  if (globalGuildFilter && guilds.length > 0 && !guilds.some((g) => g.guildId === globalGuildFilter)) {
    globalGuildFilter = "";
    try { localStorage.removeItem("dashboard-global-guild"); } catch {}
  }
  sel.innerHTML =
    '<option value="">🌐 全サーバー (' + guilds.length + ')</option>' +
    guilds.map((g) => '<option value="' + esc(g.guildId) + '"' + (g.guildId === globalGuildFilter ? " selected" : "") + '>🏠 ' + esc(g.guildName) + '</option>').join("");
  sel.value = globalGuildFilter;
}

async function onGlobalGuildFilterChange(guildId) {
  globalGuildFilter = (guildId || "").trim();
  unifiedCalData = null;
  try {
    if (globalGuildFilter) localStorage.setItem("dashboard-global-guild", globalGuildFilter);
    else localStorage.removeItem("dashboard-global-guild");
  } catch {}
  if (globalGuildFilter) {
    selectedGuildId = globalGuildFilter;
    bdCalendarGuildFilter = globalGuildFilter;
    await refreshAll();
  } else {
    bdCalendarGuildFilter = "all";
    render();
  }
}

function renderGlobalGuildBanner() {
  if (!globalGuildFilter) return "";
  return '<div class="card row" style="justify-content:space-between;padding:8px 14px;border-left:4px solid var(--accent);margin-bottom:12px">' +
    '<span>🏠 <strong>サーバー絞り込み中:</strong> ' + esc(getGlobalGuildName()) + ' <span class="muted">(' + esc(globalGuildFilter) + ') — 全タブに自動適用中</span></span>' +
    '<button type="button" onclick="onGlobalGuildFilterChange(\\'\\')">✕ 絞り込み解除</button>' +
  '</div>';
}
let playgroundRunning = false;
let playgroundMode = "single";
let playgroundResult = null;
let playgroundCompareResult = null;
let playgroundError = "";
const playgroundDraft = {
  channelId: "",
  model: "",
  modelA: "gemini-2.5-flash",
  modelB: "gemini-2.5-pro",
  presetKey: "",
  thinkingLevel: "",
  customInstruction: "",
  prompt: "",
};
const BUILTIN_PG_TEMPLATES = [
  {
    id: "builtin-persona",
    name: "🎭 ペルソナ口調チェック",
    builtin: true,
    prompt: "自己紹介と、今日のおすすめの過ごし方を 3 行で教えてください。",
    customInstruction: "",
    presetKey: "",
    model: "",
    thinkingLevel: "low",
  },
  {
    id: "builtin-summary",
    name: "📝 要約・箇条書き品質テスト",
    builtin: true,
    prompt: "以下の議事録を「結論」「決定事項」「次のアクション」の3項目に簡潔に整理してください。\\n・来週金曜21時からオンライン懇親会を開催\\n・司会は田中さん、景品予算は3000円\\n・参加フォームは火曜までに配布",
    customInstruction: "",
    presetKey: "",
    model: "",
    thinkingLevel: "medium",
  },
  {
    id: "builtin-code",
    name: "🛠️ コードレビュー試運転",
    builtin: true,
    prompt: "TypeScript で非同期処理のタイムアウト付きリトライ関数を実装する際の注意点と簡潔なサンプルを提示してください。",
    customInstruction: "シニアエンジニアとして簡潔かつ実践的に回答してください。",
    presetKey: "",
    model: "",
    thinkingLevel: "high",
  },
];
function loadPgTemplates() {
  try {
    const raw = localStorage.getItem("dashboard-pg-templates");
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function persistPgTemplates(list) {
  try {
    localStorage.setItem("dashboard-pg-templates", JSON.stringify(list));
  } catch {}
}
let customPgTemplates = loadPgTemplates();
const state = {
  overview: null,
  usage: null,
  pets: null,
  community: null,
  members: null,
  games: null,
  monitors: null,
  tasks: null,
  ai: null,
  guildadmin: null,
  commands: null,
  commandAnalytics: null,
  ops: null,
  logs: null,
  audit: null,
  access: null,
  pushConfig: null,
  reliability: null,
  updates: null,
};
let editingPostedAnnouncementId = "";
let annUploadedImages = [];
let annExtraChannelIds = [];
let composerFormSnapshot = null;
let lastIssuedReadOnlyUrl = "";
let lastIssuedReadOnlyPublicUrl = "";

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const btn = document.getElementById("theme-btn");
  if (btn) btn.textContent = theme === "light" ? "🌙 ダーク" : "☀️ ライト";
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  const next = cur === "light" ? "dark" : "light";
  try { localStorage.setItem("dashboard-theme", next); } catch {}
  applyTheme(next);
}

try {
  const savedTheme = localStorage.getItem("dashboard-theme");
  if (savedTheme === "light" || savedTheme === "dark") applyTheme(savedTheme);
} catch {}

function setNavBadge(id, text, isAlert = false) {
  const el = document.getElementById(id);
  if (!el) return;
  if (!text) { el.style.display = "none"; return; }
  el.style.display = "inline-block";
  el.textContent = text;
  el.className = "nav-badge" + (isAlert ? " alert" : "");
}

function updateSidebarBadges() {
  const openBreakers = (state.overview?.circuitBreakers || []).filter((c) => c.state === "open").length;
  const permWarns = (state.overview?.permissionChecks || []).filter((p) => p.missing.length > 0).length;
  setNavBadge("badge-overview", openBreakers + permWarns > 0 ? String(openBreakers + permWarns) : "", true);
  setNavBadge("badge-logs", state.logs?.errorCount > 0 ? "ERR " + state.logs.errorCount : "", true);
  setNavBadge("badge-pets", state.pets?.active?.length ? String(state.pets.active.length) : "");
  const monTotal = state.monitors
    ? Object.entries(state.monitors)
        .filter(([k]) => k !== "weatherAreas" && k !== "health")
        .reduce((s, [, a]) => s + (Array.isArray(a) ? a.length : 0), 0)
    : 0;
  setNavBadge("badge-monitors", monTotal > 0 ? String(monTotal) : "");
  const taskTotal = state.tasks
    ? state.tasks.reminders.length +
      state.tasks.digests.length +
      (state.tasks.scheduledAnnouncements || []).length +
      state.tasks.mutedChannels.length
    : 0;
  setNavBadge("badge-tasks", taskTotal > 0 ? String(taskTotal) : "");
  const schedCount = (state.tasks?.scheduledAnnouncements || []).length;
  setNavBadge("badge-composer", schedCount > 0 ? "⏰ " + schedCount : "");
  setNavBadge("badge-commands", state.commands?.length ? String(state.commands.length) : "");
  setNavBadge("badge-audit", state.audit?.total ? String(state.audit.total) : "");
  const playingDjCount = (state.guildadmin?.vcMixer?.guilds || []).filter((g) => g.music?.current).length;
  setNavBadge("badge-webdj", playingDjCount > 0 ? "▶ " + playingDjCount : "");
  const activeVcMembers = Number(state.community?.vcStats?.activeMemberCount || 0);
  setNavBadge("badge-vcstats", activeVcMembers > 0 ? "🟢 " + activeVcMembers : "");
}

function withToken(path) {
  if (!token) return path;
  const sep = path.includes("?") ? "&" : "?";
  return path + sep + "token=" + encodeURIComponent(token);
}

function isReadOnlySession() {
  return Boolean(
    state.overview?.auth?.role === "readonly" ||
      state.access?.role === "readonly" ||
      (token && token.startsWith("ro_")),
  );
}

function isSafeReadOnlyButton(btn) {
  if (!btn) return false;
  if (
    btn.classList.contains("card-collapse-btn") ||
    btn.classList.contains("toc-chip") ||
    btn.classList.contains("subtab-btn") ||
    btn.classList.contains("table-csv-btn")
  ) {
    return true;
  }
  const oc = String(btn.getAttribute("onclick") || "");
  if (!oc) return false;
  return /^(showTab|setGuildAdminSubTab|openGuildAdminSubTab|setOverviewSubTab|setUsageSubTab|setCommunitySubTab|setOpsSubTab|onGlobalGuildFilterChange|openUserDetailModal|copyText|jumpTo|setAllVisibleCardsCollapsed|logoutDashboardSession|checkDashboardUpdatesDirect|changeUnifiedCalMonth|jumpUnifiedCalMonth|selectUnifiedCalDate|setUnifiedCalFilter|setArenaScope|loadArenaMonth|render\\(|sugStatusFilter=|schedulePollOnlyOpen=|expandedEventId=|matrixOnlyIncomplete=|actViewMode=|cmdRankScope=|cmdUnusedMode=|logLevel=|playgroundMode=|permMatrixOnlyMissing=|permMatrixKind=|memSugShowResolved=|goldenTimeMode=|liveTailKind=|liveTailPaused=|liveTailAutoScroll=|vcAccessLogLimit=|vcAccessLogFilter=|vcTopUsersLimit=|clearLiveTailDirect|refreshAll\\()/i.test(
    oc.trim(),
  );
}

function applyReadOnlyUiGuard() {
  const isRo = isReadOnlySession();
  if (typeof document !== "undefined" && document.body) {
    document.body.classList.toggle("readonly-mode", isRo);
  }
  const billBtn = document.getElementById("gemini-billing-btn");
  if (billBtn) {
    billBtn.disabled = isRo;
    billBtn.classList.toggle("ro-disabled", isRo);
    if (isRo) billBtn.title = "👁️ 閲覧専用モードのため操作できません";
  }
  if (!isRo) return;
  const appEl = document.getElementById("app");
  if (!appEl) return;
  if (!appEl.querySelector(".ro-banner") && typeof document.createElement === "function") {
    const banner = document.createElement("div");
    banner.className = "ro-banner";
    banner.innerHTML =
      '<span>👁️ <strong>閲覧専用モード</strong> — 閲覧・検索・絞り込みのみ可能です（設定変更・削除・実行は無効化されています）</span>' +
      '<button type="button" onclick="logoutDashboardSession()">🚪 ログアウト</button>';
    appEl.insertBefore(banner, appEl.firstChild);
  }
  for (const btn of Array.from(appEl.querySelectorAll("button"))) {
    if (btn.closest(".ro-banner")) continue;
    if (isSafeReadOnlyButton(btn)) continue;
    btn.disabled = true;
    btn.classList.add("ro-disabled");
    btn.title = "👁️ 閲覧専用モードのため操作できません";
  }
  for (const el of Array.from(appEl.querySelectorAll("input[type='checkbox'], textarea"))) {
    const id = String(el.id || "");
    if (id.includes("search") || id.includes("filter")) continue;
    el.disabled = true;
    el.classList.add("ro-disabled");
  }
}

async function api(path, opts = {}) {
  const method = String(opts.method || "GET").toUpperCase();
  const isMutation = method === "POST" || method === "PATCH" || method === "DELETE";
  if (isMutation && isReadOnlySession() && path !== "/api/auth/logout") {
    showToast("👁️ 閲覧専用モードのため設定変更はできません", "warn");
    throw new Error("閲覧専用モードのため変更操作はできません");
  }
  const btn =
    isMutation && lastClickedButton && Date.now() - lastClickedButtonAt < 1200
      ? lastClickedButton
      : null;
  const startedAt = Date.now();
  if (btn) {
    btn.classList.add("is-loading");
    btn.disabled = true;
  }
  startTopProgress();
  try {
    const res = await fetch(withToken(path), opts);
    if (!res.ok) {
      let detail = "HTTP " + res.status;
      try {
        const errJson = await res.json();
        if (errJson && errJson.error) detail = errJson.error;
      } catch {}
      if (res.status === 403) {
        showToast("👁️ " + detail, "warn");
      }
      throw new Error(detail);
    }
    const data = await res.json();
    if (isMutation) {
      setTimeout(() => {
        if (lastToastAt < startedAt) {
          showToast(method === "DELETE" ? "削除しました" : "保存・反映しました", "ok");
        }
      }, 160);
    }
    return data;
  } finally {
    finishTopProgress();
    if (btn) {
      btn.classList.remove("is-loading");
      btn.disabled = false;
    }
  }
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}

function renderUserLink(userId, label) {
  const uid = String(userId || "").trim();
  const text = label ? String(label) : uid;
  if (!uid) return esc(text);
  return '<button type="button" class="user-link" title="ユーザー詳細プロフィールを表示" onclick="openUserDetailModal(\\'' + esc(uid) + '\\', \\'' + esc(text) + '\\')">' + esc(text) + '</button>';
}

function closeUserDetailModal() {
  document.getElementById("user-detail-backdrop")?.classList.remove("open");
}

function renderUserDetailHtml(d) {
  const s = d.summary || {};
  const u = d.usage || {};
  const g = d.games || {};
  const guildBadges = (d.guilds || []).length > 0
    ? d.guilds.map((x) => '<span class="badge">' + esc(x.guildName) + '</span>').join(" ")
    : '<span class="muted">所属サーバー記録なし</span>';

  const guildRows = (d.guildStats || []).length === 0
    ? '<tr><td colspan="6" class="muted">サーバー別の経済・ランクデータはありません</td></tr>'
    : d.guildStats.map((r) => '<tr>' +
        '<td><strong>' + esc(r.guildName) + '</strong>' + (r.equippedTitle ? '<div class="muted" style="font-size:0.74rem">🏷️ ' + esc(r.equippedTitle) + '</div>' : '') + '</td>' +
        '<td>Lv.' + r.level + ' <span class="muted">(' + esc(r.title) + ')</span></td>' +
        '<td>' + r.xp.toLocaleString() + ' XP<div class="muted" style="font-size:0.74rem">' + r.messages.toLocaleString() + ' msg</div></td>' +
        '<td>' + r.balance.toLocaleString() + ' C<div class="muted" style="font-size:0.74rem">累計 ' + r.totalEarned.toLocaleString() + ' C</div></td>' +
        '<td>' + r.gachaUnique + '/' + r.gachaTotal + ' (' + r.gachaPercent + '%)</td>' +
        '<td>🔥 ' + r.streak + '日</td>' +
      '</tr>').join("");

  const petRows = (d.pets || []).length === 0
    ? '<div class="muted">所属サーバーのペットはいません</div>'
    : '<div class="row">' + d.pets.map((p) =>
        '<div class="ud-kpi" style="min-width:210px;flex:1">' +
          '<div><strong>' + (p.shiny ? '✨ ' : '') + esc(p.name) + '</strong> <span class="muted">(' + esc(p.guildName) + ')</span></div>' +
          '<div class="muted" style="font-size:0.78rem">' + esc(p.speciesLabel) + ' / ' + esc(p.stageTitle) + ' / Lv.' + p.level + '</div>' +
          '<div style="font-size:0.78rem;margin-top:4px">🍙 ' + p.hunger + '% / 😊 ' + p.happiness + '% / 🧼 ' + p.cleanliness + '%' + (p.isSick ? ' <span class="badge err">病気</span>' : '') + '</div>' +
        '</div>'
      ).join("") + '</div>';

  const alertBadges = (u.tokenAlerts || []).length > 0
    ? '<div style="margin-top:6px">' + u.tokenAlerts.map((a) => {
        const cls = a.status === "exceeded" ? "err" : a.status === "warning" ? "warn" : "ok";
        return '<span class="badge ' + cls + '">' + (a.period === "daily" ? "日次" : "月次") + '上限: ' + a.usedTokens.toLocaleString() + ' / ' + a.limitTokens.toLocaleString() + ' tok (' + a.usagePercent + '%)</span>';
      }).join(" ") + '</div>'
    : "";

  const bdayHtml = (d.birthdays || []).length === 0
    ? '<span class="muted">未登録</span>'
    : d.birthdays.map((b) => '<span class="badge">' + esc(b.guildName) + ': ' + b.month + '/' + b.day + (b.repeat === "once" ? " (1回)" : " (毎年)") + (b.note ? " — " + esc(b.note) : "") + '</span>').join(" ");

  const suggestHtml = (d.suggestions || []).length === 0
    ? '<div class="muted">投稿なし</div>'
    : '<table><thead><tr><th>サーバー</th><th>状態</th><th>内容</th><th>評価</th></tr></thead><tbody>' +
      d.suggestions.slice(0, 5).map((x) => '<tr><td>' + esc(x.guildName) + '</td><td><span class="badge">' + esc(x.status) + '</span></td><td>' + esc(x.content.slice(0, 80)) + '</td><td>👍' + x.upvotes + ' / 👎' + x.downvotes + '</td></tr>').join("") +
      '</tbody></table>';

  const quoteHtml = (d.quotes || []).length === 0
    ? '<div class="muted">名言クリップなし</div>'
    : '<table><thead><tr><th>サーバー</th><th>内容</th><th>⭐</th></tr></thead><tbody>' +
      d.quotes.slice(0, 5).map((q) => '<tr><td>' + esc(q.guildName) + '</td><td>' + esc(q.content.slice(0, 90)) + '</td><td>⭐' + q.starCount + '</td></tr>').join("") +
      '</tbody></table>';

  const reminderHtml = (d.reminders || []).length === 0
    ? '<div class="muted">予約中リマインダーなし</div>'
    : '<table><thead><tr><th>通知予定</th><th>内容</th></tr></thead><tbody>' +
      d.reminders.map((r) => '<tr><td>' + new Date(r.remindAt).toLocaleString("ja-JP") + '</td><td>' + esc(r.message) + '</td></tr>').join("") +
      '</tbody></table>';

  const adjHtml = (d.adjustments || []).length === 0
    ? '<div class="muted">手動調整履歴なし</div>'
    : '<table><thead><tr><th>時刻</th><th>サーバー</th><th>変動</th><th>メモ</th></tr></thead><tbody>' +
      d.adjustments.slice(0, 8).map((a) => '<tr><td class="muted">' + new Date(a.ts).toLocaleString("ja-JP") + '</td><td>' + esc(a.guildName) + '</td><td>Coin ' + (a.coinDelta >= 0 ? '+' : '') + a.coinDelta + ' / XP ' + (a.xpDelta >= 0 ? '+' : '') + a.xpDelta + '</td><td>' + esc(a.memo || "-") + '</td></tr>').join("") +
      '</tbody></table>';

  const actHtml = (d.recentActivities || []).length === 0
    ? '<div class="muted">直近のアクティビティ記録なし</div>'
    : '<table><thead><tr><th>時刻</th><th>種別</th><th>場所</th><th>概要</th></tr></thead><tbody>' +
      d.recentActivities.slice(0, 8).map((a) => '<tr><td class="muted">' + new Date(a.ts).toLocaleString("ja-JP") + '</td><td><span class="badge ok">' + esc(a.kind) + '</span></td><td>' + esc(a.guildName) + (a.channelName ? ' / #' + esc(a.channelName) : '') + '</td><td>' + esc(a.summary) + '</td></tr>').join("") +
      '</tbody></table>';

  return (
    '<div class="row" style="justify-content:space-between;margin-bottom:6px">' +
      '<div><strong>' + esc(d.name) + '</strong> <span class="muted">(<code>' + esc(d.userId) + '</code>)</span></div>' +
      '<div class="row">' + guildBadges + '</div>' +
    '</div>' +
    (!d.found ? '<div class="badge warn" style="margin-bottom:8px">このユーザーIDに紐づく永続データは見つかりませんでした</div>' : '') +
    '<div class="ud-kpi-grid">' +
      '<div class="ud-kpi"><div class="muted">最高ランク</div><div class="ud-kpi-val">Lv.' + (s.maxLevel || 0) + '</div><div class="muted" style="font-size:0.74rem">' + esc(s.maxLevelTitle || "-") + '</div></div>' +
      '<div class="ud-kpi"><div class="muted">総所持コイン</div><div class="ud-kpi-val">' + (s.totalCoins || 0).toLocaleString() + ' C</div><div class="muted" style="font-size:0.74rem">累計 ' + (s.totalEarnedCoins || 0).toLocaleString() + ' C</div></div>' +
      '<div class="ud-kpi"><div class="muted">ガチャ図鑑</div><div class="ud-kpi-val">' + (s.gachaUnique || 0) + '/' + (s.gachaTotal || 0) + ' (' + (s.gachaPercent || 0) + '%)</div><div class="muted" style="font-size:0.74rem">UR ' + (s.gachaUrCount || 0) + '/' + (s.gachaUrTotal || 0) + ' / 称号 ' + (s.titleCount || 0) + '</div></div>' +
      '<div class="ud-kpi"><div class="muted">今月 AI 利用</div><div class="ud-kpi-val">' + (u.monthRequests || 0) + ' 回</div><div class="muted" style="font-size:0.74rem">' + (u.monthTotalTokens || 0).toLocaleString() + ' tok (約¥' + (u.monthEstJpy || 0).toLocaleString() + ')</div></div>' +
    '</div>' +
    '<div class="ud-section"><h3>🏆 サーバー別 ランク・コイン・ガチャ</h3>' +
      '<table><thead><tr><th>サーバー</th><th>ランク</th><th>XP / 発言</th><th>コイン</th><th>ガチャ図鑑</th><th>連続</th></tr></thead><tbody>' + guildRows + '</tbody></table>' +
    '</div>' +
    '<div class="ud-section"><h3>📊 API 使用量サマリー</h3>' +
      '<div class="row">' +
        '<span class="badge">今月 (' + esc(u.currentMonth || "-") + '): ' + (u.monthRequests || 0) + '回 / ' + (u.monthTotalTokens || 0).toLocaleString() + ' tok / $' + (u.monthEstUsd || 0) + ' (約¥' + (u.monthEstJpy || 0).toLocaleString() + ')</span>' +
        '<span class="badge">累計: ' + (u.allTimeRequests || 0) + '回 / ' + (u.allTimeTotalTokens || 0).toLocaleString() + ' tok / $' + (u.allTimeEstUsd || 0) + ' (約¥' + (u.allTimeEstJpy || 0).toLocaleString() + ')</span>' +
      '</div>' +
      alertBadges +
    '</div>' +
    '<div class="ud-section"><h3>🎮 ゲーム戦績・🎂 誕生日</h3>' +
      '<div class="row" style="margin-bottom:6px">' +
        '<span class="badge">大喜利: ' + (g.ogiriPlays || 0) + '回 / ' + (g.ogiriWins || 0) + '勝 (最高 ' + (g.ogiriBestScore || 0) + '点)</span>' +
        '<span class="badge">ランキング: ' + (g.rankingPlays || 0) + '回 / ' + (g.rankingWins || 0) + '勝 (累計 ' + (g.rankingBestPoints || 0) + 'pt)</span>' +
        '<span class="badge">シンクロ: ' + (g.synchroPlays || 0) + '回 / 一致 ' + (g.synchroMatches || 0) + '回</span>' +
      '</div>' +
      '<div><strong>🎂 誕生日:</strong> ' + bdayHtml + '</div>' +
    '</div>' +
    '<div class="ud-section"><h3>🐾 所属サーバーのペット</h3>' + petRows + '</div>' +
    '<div class="ud-section"><h3>💡 意見箱（' + (d.suggestions || []).length + '件）</h3>' + suggestHtml + '</div>' +
    '<div class="ud-section"><h3>💬 名言クリップ（' + (d.quotes || []).length + '件）</h3>' + quoteHtml + '</div>' +
    '<div class="ud-section"><h3>⏰ 予約中リマインダー（' + (d.reminders || []).length + '件）</h3>' + reminderHtml + '</div>' +
    '<div class="ud-section"><h3>🛠️ 手動調整履歴・📜 直近アクティビティ</h3>' + adjHtml + '<div style="margin-top:8px">' + actHtml + '</div></div>'
  );
}

async function openUserDetailModal(userId, fallbackName) {
  const uid = String(userId || "").trim();
  if (!uid) return;
  const bd = document.getElementById("user-detail-backdrop");
  const titleEl = document.getElementById("user-detail-title");
  const bodyEl = document.getElementById("user-detail-body");
  if (!bd || !titleEl || !bodyEl) return;
  titleEl.textContent = "👤 ユーザー詳細: " + (fallbackName || uid);
  bodyEl.innerHTML = '<div class="muted">読み込み中...</div>';
  bd.classList.add("open");
  try {
    const data = await api("/api/users/" + encodeURIComponent(uid) + "/detail");
    titleEl.textContent = "👤 ユーザー詳細: " + (data.name || fallbackName || uid);
    bodyEl.innerHTML = renderUserDetailHtml(data);
    enhanceTables(bodyEl);
    enhanceEmptyStates(bodyEl);
    enhanceCopyableCode(bodyEl);
  } catch (e) {
    bodyEl.innerHTML = '<div class="badge err">取得に失敗しました: ' + esc(e.message || String(e)) + '</div>';
  }
}

function getChannelLabel(channelId) {
  const list = state.overview?.textChannels || [];
  const found = list.find((c) => c.id === channelId);
  if (found) return found.guildName + " / #" + found.name;
  const vList = state.overview?.voiceChannels || [];
  const vFound = vList.find((c) => c.id === channelId);
  if (vFound) return vFound.guildName + " / 🔊 " + vFound.name;
  return channelId;
}

function formatChannelDisplay(channelId) {
  const label = getChannelLabel(channelId);
  if (label === channelId) return '<code>' + esc(channelId) + '</code>';
  return esc(label) + ' <span class="muted">(<code>' + esc(channelId) + '</code>)</span>';
}

function buildChannelPicker(id, placeholder, selectedId = "") {
  const rawList = state.overview?.textChannels || [];
  const list = globalGuildFilter ? rawList.filter((c) => c.guildId === globalGuildFilter) : rawList;
  if (list.length === 0) {
    return '<input id="' + id + '" value="' + esc(selectedId) + '" placeholder="' + esc(placeholder || "チャンネルID") + '" />';
  }
  const opts = ['<option value="">チャンネルを選択...</option>']
    .concat(list.map((c) => '<option value="' + esc(c.id) + '"' + (c.id === selectedId ? " selected" : "") + '>' + esc(c.guildName) + ' / #' + esc(c.name) + '</option>'))
    .join("");
  return '<select id="' + id + '" style="min-width:220px">' + opts + '</select>';
}

function getRoleLabel(roleId) {
  if (!roleId) return "なし";
  const list = state.overview?.roles || [];
  const found = list.find((r) => r.id === roleId);
  return found ? "@" + found.name + " (" + found.guildName + ")" : "<@&" + roleId + ">";
}

function buildRolePicker(id, selectedId = "") {
  const rawList = state.overview?.roles || [];
  const list = globalGuildFilter ? rawList.filter((r) => r.guildId === globalGuildFilter) : rawList;
  if (list.length === 0) {
    return '<input id="' + id + '" value="' + esc(selectedId) + '" placeholder="通知ロールID (任意)" style="width:165px" />';
  }
  const opts = ['<option value="">通知ロール: なし</option>']
    .concat(list.map((r) => '<option value="' + esc(r.id) + '"' + (r.id === selectedId ? " selected" : "") + '>' + esc(r.guildName) + ' / @' + esc(r.name) + '</option>'))
    .join("");
  return '<select id="' + id + '" style="min-width:190px">' + opts + '</select>';
}

let topProgressCount = 0;
let topProgressResetTimer = null;
function startTopProgress() {
  topProgressCount++;
  const bar = typeof document !== "undefined" ? document.getElementById("top-progress-bar") : null;
  if (!bar || !bar.classList) return;
  if (topProgressResetTimer) {
    clearTimeout(topProgressResetTimer);
    topProgressResetTimer = null;
  }
  bar.classList.remove("done");
  bar.classList.add("loading");
}
function finishTopProgress() {
  topProgressCount = Math.max(0, topProgressCount - 1);
  if (topProgressCount > 0) return;
  const bar = typeof document !== "undefined" ? document.getElementById("top-progress-bar") : null;
  if (!bar || !bar.classList) return;
  bar.classList.remove("loading");
  bar.classList.add("done");
  topProgressResetTimer = setTimeout(() => {
    bar.classList.remove("done");
    topProgressResetTimer = null;
  }, 300);
}
const prevKpiValues = new Map();
const prevCountupNumbers = new Map();
function highlightChangedKpis() {
  const appEl = typeof document !== "undefined" ? document.getElementById("app") : null;
  if (!appEl) return;
  const kpis = Array.from(appEl.querySelectorAll(".kpi"));
  kpis.forEach((el, idx) => {
    const label = (el.previousElementSibling?.textContent || "").trim();
    const key = activeTab + "::" + idx + "::" + label;
    const val = (el.textContent || "").trim();
    const prev = prevKpiValues.get(key);
    if (prev !== undefined && prev !== val && el.classList) {
      el.classList.add("kpi-changed");
    }
    prevKpiValues.set(key, val);
  });
}
function animateKpiCountups() {
  if (typeof requestAnimationFrame !== "function" || typeof document === "undefined") return;
  const appEl = document.getElementById("app");
  if (!appEl) return;
  const nodes = Array.from(appEl.querySelectorAll("[data-countup]"));
  nodes.forEach((el, idx) => {
    const target = Number(el.getAttribute("data-countup"));
    if (!Number.isFinite(target)) return;
    const prefix = el.getAttribute("data-prefix") || "";
    const suffix = el.getAttribute("data-suffix") || "";
    const decimals = Number(el.getAttribute("data-decimals") || "0") || 0;
    const key = activeTab + "::cu::" + idx + "::" + prefix + suffix;
    const prev = prevCountupNumbers.get(key);
    prevCountupNumbers.set(key, target);
    if (prev === target) return;
    const startVal = prev !== undefined ? prev : 0;
    const duration = 420;
    const startTs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const fmt = (v) => {
      const fixed = decimals > 0 ? Number(v.toFixed(decimals)) : Math.round(v);
      return prefix + fixed.toLocaleString("ja-JP", decimals > 0 ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : undefined) + suffix;
    };
    const tick = (now) => {
      const t = Math.min(1, Math.max(0, ((now || Date.now()) - startTs) / duration));
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = fmt(startVal + (target - startVal) * eased);
      if (t < 1) requestAnimationFrame(tick);
      else el.textContent = fmt(target);
    };
    requestAnimationFrame(tick);
  });
}
const OVERVIEW_WIDGETS_KEY = "dashboard-overview-widgets";
const OVERVIEW_WIDGET_DEFS = [
  { key: "hero", label: "🚀 ライブヒーロー" },
  { key: "health", label: "🩺 ヘルススコア" },
  { key: "billing", label: "💳 課金コントロール" },
  { key: "kpi", label: "📊 主要 KPI" },
  { key: "resources", label: "📈 リソース推移" },
  { key: "breakers", label: "🔌 ブレーカー" },
  { key: "timeline", label: "⚡ タイムライン" },
  { key: "schedulers", label: "⏱️ スケジューラー" },
];
let overviewWidgetPrefs = (() => {
  try {
    const raw = localStorage.getItem(OVERVIEW_WIDGETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {}
  return {};
})();
function isOverviewWidgetVisible(key) {
  return overviewWidgetPrefs[key] !== false;
}
function toggleOverviewWidget(key, visible) {
  overviewWidgetPrefs[key] = Boolean(visible);
  try { localStorage.setItem(OVERVIEW_WIDGETS_KEY, JSON.stringify(overviewWidgetPrefs)); } catch {}
  if (activeTab === "overview") render();
}

const ALERT_PREFS_KEY = "dashboard-alert-prefs";
const ALERT_PREF_DEFS = [
  { key: "soundCritical", label: "🔊 重大アラートで警告音" },
  { key: "notifyBudget", label: "🔔 予算超過を通知" },
  { key: "notifyBreaker", label: "🔔 ブレーカーOpenを通知" },
  { key: "notifyError", label: "🔔 ERROR増加を通知" },
];
let alertPrefs = (() => {
  try {
    const raw = localStorage.getItem(ALERT_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {}
  return { soundCritical: false, notifyBudget: false, notifyBreaker: false, notifyError: false };
})();
const alreadyNotifiedAlertKeys = new Set();
function toggleAlertPref(key, checked) {
  alertPrefs[key] = Boolean(checked);
  try { localStorage.setItem(ALERT_PREFS_KEY, JSON.stringify(alertPrefs)); } catch {}
  if (checked && key.startsWith("notify") && typeof Notification !== "undefined" && Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
  }
}
function notifyAlertByPrefs(alerts) {
  if (!Array.isArray(alerts) || alerts.length === 0) return;
  let shouldBeep = false;
  for (const a of alerts) {
    if (!a || !a.key || alreadyNotifiedAlertKeys.has(a.key)) continue;
    alreadyNotifiedAlertKeys.add(a.key);
    if (a.level === "critical" && alertPrefs.soundCritical) shouldBeep = true;
    const wantNotify =
      (a.key.startsWith("budget-") && alertPrefs.notifyBudget) ||
      (a.key.startsWith("cb-open-") && alertPrefs.notifyBreaker) ||
      (a.key.startsWith("log-errors-") && alertPrefs.notifyError);
    if (wantNotify && typeof Notification !== "undefined" && Notification.permission === "granted") {
      try { new Notification(a.title, { body: a.detail || "" }); } catch {}
    }
  }
  if (shouldBeep && typeof playErrorBeep === "function") {
    try { playErrorBeep(); } catch {}
  }
}

function renderSettingsModalDynamic() {
  const wBox = document.getElementById("settings-widgets-box");
  if (wBox) {
    wBox.innerHTML = OVERVIEW_WIDGET_DEFS.map((w) =>
      '<label><input type="checkbox" ' + (isOverviewWidgetVisible(w.key) ? "checked" : "") + ' onchange="toggleOverviewWidget(\\'' + w.key + '\\', this.checked)" /><span>' + esc(w.label) + '</span></label>'
    ).join("");
  }
  const aBox = document.getElementById("settings-alerts-box");
  if (aBox) {
    aBox.innerHTML = ALERT_PREF_DEFS.map((p) =>
      '<label><input type="checkbox" ' + (alertPrefs[p.key] ? "checked" : "") + ' onchange="toggleAlertPref(\\'' + p.key + '\\', this.checked)" /><span>' + esc(p.label) + '</span></label>'
    ).join("");
  }
}

function updateHeaderHud() {
  const hud = document.getElementById("header-hud-pill");
  const o = state.overview;
  if (!hud || !o) return;
  const ping = o.client?.pingMs ?? 0;
  const rss = o.memoryMb?.rss ?? 0;
  const dot = ping > 300 ? "🟠" : "🟢";
  hud.textContent = dot + " " + ping + "ms · 🧠 " + rss + "MB";
}

function jumpToOverviewResources() {
  if (overviewSubTab !== "monitor" && overviewSubTab !== "all") {
    overviewSubTab = "monitor";
    try { localStorage.setItem("dashboard-overview-subtab", "monitor"); } catch {}
  }
  if (activeTab !== "overview") showTab("overview");
  else render();
  setTimeout(() => {
    document.getElementById("ov-resources-card")?.scrollIntoView({ behavior: "smooth" });
  }, 40);
}

function buildMonthlyReportMarkdown() {
  const o = state.overview || {};
  const u = state.usage || {};
  const an = state.commandAnalytics || {};
  const hs = typeof calcBotHealthScore === "function" ? calcBotHealthScore(o) : { score: 100, grade: { label: "良好" } };
  const month = u.monthKey || new Date().toISOString().slice(0, 7);
  const bt = String.fromCharCode(96);
  const topModels = (u.models || []).slice(0, 5).map((m) => "- " + bt + m.model + bt + ": " + m.requests + "回 / " + m.totalTokens.toLocaleString() + " tok / ¥" + m.costJpy.toLocaleString());
  const topCmds = (an.ranking || []).slice(0, 5).map((r, i) => (i + 1) + ". " + bt + r.feature + bt + " — " + r.count.toLocaleString() + "回 (" + r.sharePercent + "%)");
  return [
    "# 🤖 Sonido Bot 月次運用レポート (" + month + ")",
    "",
    "- 出力日時: " + new Date().toLocaleString("ja-JP"),
    "- Bot: " + (o.client?.botTag || "Sonido Bot") + " (" + (o.client?.guilds ?? 0) + " サーバー / Ping " + (o.client?.pingMs ?? 0) + "ms)",
    "- 総合ヘルススコア: **" + hs.score + " / 100** (" + (hs.grade?.label || "") + ")",
    "- メモリ (RSS / Heap): " + (o.memoryMb?.rss ?? 0) + " MB / " + (o.memoryMb?.heapUsed ?? 0) + " MB",
    "",
    "## 📊 API 使用量サマリー (" + month + ")",
    "- 総リクエスト数: **" + (u.total?.requests ?? 0).toLocaleString() + " 回**",
    "- 総トークン数: **" + (u.total?.totalTokens ?? 0).toLocaleString() + " tok**",
    "- 概算コスト: **¥" + (u.costJpy ?? 0).toLocaleString() + "** ($" + Number(u.costUsd || 0).toFixed(4) + ")" + (u.budgetJpy ? " / 予算 ¥" + u.budgetJpy.toLocaleString() + " (" + u.budgetPercent + "%)" : ""),
    "",
    "### モデル別内訳",
    ...(topModels.length > 0 ? topModels : ["- データなし"]),
    "",
    "## 🏆 人気コマンド Top 5 (直近30日)",
    ...(topCmds.length > 0 ? topCmds : ["- データなし"]),
    "",
  ].join("\\n");
}

function exportMonthlyReportMarkdown(mode) {
  const md = buildMonthlyReportMarkdown();
  if (mode === "copy") {
    copyTextWithToast(md);
    return;
  }
  if (typeof Blob === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    copyTextWithToast(md);
    return;
  }
  const month = state.usage?.monthKey || new Date().toISOString().slice(0, 7);
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "bot-report-" + month + ".md";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { try { a.remove(); URL.revokeObjectURL(url); } catch {} }, 100);
  showToast("📄 月次レポート (" + month + ".md) をダウンロードしました", "ok");
}

async function saveEphemeralAutoDelete(seconds) {
  const sec = Number(seconds);
  await api("/api/ops/ephemeral", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seconds: Number.isFinite(sec) ? sec : 0 }),
  });
  await refreshAll();
}

function openSettingsModal() {
  renderSettingsModalDynamic();
  document.getElementById("settings-backdrop")?.classList.add("open");
}
function closeSettingsModal() {
  document.getElementById("settings-backdrop")?.classList.remove("open");
}
function resetDashboardUiPrefs() {
  try {
    localStorage.removeItem("dashboard-theme");
    localStorage.removeItem("dashboard-accent");
    localStorage.removeItem("dashboard-density");
    localStorage.removeItem("dashboard-sidebar-mini");
    localStorage.removeItem("dashboard-collapsed-cards");
    localStorage.removeItem("dashboard-guildadmin-subtab");
    localStorage.removeItem(OVERVIEW_WIDGETS_KEY);
    localStorage.removeItem(ALERT_PREFS_KEY);
  } catch {}
  collapsedCardsMap = {};
  guildAdminSubTab = "settings";
  overviewWidgetPrefs = {};
  alertPrefs = { soundCritical: false, notifyBudget: false, notifyBreaker: false, notifyError: false };
  applyTheme("dark");
  applyAccentTheme("ocean");
  applyDensity("normal");
  applySidebarMini(false);
  closeSettingsModal();
  render();
  showToast("ダッシュボードの UI 設定を初期化しました", "ok");
}
function openShortcutsModal() {
  document.getElementById("shortcuts-backdrop")?.classList.add("open");
}

function closeShortcutsModal() {
  document.getElementById("shortcuts-backdrop")?.classList.remove("open");
}

const RECENT_TABS_KEY = "dashboard-recent-tabs";
let recentTabs = (() => {
  try {
    const raw = localStorage.getItem(RECENT_TABS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
})();
function recordRecentTab(tab) {
  if (!tab) return;
  recentTabs = [tab].concat(recentTabs.filter((x) => x !== tab)).slice(0, 5);
  try { localStorage.setItem(RECENT_TABS_KEY, JSON.stringify(recentTabs)); } catch {}
}

function showTab(tab) {
  activeTab = tab;
  recordRecentTab(tab);
  closeDrawer();
  document.querySelectorAll("nav button").forEach((b) => b.classList.remove("active"));
  const activeNavBtn = document.getElementById("tab-" + tab);
  activeNavBtn?.classList.add("active");
  const mobileTitleEl = document.getElementById("mobile-page-title");
  if (mobileTitleEl && activeNavBtn) {
    const labelSpan = activeNavBtn.querySelector("span");
    const txt = (labelSpan ? labelSpan.textContent : activeNavBtn.textContent) || "";
    if (txt.trim()) mobileTitleEl.textContent = txt.trim();
  }
  document.querySelectorAll("#mobile-tabbar button").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-mtab") === tab);
  });
  render();
  if (typeof window !== "undefined" && typeof window.scrollTo === "function" && window.innerWidth <= 900) {
    window.scrollTo(0, 0);
  }
  const appEl = document.getElementById("app");
  if (appEl && appEl.classList) {
    appEl.classList.remove("tab-enter");
    void appEl.offsetWidth;
    appEl.classList.add("tab-enter");
  }
}

async function refreshLogs() {
  const params = new URLSearchParams({ level: logLevel, lines: String(logLines) });
  if (logDate) params.set("date", logDate);
  state.logs = await api("/api/logs?" + params.toString());
  if (activeTab === "logs") render();
}

const TAB_REFRESH_KEYS = {
  overview: ["overview", "usage", "ops", "reliability"],
  usage: ["overview", "usage"],
  pets: ["overview", "pets"],
  community: ["overview", "community"],
  members: ["overview", "community", "members"],
  vcstats: ["overview", "community"],
  games: ["overview", "games"],
  gallery: ["overview", "gallery"],
  webdj: ["overview", "guildadmin"],
  monitors: ["overview", "monitors"],
  composer: ["overview", "tasks"],
  tasks: ["overview", "tasks"],
  smarthome: ["overview", "smarthome"],
  ai: ["overview", "ai"],
  playground: ["overview", "ai"],
  guildsettings: ["overview", "guildadmin"],
  guildadmin: ["overview", "guildadmin"],
  commands: ["overview", "commands", "commandAnalytics"],
  ops: ["overview", "ops", "access", "pushConfig", "reliability"],
  audit: ["overview", "audit"],
  logs: ["overview", "logs"],
};

async function refreshAll(forceFull) {
  try {
    const qMonth = selectedMonth ? "?month=" + encodeURIComponent(selectedMonth) : "";
    const commParams = new URLSearchParams();
    if (selectedGuildId) commParams.set("guildId", selectedGuildId);
    if (selectedVcMonth) commParams.set("vcMonth", selectedVcMonth);
    const qGuild = commParams.toString() ? "?" + commParams.toString() : "";
    const logParams = new URLSearchParams({ level: logLevel, lines: String(logLines) });
    if (logDate) logParams.set("date", logDate);

    const memberParams = new URLSearchParams();
    if (memberQuery) memberParams.set("q", memberQuery);
    if (selectedGuildId) memberParams.set("guildId", selectedGuildId);
    const qMember = memberParams.toString() ? "?" + memberParams.toString() : "";

    const isInitialLoad = !state.overview;
    const needKeys = isInitialLoad || forceFull === true
      ? null
      : new Set(TAB_REFRESH_KEYS[activeTab] || ["overview"]);
    const need = (k) => !needKeys || needKeys.has(k);

    const galleryParams = new URLSearchParams();
    const gGid = galleryGuildId || globalGuildFilter || "";
    if (gGid) galleryParams.set("guildId", gGid);
    if (galleryQuery.trim()) galleryParams.set("q", galleryQuery.trim());
    if (galleryCategory && galleryCategory !== "all") galleryParams.set("category", galleryCategory);
    if (galleryTag) galleryParams.set("tag", galleryTag);
    const qGallery = galleryParams.toString() ? "?" + galleryParams.toString() : "";

    const [overview, usage, pets, community, members, games, gallery, smarthome, monitors, tasks, ai, guildadmin, commands, commandAnalytics, ops, logs, audit, access, pushConfig, reliability] = await Promise.all([
      need("overview") ? api("/api/overview") : Promise.resolve(state.overview),
      need("usage") ? api("/api/usage" + qMonth) : Promise.resolve(state.usage),
      need("pets") ? api("/api/pets") : Promise.resolve(state.pets),
      need("community") ? api("/api/community" + qGuild) : Promise.resolve(state.community),
      need("members") ? api("/api/community/members" + qMember) : Promise.resolve(state.members),
      need("games") ? api("/api/games") : Promise.resolve(state.games),
      need("gallery") ? api("/api/gallery" + qGallery).catch(() => null) : Promise.resolve(state.gallery),
      need("smarthome") ? api("/api/smarthome" + (globalGuildFilter ? "?guildId=" + encodeURIComponent(globalGuildFilter) : "")).catch(() => null) : Promise.resolve(state.smarthome),
      need("monitors") ? api("/api/monitors") : Promise.resolve(state.monitors),
      need("tasks") ? api("/api/tasks") : Promise.resolve(state.tasks),
      need("ai") ? api("/api/ai-settings") : Promise.resolve(state.ai),
      need("guildadmin") ? api("/api/guild-admin") : Promise.resolve(state.guildadmin),
      need("commands") ? api("/api/commands") : Promise.resolve(state.commands),
      need("commandAnalytics") ? api("/api/commands/analytics") : Promise.resolve(state.commandAnalytics),
      need("ops") ? api("/api/ops") : Promise.resolve(state.ops),
      need("logs") ? api("/api/logs?" + logParams.toString()) : Promise.resolve(state.logs),
      need("audit") ? api("/api/audit-log") : Promise.resolve(state.audit),
      need("access") ? api("/api/auth/access").catch(() => null) : Promise.resolve(state.access),
      need("pushConfig") ? api("/api/push/config").catch(() => null) : Promise.resolve(state.pushConfig),
      need("reliability") ? api("/api/ops/reliability").catch(() => null) : Promise.resolve(state.reliability),
    ]);
    state.overview = overview;
    state.usage = usage;
    state.access = access;
    state.pushConfig = pushConfig;
    state.reliability = reliability;
    if (!state.updates) {
      api("/api/ops/updates").then((u) => { state.updates = u; if (activeTab === "ops") render(); }).catch(() => {});
    }
    if (typeof document !== "undefined" && document.body) {
      const isRo = (overview?.auth?.role || access?.role) === "readonly";
      document.body.classList.toggle("readonly-mode", isRo);
    }
    state.pets = pets;
    state.community = community;
    state.members = members;
    state.games = games;
    if (gallery) state.gallery = gallery;
    if (smarthome) state.smarthome = smarthome;
    state.monitors = monitors;
    state.tasks = tasks;
    state.ai = ai;
    state.guildadmin = guildadmin;
    if (need("guildadmin")) {
      guildAdminFetchedAt = Date.now();
      vcMusicEndedSyncTrackId = "";
      if (unifiedCalMonth && guildadmin?.unifiedCalendar?.month !== unifiedCalMonth) {
        const uqs = "month=" + encodeURIComponent(unifiedCalMonth) +
          (globalGuildFilter ? "&guildId=" + encodeURIComponent(globalGuildFilter) : "");
        api("/api/guild-admin/unified-calendar?" + uqs)
          .then((uc) => {
            unifiedCalData = uc;
            if (activeTab === "guildadmin") render();
          })
          .catch(() => {});
      } else if (guildadmin?.unifiedCalendar) {
        unifiedCalData = guildadmin.unifiedCalendar;
      }
    }
    state.commands = commands;
    state.commandAnalytics = commandAnalytics;
    state.ops = ops;
    state.logs = logs;
    state.audit = audit;
    updateSidebarBadges();
    updateHeaderBillingButton();
    updateHeaderHud();
    updateAlertBell();
    syncGlobalGuildSelect();
    if (globalGuildFilter) {
      selectedGuildId = globalGuildFilter;
      bdCalendarGuildFilter = globalGuildFilter;
    } else if (!selectedGuildId && community.selectedGuildId) {
      selectedGuildId = community.selectedGuildId;
    }
    gifCacheBust = Date.now();
    document.getElementById("status-line").textContent =
      "最終更新: " + new Date().toLocaleTimeString() + " / PID " + overview.pid;
    render();
  } catch (e) {
    document.getElementById("status-line").textContent = "取得エラー: " + e.message;
  }
}

async function resetBreaker(key) {
  await api("/api/circuit-breaker/reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(key ? { key } : {}),
  });
  await refreshAll();
}

async function saveBudget() {
  const val = Number(document.getElementById("budget-input").value);
  await api("/api/usage/budget", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ monthlyBudgetJpy: val > 0 ? val : null }),
  });
  await refreshAll();
}

async function saveUsageNotifyDirect() {
  const targetType = document.getElementById("un-target-type")?.value || "channel";
  const targetId = targetType === "dm"
    ? (document.getElementById("un-dm-id")?.value.trim() || "")
    : (document.getElementById("un-ch-id")?.value.trim() || "");
  const frequency = document.getElementById("un-freq")?.value || "monthly";
  const time = document.getElementById("un-time")?.value.trim() || "09:00";
  const skipIfEmpty = Boolean(document.getElementById("un-skip-empty")?.checked);
  if (!targetId) {
    alert(targetType === "dm" ? "DM 送信先のユーザーIDを入力してください" : "通知先チャンネルを選択してください");
    return;
  }
  try {
    await api("/api/usage/notifies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetType, targetId, frequency, time, skipIfEmpty }),
    });
    await refreshAll();
  } catch (err) {
    alert("定期通知の保存に失敗しました: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function toggleUsageNotifySkipDirect(id) {
  const list = state.usage?.usageNotifies || [];
  const item = list.find((n) => n.id === id);
  if (!item) return;
  await api("/api/usage/notifies", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: item.id,
      targetType: item.targetType,
      targetId: item.targetId,
      frequency: item.frequency,
      time: item.time,
      skipIfEmpty: !item.skipIfEmpty,
    }),
  });
  await refreshAll();
}

async function testUsageNotifyDirect(id) {
  try {
    const res = await api("/api/usage/notifies/" + encodeURIComponent(id) + "/test", {
      method: "POST",
    });
    alert(res.outcome === "skipped" ? "ℹ️ 利用0件のためスキップされました" : "✅ テスト使用量レポートを送信しました！");
  } catch (err) {
    alert("テスト送信に失敗しました: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function removeUsageNotifyDirect(id) {
  if (!(await showConfirmDialog("この使用量定期通知を削除しますか？", { title: "🗑️ 使用量定期通知の削除", okLabel: "削除する" }))) return;
  const prev = (state.usage?.notifies || []).find((x) => x.id === id);
  await api("/api/usage/notifies/" + encodeURIComponent(id), {
    method: "DELETE",
  });
  await refreshAll();
  if (prev) {
    showToast("🗑️ 使用量定期通知を削除しました", "ok", {
      onUndo: async () => {
        await api("/api/usage/notifies", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetType: prev.targetType,
            targetId: prev.targetId,
            frequency: prev.frequency,
            hour: prev.hour,
            dayOfWeek: prev.dayOfWeek,
            dayOfMonth: prev.dayOfMonth,
            guildId: prev.guildId,
          }),
        });
        await refreshAll();
        showToast("↩️ 使用量定期通知を元に戻しました", "ok");
      },
    });
  }
}

async function saveUsageTokenAlertDirect() {
  const scope = document.getElementById("ta-scope")?.value || "guild";
  const targetId = scope === "guild"
    ? (document.getElementById("ta-guild-id")?.value.trim() || "")
    : (document.getElementById("ta-user-id")?.value.trim() || "");
  const targetLabel = scope === "user"
    ? (document.getElementById("ta-user-label")?.value.trim() || "")
    : "";
  const period = document.getElementById("ta-period")?.value || "daily";
  const maxTokens = Number(document.getElementById("ta-max-tokens")?.value);
  if (!targetId) {
    alert(scope === "guild" ? "対象サーバーを選択してください" : "対象ユーザーIDを入力してください");
    return;
  }
  if (!Number.isFinite(maxTokens) || maxTokens < 1000) {
    alert("上限トークン数は 1,000 以上で指定してください");
    return;
  }
  try {
    await api("/api/usage/token-alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope,
        targetId,
        ...(targetLabel ? { targetLabel } : {}),
        period,
        maxTokens: Math.round(maxTokens),
      }),
    });
    await refreshAll();
  } catch (err) {
    alert("トークン上限アラートの保存に失敗しました: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function removeUsageTokenAlertDirect(id) {
  if (!(await showConfirmDialog("このトークン上限アラートを削除しますか？", { title: "🗑️ トークン上限アラートの削除", okLabel: "削除する" }))) return;
  const prev = (state.usage?.tokenAlerts || []).find((x) => x.id === id);
  await api("/api/usage/token-alerts/" + encodeURIComponent(id), {
    method: "DELETE",
  });
  await refreshAll();
  if (prev) {
    showToast("🗑️ トークン上限アラートを削除しました", "ok", {
      onUndo: async () => {
        await api("/api/usage/token-alerts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scope: prev.scope,
            targetId: prev.targetId,
            targetLabel: prev.targetLabel,
            period: prev.period,
            maxTokens: prev.maxTokens,
          }),
        });
        await refreshAll();
        showToast("↩️ トークン上限アラートを元に戻しました", "ok");
      },
    });
  }
}

async function deleteTempVcDirect(channelId, label) {
  if (!(await showConfirmDialog("一時 VC「" + (label || channelId) + "」を削除しますか？", { title: "🗑️ TempVC 削除", okLabel: "削除する" }))) return;
  try {
    await api("/api/guild-admin/tempvcs/" + encodeURIComponent(channelId), {
      method: "DELETE",
    });
    await refreshAll();
  } catch (err) {
    alert("TempVC 削除エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function cleanupEmptyTempVcsDirect() {
  if (!(await showConfirmDialog("空室・存在しない一時 VC をすべて一括クリーンアップしますか？", { title: "🧹 TempVC 一括クリーンアップ", okLabel: "クリーンアップ" }))) return;
  try {
    const res = await api("/api/guild-admin/tempvcs/cleanup", {
      method: "POST",
    });
    alert(
      "🧹 TempVC クリーンアップ完了\\n" +
      "・対象: " + (res.checked || 0) + "件\\n" +
      "・空室削除: " + (res.deleted || 0) + "件\\n" +
      "・消滅済み解除: " + (res.removedStale || 0) + "件\\n" +
      "・通話中スキップ: " + (res.skippedActive || 0) + "件",
    );
    await refreshAll();
  } catch (err) {
    alert("TempVC クリーンアップエラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function createReadOnlyTokenDirect() {
  const label = document.getElementById("ro-token-label")?.value?.trim() || "メンバー閲覧用";
  const daysRaw = document.getElementById("ro-token-days")?.value?.trim() || "";
  const expiresInDays = daysRaw ? Number(daysRaw) : undefined;
  try {
    const res = await api("/api/auth/readonly-tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label, expiresInDays }),
    });
    const shareUrl = location.origin + "/?token=" + encodeURIComponent(res.token);
    const tsHttps = state.ops?.networkAccess?.tailscaleHttpsUrl || "";
    lastIssuedReadOnlyUrl = shareUrl;
    lastIssuedReadOnlyPublicUrl =
      tsHttps && tsHttps !== location.origin
        ? tsHttps + "/?token=" + encodeURIComponent(res.token)
        : "";
    const lblEl = document.getElementById("ro-token-label");
    if (lblEl) lblEl.value = "";
    showToast("🔐 閲覧専用トークンを発行しました（共有 URL をコピーできます）", "ok");
    await refreshAll();
  } catch (err) {
    showToast("トークン発行エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function revokeReadOnlyTokenDirect(id, label) {
  if (!(await showConfirmDialog("閲覧専用トークン「" + (label || id) + "」を失効させますか？\\nこのトークンで接続中のセッションも切断されます。", { title: "🔐 トークン失効", okLabel: "失効する" }))) return;
  await api("/api/auth/readonly-tokens/" + encodeURIComponent(id), { method: "DELETE" });
  showToast("🔐 閲覧専用トークンを失効しました", "ok");
  await refreshAll();
}

async function revokeSessionDirect(id, label) {
  if (!(await showConfirmDialog("セッション「" + (label || id) + "」を強制ログアウトしますか？", { title: "🚪 セッション強制切断", okLabel: "ログアウトさせる" }))) return;
  await api("/api/auth/sessions/" + encodeURIComponent(id), { method: "DELETE" });
  showToast("🚪 セッションを強制切断しました", "ok");
  await refreshAll();
}

async function logoutDashboardSession() {
  if (!(await showConfirmDialog("この端末のダッシュボードセッションからログアウトしますか？", { title: "🚪 ログアウト", okLabel: "ログアウト" }))) return;
  await api("/api/auth/logout", { method: "POST" });
  location.href = "/";
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const out = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) out[i] = rawData.charCodeAt(i);
  return out;
}

async function enableWebPushThisDevice() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    showToast("このブラウザ／接続環境は Web Push に対応していません（HTTPS / PWA で開いてください）", "warn");
    return;
  }
  const vapidKey = state.pushConfig?.vapidPublicKey;
  if (!vapidKey) {
    showToast("VAPID 公開鍵が取得できませんでした", "err");
    return;
  }
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      showToast("通知の許可が得られませんでした", "warn");
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
    }
    const json = sub.toJSON();
    await api("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
    });
    showToast("📲 この端末を PWA Web Push 通知に登録しました！", "ok");
    await refreshAll();
  } catch (err) {
    showToast("Web Push 登録エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function disableWebPushThisDevice() {
  try {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        await api("/api/push/unsubscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
        });
      }
    }
    showToast("🔕 この端末の Web Push 通知を解除しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("Web Push 解除エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function removeWebPushSubById(id) {
  await api("/api/push/unsubscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  showToast("🔕 端末のプッシュ登録を削除しました", "ok");
  await refreshAll();
}

async function updateWebPushPrefDirect(key, checked) {
  await api("/api/push/preferences", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ [key]: Boolean(checked) }),
  });
  showToast("📲 Web Push 通知設定を保存しました", "ok");
  await refreshAll();
}

async function sendWebPushTestDirect() {
  try {
    const res = await api("/api/push/test", { method: "POST" });
    showToast("📲 テスト通知を送信しました（成功 " + (res.sent || 0) + " / 失敗 " + (res.failed || 0) + "）", res.sent > 0 ? "ok" : "warn");
    await refreshAll();
  } catch (err) {
    showToast("テスト通知エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function checkDashboardUpdatesDirect(forceRefresh) {
  try {
    state.updates = await api("/api/ops/updates" + (forceRefresh ? "?refresh=1" : ""));
    render();
    showToast("🔄 更新チェックを完了しました", "ok");
  } catch (err) {
    showToast("更新チェックエラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function saveAnomalyAlertConfigDirect() {
  const enabled = Boolean(document.getElementById("anom-enabled")?.checked);
  const channelId = document.getElementById("anom-ch")?.value?.trim() || null;
  const notifyOwnerDm = Boolean(document.getElementById("anom-dm")?.checked);
  const notifyOnStartup = Boolean(document.getElementById("anom-startup")?.checked);
  const errorSpikeThreshold = Number(document.getElementById("anom-err-th")?.value || "5");
  const reconnectThreshold = Number(document.getElementById("anom-rec-th")?.value || "3");
  await api("/api/ops/anomaly-alert/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled, channelId, notifyOwnerDm, notifyOnStartup, errorSpikeThreshold, reconnectThreshold }),
  });
  showToast("🚨 異常検知・管理者通知設定を保存しました", "ok");
  await refreshAll();
}

async function testAnomalyAlertDirect() {
  try {
    const res = await api("/api/ops/anomaly-alert/test", { method: "POST" });
    showToast("🧪 異常検知テスト通知を送信しました（チャンネル: " + (res.sentChannel ? "✅" : "-") + " / DM: " + (res.sentDm ? "✅" : "-") + "）", "ok");
  } catch (err) {
    showToast("テスト通知エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function downloadGuildTemplateDirect() {
  const guildId = document.getElementById("gtpl-export-guild")?.value?.trim() || "";
  if (!guildId) {
    showToast("エクスポート元サーバーを選択してください", "warn");
    return;
  }
  window.location.href = withToken("/api/guild-admin/template/export?guildId=" + encodeURIComponent(guildId) + "&download=1");
  showToast("📥 テンプレート JSON のダウンロードを開始しました", "ok");
}

async function copyGuildTemplateDirect() {
  const guildId = document.getElementById("gtpl-export-guild")?.value?.trim() || "";
  if (!guildId) {
    showToast("エクスポート元サーバーを選択してください", "warn");
    return;
  }
  try {
    const res = await api("/api/guild-admin/template/export?guildId=" + encodeURIComponent(guildId));
    const json = JSON.stringify(res.template, null, 2);
    await navigator.clipboard.writeText(json);
    const ta = document.getElementById("gtpl-json");
    if (ta) ta.value = json;
    showToast("📋 テンプレート JSON をクリップボードへコピーしました", "ok");
  } catch (err) {
    showToast("エクスポートエラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function loadGuildTemplateFile(input) {
  const file = input?.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const ta = document.getElementById("gtpl-json");
    if (ta) ta.value = text;
    showToast("📄 テンプレートファイルを読み込みました", "ok");
  } catch (err) {
    showToast("ファイル読込エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function importGuildTemplateDirect() {
  const targetGuildId = document.getElementById("gtpl-import-guild")?.value?.trim() || "";
  const raw = document.getElementById("gtpl-json")?.value?.trim() || "";
  if (!targetGuildId || !raw) {
    showToast("インポート先サーバーとテンプレート JSON を入力してください", "warn");
    return;
  }
  let template;
  try {
    template = JSON.parse(raw);
  } catch {
    showToast("テンプレート JSON の構文が不正です", "err");
    return;
  }
  const sections = ["adminGuard", "disabledCommands", "autoMod", "quoteThreshold", "rankConfig", "keywordTriggers", "automationRules"].filter((k) => Boolean(document.getElementById("gtpl-sec-" + k)?.checked));
  if (!sections.length) {
    showToast("インポートするセクションを 1 つ以上選択してください", "warn");
    return;
  }
  if (!(await showConfirmDialog("選択した " + sections.length + " セクションを設定先サーバーへ一括適用しますか？", { title: "📥 サーバー設定テンプレート適用", okLabel: "適用する", danger: false }))) return;
  try {
    const res = await api("/api/guild-admin/template/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetGuildId, template, sections }),
    });
    showToast("✅ テンプレートを適用しました (" + (res.result?.appliedSections || []).length + "セクション)", "ok");
    await refreshAll();
  } catch (err) {
    showToast("インポートエラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function saveHostResourceConfigDirect() {
  const payload = {
    enabled: Boolean(document.getElementById("hr-enabled")?.checked),
    notifyOwnerDm: Boolean(document.getElementById("hr-dm")?.checked),
    channelId: document.getElementById("hr-ch")?.value?.trim() || null,
    cpuThresholdPct: Number(document.getElementById("hr-cpu-th")?.value || "85"),
    memoryThresholdPct: Number(document.getElementById("hr-mem-th")?.value || "85"),
    diskFreeMinGb: Number(document.getElementById("hr-disk-gb")?.value || "10"),
    diskUsedThresholdPct: Number(document.getElementById("hr-disk-pct")?.value || "90"),
    cooldownMinutes: Number(document.getElementById("hr-cooldown")?.value || "30"),
    diskPath: document.getElementById("hr-disk-path")?.value?.trim() || undefined,
  };
  await api("/api/ops/host-resources/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  showToast("🖥️ サブ PC リソース監視アラート設定を保存しました", "ok");
  await refreshAll();
}

function onAntiRaidGuildSelect() {
  const gid = document.getElementById("ar-guild")?.value || "";
  const cfg = (state.reliability?.antiRaid?.configs || {})[gid] || {
    enabled: false,
    burstMaxMessages: 5,
    burstWindowSec: 8,
    maxMentions: 5,
    blockPhishingUrls: true,
    blockCrossChannelSpam: true,
    timeoutMinutes: 10,
    alertChannelId: "",
  };
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };
  setChk("ar-enabled", cfg.enabled);
  setChk("ar-phish", cfg.blockPhishingUrls !== false);
  setChk("ar-cross", cfg.blockCrossChannelSpam !== false);
  setVal("ar-ch", cfg.alertChannelId || "");
  setVal("ar-burst-cnt", cfg.burstMaxMessages ?? 5);
  setVal("ar-burst-sec", cfg.burstWindowSec ?? 8);
  setVal("ar-mentions", cfg.maxMentions ?? 5);
  setVal("ar-timeout", cfg.timeoutMinutes ?? 10);
}

async function saveAntiRaidConfigDirect() {
  const guildId = document.getElementById("ar-guild")?.value?.trim() || "";
  if (!guildId) {
    showToast("対象サーバーを選択してください", "warn");
    return;
  }
  const payload = {
    guildId,
    enabled: Boolean(document.getElementById("ar-enabled")?.checked),
    blockPhishingUrls: Boolean(document.getElementById("ar-phish")?.checked),
    blockCrossChannelSpam: Boolean(document.getElementById("ar-cross")?.checked),
    alertChannelId: document.getElementById("ar-ch")?.value?.trim() || null,
    burstMaxMessages: Number(document.getElementById("ar-burst-cnt")?.value || "5"),
    burstWindowSec: Number(document.getElementById("ar-burst-sec")?.value || "8"),
    maxMentions: Number(document.getElementById("ar-mentions")?.value || "5"),
    timeoutMinutes: Number(document.getElementById("ar-timeout")?.value || "10"),
  };
  await api("/api/ops/anti-raid/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  showToast("🛡️ スパム・乗っ取り自動防衛設定を保存しました", "ok");
  await refreshAll();
}

async function addGameServerDirect() {
  const name = document.getElementById("gs-name")?.value?.trim() || "";
  const kind = document.getElementById("gs-kind")?.value || "minecraft";
  const workDir = document.getElementById("gs-dir")?.value?.trim() || "";
  const startCommand = document.getElementById("gs-cmd")?.value?.trim() || "";
  const host = document.getElementById("gs-host")?.value?.trim() || "127.0.0.1";
  const port = Number(document.getElementById("gs-port")?.value || "25565");
  const rconPortRaw = document.getElementById("gs-rcon-port")?.value?.trim() || "";
  const rconPassword = document.getElementById("gs-rcon-pass")?.value?.trim() || "";
  if (!name || !workDir || !startCommand) {
    showToast("サーバー名・作業フォルダ・起動コマンドを入力してください", "warn");
    return;
  }
  try {
    await api("/api/ops/game-servers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        kind,
        workDir,
        startCommand,
        host,
        port,
        rconPort: rconPortRaw ? Number(rconPortRaw) : undefined,
        rconPassword: rconPassword || undefined,
      }),
    });
    ["gs-name", "gs-dir", "gs-cmd", "gs-rcon-pass"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    showToast("🎮 ゲームサーバー「" + name + "」を登録しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("登録エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function controlGameServerDirect(id, action) {
  if (action === "stop") {
    if (!(await showConfirmDialog("ゲームサーバーを停止しますか？", { title: "⏹ サーバー停止", okLabel: "停止する" }))) return;
  }
  try {
    const res = await api("/api/ops/game-servers/" + encodeURIComponent(id) + "/" + action, { method: "POST" });
    if (action === "status") {
      const st = res.status || {};
      showToast(st.online ? "🟢 オンライン" + (st.playersOnline != null ? " (" + st.playersOnline + "/" + (st.playersMax ?? "?") + "人)" : "") : "⚪ オフライン", st.online ? "ok" : "warn");
    } else {
      showToast(res.message || "操作完了", "ok");
    }
    await refreshAll();
  } catch (err) {
    showToast("操作エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function sendGameServerRconDirect(id) {
  const input = document.getElementById("gs-rcon-" + id);
  const command = input?.value?.trim() || "";
  if (!command) {
    showToast("RCON コマンドを入力してください", "warn");
    return;
  }
  try {
    const res = await api("/api/ops/game-servers/" + encodeURIComponent(id) + "/rcon", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command }),
    });
    if (input) input.value = "";
    showToast("💻 結果: " + String(res.output || "(応答なし)").slice(0, 120), "ok");
    await refreshAll();
  } catch (err) {
    showToast("RCON エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function removeGameServerDirect(id, name) {
  if (!(await showConfirmDialog("ゲームサーバー「" + name + "」を削除しますか？", { title: "🗑️ ゲームサーバー削除", okLabel: "削除する" }))) return;
  await api("/api/ops/game-servers/" + encodeURIComponent(id), { method: "DELETE" });
  showToast("🗑️ 削除しました", "ok");
  await refreshAll();
}

async function addNetMonitorDirect() {
  const name = document.getElementById("netmon-name")?.value?.trim() || "";
  const type = document.getElementById("netmon-type")?.value || "http";
  const target = document.getElementById("netmon-target")?.value?.trim() || "";
  const channelId = document.getElementById("netmon-ch")?.value?.trim() || null;
  if (!name || !target) {
    showToast("監視名と対象を入力してください", "warn");
    return;
  }
  try {
    await api("/api/ops/network-monitors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, type, target, channelId }),
    });
    const nameEl = document.getElementById("netmon-name");
    const targetEl = document.getElementById("netmon-target");
    if (nameEl) nameEl.value = "";
    if (targetEl) targetEl.value = "";
    showToast("🌐 死活監視「" + name + "」を追加しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("死活監視追加エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function checkNetMonitorDirect(id) {
  try {
    const res = await api("/api/ops/network-monitors/" + encodeURIComponent(id) + "/check", { method: "POST" });
    const t = res.target || {};
    showToast((t.status === "up" ? "🟢 UP" : "🔴 DOWN") + ": " + (t.name || id) + (t.lastLatencyMs != null ? " (" + t.lastLatencyMs + " ms)" : ""), t.status === "up" ? "ok" : "err");
    await refreshAll();
  } catch (err) {
    showToast("チェックエラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function toggleNetMonitorDirect(id, enabled) {
  try {
    await api("/api/ops/network-monitors/" + encodeURIComponent(id), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: Boolean(enabled) }),
    });
    await refreshAll();
  } catch (err) {
    showToast("切替エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function removeNetMonitorDirect(id, name) {
  if (!(await showConfirmDialog("死活監視「" + name + "」を削除しますか？", { title: "🗑️ 死活監視の削除", okLabel: "削除する" }))) return;
  await api("/api/ops/network-monitors/" + encodeURIComponent(id), { method: "DELETE" });
  showToast("🗑️ 死活監視を削除しました", "ok");
  await refreshAll();
}

let deferredDashboardPwaPrompt = null;

function initDashboardPwaInstall() {
  const isStandalone = window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true;
  const btn = document.getElementById("pwa-install-btn");
  if (!isStandalone) {
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredDashboardPwaPrompt = e;
      if (btn) btn.style.display = "inline-flex";
    });
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || "");
    if (isIos && btn) {
      btn.style.display = "inline-flex";
    }
  }
  // PWA ショートカット (?tab=...) からの起動時に該当タブへ自動切替
  try {
    const tabParam = new URLSearchParams(window.location.search).get("tab");
    if (tabParam && typeof showTab === "function") {
      setTimeout(() => {
        showTab(tabParam);
      }, 120);
    }
  } catch {}
}

async function promptDashboardPwaInstall() {
  if (deferredDashboardPwaPrompt) {
    deferredDashboardPwaPrompt.prompt();
    const choice = await deferredDashboardPwaPrompt.userChoice.catch(() => null);
    deferredDashboardPwaPrompt = null;
    const btn = document.getElementById("pwa-install-btn");
    if (btn) btn.style.display = "none";
    if (choice?.outcome === "accepted") {
      showToast("📲 管理ダッシュボードをアプリとして追加しました", "ok");
    }
    return;
  }
  showToast("📲 ブラウザの「共有」→「ホーム画面に追加」から 1 タップ起動アプリにできます", "ok");
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("DOMContentLoaded", initDashboardPwaInstall);
}

async function disconnectAllVcDirect(guildId) {
  const targetLabel = guildId ? "選択中のサーバー" : "接続中の全サーバー";
  if (!(await showConfirmDialog(targetLabel + "のボイスチャンネルから Bot を切断しますか？", { title: "👋 VC 強制切断", okLabel: "切断する" }))) return;
  try {
    const res = await api("/api/ops/vc/disconnect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(guildId ? { guildId } : {}),
    });
    const cnt = Array.isArray(res.disconnectedGuildIds) ? res.disconnectedGuildIds.length : 0;
    showToast(cnt > 0 ? "👋 " + cnt + " サーバーの VC から切断しました" : "⚪ 現在接続中の VC はありませんでした", "ok");
    await refreshAll();
  } catch (err) {
    showToast("VC 切断エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function saveAutoHealConfigDirect() {
  const payload = {
    enabled: Boolean(document.getElementById("ah-enabled")?.checked),
    notifyOwnerDm: Boolean(document.getElementById("ah-dm")?.checked),
    channelId: document.getElementById("ah-ch")?.value?.trim() || null,
    maxDailyAttempts: Number(document.getElementById("ah-max-day")?.value || "3"),
    cooldownMinutes: Number(document.getElementById("ah-cool")?.value || "30"),
    maxDiffLines: Number(document.getElementById("ah-max-diff")?.value || "120"),
  };
  await api("/api/ops/auto-heal/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  showToast("🩹 AI 自己修復設定を保存しました", "ok");
  await refreshAll();
}

async function testAutoHealNotifyDirect() {
  try {
    const res = await api("/api/ops/auto-heal/test", { method: "POST" });
    showToast("🧪 自己修復通知テストを送信しました（CH: " + (res.sentChannel ? "✅" : "-") + " / DM: " + (res.sentDm ? "✅" : "-") + "）", "ok");
  } catch (err) {
    showToast("テスト通知エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function mergeAutoHealBranchDirect(branchName) {
  if (!(await showConfirmDialog("修復ブランチ「" + branchName + "」を現在のブランチへマージしますか？", { title: "✅ AI 修復ブランチのマージ", okLabel: "マージする", danger: false }))) return;
  try {
    const res = await api("/api/ops/auto-heal/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ branchName }),
    });
    showToast("✅ " + (res.message || "マージしました"), "ok");
    await refreshAll();
  } catch (err) {
    showToast("マージエラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function discardAutoHealBranchDirect(branchName) {
  if (!(await showConfirmDialog("修復ブランチ「" + branchName + "」を破棄しますか？", { title: "🗑️ 修復ブランチの破棄", okLabel: "破棄する" }))) return;
  try {
    await api("/api/ops/auto-heal/discard", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ branchName }),
    });
    showToast("🗑️ 修復ブランチを破棄しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("破棄エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function loadProcessPortsDirect(forceRefresh) {
  showToast("⚙️ サブ PC のプロセス＆ポート一覧を取得中...", "ok");
  try {
    const res = await api("/api/ops/processes-ports" + (forceRefresh ? "?refresh=1" : ""));
    state.processPorts = res.snapshot || null;
    showToast("⚙️ プロセス " + (res.snapshot?.summary?.totalListedProcesses || 0) + "件 / ポート " + (res.snapshot?.summary?.listeningPortCount || 0) + "件を取得しました", "ok");
    render();
  } catch (err) {
    showToast("プロセス取得エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function resetGuildVcStatsDirect(guildId) {
  const gid = String(guildId || "").trim();
  if (!gid) return;
  const gName = (state.overview?.client?.guildNames || {})[gid] || gid;
  if (
    !(await showConfirmDialog(
      "サーバー「" + gName + "」の通話（VC）統計データと VC 入退室ログをすべてリセットしますか？（他サーバーのデータには影響しません）",
      { title: "🗑️ 通話（VC）統計のリセット", okLabel: "リセットする" },
    ))
  ) {
    return;
  }
  try {
    const res = await api("/api/community/vc-stats/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId: gid, clearAccessLogs: true }),
    });
    showToast("🗑️ 「" + gName + "」の通話統計をリセットしました (" + (res.removedMonths || 0) + "ヶ月分)", "ok");
    await refreshAll();
  } catch (err) {
    showToast("リセットエラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function schedulePowerActionDirect() {
  const action = document.getElementById("pwr-action")?.value || "sleep";
  const delayMinutes = Number(document.getElementById("pwr-mins")?.value || "30");
  const label = action === "shutdown" ? "シャットダウン" : action === "reboot" ? "再起動" : "スリープ";
  if (!(await showConfirmDialog(delayMinutes + " 分後にサブ PC を「" + label + "」する予約を登録しますか？", { title: "🔌 電源タイマー予約", okLabel: "予約する" }))) return;
  await api("/api/ops/power/schedule", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, delayMinutes }),
  });
  showToast("🔌 " + delayMinutes + " 分後に " + label + " を予約しました", "warn");
  await refreshAll();
}

async function cancelPowerScheduleDirect() {
  await api("/api/ops/power/cancel", { method: "POST" });
  showToast("✅ 電源予約をキャンセルしました", "ok");
  await refreshAll();
}

async function saveDailyPowerScheduleDirect() {
  const payload = {
    enabled: Boolean(document.getElementById("pwr-daily-enabled")?.checked),
    action: document.getElementById("pwr-daily-action")?.value || "sleep",
    hourJst: Number(document.getElementById("pwr-daily-hour")?.value || "3"),
    minuteJst: Number(document.getElementById("pwr-daily-min")?.value || "0"),
  };
  await api("/api/ops/power/daily", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  showToast("🕒 毎日定時電源スケジュールを保存しました", "ok");
  await refreshAll();
}

async function saveMorningBriefingDirect() {
  const payload = {
    enabled: Boolean(document.getElementById("mb-enabled")?.checked),
    channelId: document.getElementById("mb-ch")?.value?.trim() || null,
    guildId: globalGuildFilter || undefined,
    cityPreset: document.getElementById("mb-city")?.value || "tokyo",
    hourJst: Number(document.getElementById("mb-hour")?.value || "7"),
    minuteJst: Number(document.getElementById("mb-min")?.value || "30"),
    includeCalendar: Boolean(document.getElementById("mb-cal")?.checked),
    includePollenLaundry: Boolean(document.getElementById("mb-life")?.checked),
  };
  await api("/api/ops/morning-briefing/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  showToast("☀️ 毎朝ブリーフィング設定を保存しました", "ok");
  await refreshAll();
}

async function sendMorningBriefingNowDirect() {
  const channelId = document.getElementById("mb-ch")?.value?.trim() || "";
  showToast("☀️ 朝刊ブリーフィングを配信中...", "ok");
  try {
    const res = await api("/api/ops/morning-briefing/send-now", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId: channelId || undefined }),
    });
    showToast("☀️ " + (res.cityName || "") + "の朝刊ブリーフィングを配信しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("配信エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function addCameraSourceDirect() {
  const name = document.getElementById("cam-name")?.value?.trim() || "";
  const kind = document.getElementById("cam-kind")?.value || "desktop";
  const url = document.getElementById("cam-url")?.value?.trim() || undefined;
  if (!name) {
    showToast("カメラ／ソース名を入力してください", "warn");
    return;
  }
  try {
    await api("/api/ops/cameras", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, kind, url }),
    });
    const nameEl = document.getElementById("cam-name");
    const urlEl = document.getElementById("cam-url");
    if (nameEl) nameEl.value = "";
    if (urlEl) urlEl.value = "";
    showToast("📷 カメラソース「" + name + "」を登録しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("登録エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

function previewCameraSnapshotDirect(id, name) {
  const box = document.getElementById("cam-preview-box");
  const img = document.getElementById("cam-preview-img");
  const title = document.getElementById("cam-preview-title");
  if (!box || !img) return;
  box.style.display = "block";
  if (title) title.textContent = "📸 " + name + " を撮影中... (" + new Date().toLocaleTimeString() + ")";
  img.onload = () => {
    if (title) title.textContent = "📷 " + name + " — 撮影時刻: " + new Date().toLocaleString();
  };
  img.onerror = () => {
    if (title) title.textContent = "❌ " + name + " のスナップショット取得に失敗しました";
  };
  img.src = withToken("/api/ops/cameras/" + encodeURIComponent(id) + "/snapshot?t=" + Date.now());
}

async function sendCameraSnapshotDiscordDirect(id) {
  const channelId = document.getElementById("cam-send-ch")?.value?.trim() || "";
  if (!channelId) {
    showToast("右上の Discord 送信先チャンネルを選択してください", "warn");
    return;
  }
  showToast("📸 撮影して Discord へ送信中...", "ok");
  try {
    const res = await api("/api/ops/cameras/" + encodeURIComponent(id) + "/send-discord", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId }),
    });
    showToast("📤 スナップショットを送信しました (" + res.fileName + " / " + res.sizeKb + " KB)", "ok");
  } catch (err) {
    showToast("送信エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function removeCameraSourceDirect(id, name) {
  if (!(await showConfirmDialog("カメラソース「" + name + "」を削除しますか？", { title: "🗑️ カメラソース削除", okLabel: "削除する" }))) return;
  await api("/api/ops/cameras/" + encodeURIComponent(id), { method: "DELETE" });
  showToast("🗑️ 削除しました", "ok");
  await refreshAll();
}

async function saveSpeedTestConfigDirect() {
  const payload = {
    enabled: Boolean(document.getElementById("spd-enabled")?.checked),
    intervalMinutes: Number(document.getElementById("spd-interval")?.value || "60"),
    minDownloadMbps: Number(document.getElementById("spd-min-mbps")?.value || "20"),
    maxLatencyMs: Number(document.getElementById("spd-max-ms")?.value || "150"),
    channelId: document.getElementById("spd-ch")?.value?.trim() || null,
  };
  await api("/api/ops/speed-test/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  showToast("🚀 スピードテスト設定を保存しました", "ok");
  await refreshAll();
}

async function runSpeedTestNowDirect() {
  showToast("⚡ 回線スピードテストを計測中...", "ok");
  try {
    const res = await api("/api/ops/speed-test/run", { method: "POST" });
    const s = res.sample || {};
    showToast("🚀 計測完了: " + s.downloadMbps + " Mbps / 遅延 " + s.latencyMs + " ms", s.degraded ? "warn" : "ok");
    await refreshAll();
  } catch (err) {
    showToast("計測エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function toggleMaintenanceModeDirect(nextEnabled) {
  const message = document.getElementById("mm-message")?.value?.trim() || undefined;
  const allowAdmins = Boolean(document.getElementById("mm-allow-admins")?.checked);
  await api("/api/ops/maintenance-mode", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: Boolean(nextEnabled), message, allowAdmins }),
  });
  showToast(nextEnabled ? "🚧 メンテナンスモードを ON にしました" : "🟢 メンテナンスモードを解除しました", nextEnabled ? "warn" : "ok");
  await refreshAll();
}

async function saveMaintenanceModeDirect() {
  const curEnabled = Boolean(state.reliability?.maintenanceMode?.enabled);
  const message = document.getElementById("mm-message")?.value?.trim() || "";
  const allowAdmins = Boolean(document.getElementById("mm-allow-admins")?.checked);
  await api("/api/ops/maintenance-mode", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: curEnabled, message, allowAdmins }),
  });
  showToast("💾 メンテナンスモード設定を保存しました", "ok");
  await refreshAll();
}

async function runMaintenanceActionDirect(action) {
  const labels = {
    cleanup_temp: "一時ファイル＆メモリ掃除",
    update_ytdlp: "yt-dlp 最新化",
    git_pull_build: "Git Pull & TypeScript ビルド更新",
    restart_bot: "Bot プロセス再起動",
  };
  const label = labels[action] || action;
  if (action === "restart_bot" || action === "git_pull_build") {
    const ok = await showConfirmDialog(
      action === "restart_bot"
        ? "ステートを保存して Bot を再起動しますか？（ラッパー監視環境で自動復帰します）"
        : "git pull --ff-only と npm run build を実行しますか？（完了後、反映には再起動が必要です）",
      { title: "🛠️ " + label, okLabel: "実行する", danger: action === "restart_bot" },
    );
    if (!ok) return;
  }
  showToast("⏳ " + label + " を実行中...", "ok");
  try {
    const res = await api("/api/ops/maintenance/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const rec = res.record || {};
    showToast((rec.ok ? "✅ " : "🔴 ") + (rec.summary || label + " 完了"), rec.ok ? "ok" : "err");
    await refreshAll();
  } catch (err) {
    showToast(label + " エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function testHostResourceAlertDirect() {
  try {
    const res = await api("/api/ops/host-resources/test", { method: "POST" });
    showToast("🧪 サブ PC 監視テスト通知を送信しました（チャンネル: " + (res.sentChannel ? "✅" : "-") + " / DM: " + (res.sentDm ? "✅" : "-") + "）", "ok");
  } catch (err) {
    showToast("テスト通知エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

function updateRemoteBackupScheduleFields() {
  const freq = document.getElementById("rbk-freq")?.value || "off";
  const dowWrap = document.getElementById("rbk-dow-wrap");
  const monthWrap = document.getElementById("rbk-month-wrap");
  const dayWrap = document.getElementById("rbk-day-wrap");
  if (dowWrap) dowWrap.style.display = freq === "weekly" ? "inline-flex" : "none";
  if (monthWrap) monthWrap.style.display = (freq === "semiannual" || freq === "yearly") ? "inline-flex" : "none";
  if (dayWrap) dayWrap.style.display = (freq === "monthly" || freq === "semiannual" || freq === "yearly") ? "inline-flex" : "none";
  const hint = document.getElementById("rbk-schedule-hint");
  if (hint) {
    const m = Number(document.getElementById("rbk-month")?.value || "1");
    const m2 = ((m - 1 + 6) % 12) + 1;
    const d = Number(document.getElementById("rbk-day")?.value || "1");
    hint.textContent =
      freq === "semiannual"
        ? "実行月: " + m + "月・" + m2 + "月の" + d + "日 ・ "
        : freq === "yearly"
          ? "実行日: 毎年 " + m + "月" + d + "日 ・ "
          : freq === "monthly"
            ? "実行日: 毎月 " + d + "日 ・ "
            : "";
  }
}

async function saveRemoteBackupConfigDirect() {
  const frequency = document.getElementById("rbk-freq")?.value || "off";
  const channelId = document.getElementById("rbk-ch")?.value?.trim() || null;
  const hourJst = Number(document.getElementById("rbk-hour")?.value || "4");
  const dayOfWeek = Number(document.getElementById("rbk-dow")?.value || "1");
  const dayOfMonth = Number(document.getElementById("rbk-day")?.value || "1");
  const monthOfYear = Number(document.getElementById("rbk-month")?.value || "1");
  await api("/api/ops/remote-backup/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ frequency, channelId, hourJst, dayOfWeek, dayOfMonth, monthOfYear }),
  });
  showToast("📦 定期バックアップ外部送信設定を保存しました", "ok");
  await refreshAll();
}

async function verifyBackupHealthDirect() {
  try {
    const res = await api("/api/ops/remote-backup/verify", { method: "POST" });
    const r = res.result || {};
    if (r.ok) {
      showToast("✅ バックアップリストア検証 OK (" + r.stateSectionCount + "セクション / " + r.sizeKb + " KB)", "ok");
    } else {
      showToast("🔴 バックアップ整合性異常: " + (r.errors || []).join(" / "), "err");
    }
    await refreshAll();
  } catch (err) {
    showToast("バックアップ検証エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function sendRemoteBackupNowDirect() {
  const channelId = document.getElementById("rbk-ch")?.value?.trim() || state.reliability?.remoteBackup?.channelId || "";
  if (!channelId) {
    showToast("送信先の非公開チャンネルを選択してください", "warn");
    return;
  }
  try {
    const res = await api("/api/ops/remote-backup/send-now", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId }),
    });
    showToast("📦 バックアップ ZIP を Discord へ送信しました (" + res.fileName + " / " + res.sizeKb + " KB)", "ok");
    await refreshAll();
  } catch (err) {
    showToast("外部バックアップ送信エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function migrateStateToSqliteDirect() {
  if (!(await showConfirmDialog("現在の state.json を SQLite (data/state.db・WALモード) へ同期・マイグレーションしますか？\\n（既存の state.json はそのまま残ります）", { title: "🗄️ SQLite 移行・同期", okLabel: "同期を実行", danger: false }))) return;
  try {
    const res = await api("/api/ops/sqlite/migrate", { method: "POST" });
    showToast("🗄️ SQLite へ " + res.sliceCount + " セクションを同期しました (" + res.sizeKb + " KB)", "ok");
    await refreshAll();
  } catch (err) {
    showToast("SQLite 同期エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

function updateHeaderBillingButton() {
  const btn = document.getElementById("gemini-billing-btn");
  const cfg = state.overview?.geminiBilling || state.usage?.geminiBilling;
  if (!btn || !cfg) return;
  btn.classList.add("hdr-billing-btn");
  if (cfg.enabled) {
    btn.classList.remove("danger");
    btn.textContent = "🟢 Gemini API: ON";
    btn.title = "クリックして Gemini API 課金機能を停止 (OFF)";
  } else {
    btn.classList.add("danger");
    btn.textContent = "⏸️ Gemini API: OFF";
    btn.title = "クリックして Gemini API 課金機能を再開 (ON)";
  }
}

async function toggleGeminiBillingQuick() {
  const cfg = state.overview?.geminiBilling || state.usage?.geminiBilling || { enabled: true };
  if (cfg.enabled) {
    const reason = await showPromptDialog(
      "Gemini API（課金対象AI機能）を停止します。理由メモがあれば入力してください（省略可）:",
      "",
      { title: "⏸️ Gemini API 課金停止", placeholder: "例: 今月の予算節約のため", okLabel: "停止する", danger: true },
    );
    if (reason === null) return;
    await api("/api/gemini/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false, reason }),
    });
  } else {
    await api("/api/gemini/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
  }
  await refreshAll();
}

async function setGeminiBillingFromCard(enabled, prefix) {
  const reasonEl = document.getElementById(prefix + "-gemini-reason");
  const reason = reasonEl ? reasonEl.value.trim() : "";
  await api("/api/gemini/billing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled, reason }),
  });
  await refreshAll();
}

async function toggleGeminiAutoStop(checked) {
  await api("/api/gemini/billing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ autoStopOnBudget100: Boolean(checked) }),
  });
  await refreshAll();
}

async function toggleGuildGeminiBilling(guildId, nextEnabled, guildLabel) {
  let reason = "";
  if (!nextEnabled) {
    const input = await showPromptDialog(
      "サーバー「" + (guildLabel || guildId) + "」の Gemini 課金機能を停止します。理由メモがあれば入力してください（省略可）:",
      "",
      { title: "⏸️ サーバー別 Gemini 課金停止", placeholder: "停止理由メモ（省略可）", okLabel: "停止する", danger: true },
    );
    if (input === null) return;
    reason = input.trim();
  }
  await api("/api/gemini/billing/guild", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      guildId,
      enabled: Boolean(nextEnabled),
      reason: nextEnabled ? null : reason,
    }),
  });
  await refreshAll();
}

async function disableGuildGeminiBillingByInput(prefix) {
  const sel = document.getElementById(prefix + "-gemini-guild-id");
  const reasonEl = document.getElementById(prefix + "-gemini-guild-reason");
  const guildId = sel ? sel.value.trim() : "";
  if (!guildId) {
    alert("対象サーバーを選択または入力してください");
    return;
  }
  const reason = reasonEl ? reasonEl.value.trim() : "";
  await api("/api/gemini/billing/guild", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, enabled: false, reason }),
  });
  await refreshAll();
}

function renderGeminiBillingCard(prefix) {
  const cfg = state.overview?.geminiBilling || state.usage?.geminiBilling || { enabled: true };
  const budgetJpy = state.usage?.budgetJpy;
  const statusBadge = cfg.enabled
    ? '<span class="badge ok">🟢 有効 (ON)</span>'
    : '<span class="badge open">⏸️ 停止中（課金防止モード）</span>';
  const updatedText = cfg.updatedAt
    ? new Date(cfg.updatedAt).toLocaleString("ja-JP") + (cfg.updatedBy ? " / " + esc(cfg.updatedBy) : "")
    : "未変更（初期設定）";
  const reasonVal = cfg.reason ? esc(cfg.reason) : "";
  const budgetHint = budgetJpy
    ? "（現在の月間予算: ¥" + Number(budgetJpy).toLocaleString() + "）"
    : "（⚠️ 月間予算が未設定です。使用量タブで予算を設定してください）";
  const disabledGuilds = cfg.disabledGuilds || {};
  const disabledGuildIds = Object.keys(disabledGuilds);
  const guildNameMap = new Map();
  for (const g of (state.guildAdmin?.guilds || [])) {
    if (g.guildId) guildNameMap.set(g.guildId, g.guildName || g.guildId);
  }
  for (const ch of (state.overview?.textChannels || [])) {
    if (ch.guildId && !guildNameMap.has(ch.guildId)) {
      guildNameMap.set(ch.guildId, ch.guildName || ch.guildId);
    }
  }
  for (const gid of disabledGuildIds) {
    if (!guildNameMap.has(gid)) guildNameMap.set(gid, gid);
  }
  const allGuildEntries = [...guildNameMap.entries()].filter(([gid]) => isInGlobalGuild(gid));
  const guildRowsHtml = allGuildEntries.length === 0
    ? '<div class="muted" style="font-size:0.82rem">参加サーバー情報がありません</div>'
    : '<table style="margin-top:6px"><thead><tr><th>サーバー</th><th>課金機能の状態</th><th>操作</th></tr></thead><tbody>' +
        allGuildEntries.map(([gid, gname]) => {
          const ov = disabledGuilds[gid];
          const isDisabled = Boolean(ov);
          const badge = !cfg.enabled
            ? '<span class="badge open">全体停止中</span>' + (isDisabled ? ' <span class="badge warn">個別停止設定あり</span>' : '')
            : isDisabled
              ? '<span class="badge open">⏸️ このサーバーのみ停止中</span>' + (ov.reason ? ' <span class="muted">(' + esc(ov.reason) + ')</span>' : '')
              : '<span class="badge ok">🟢 有効</span>';
          return '<tr>' +
            '<td><strong>' + esc(gname) + '</strong> <span class="muted" style="font-size:0.76rem">(' + esc(gid) + ')</span></td>' +
            '<td>' + badge + '</td>' +
            '<td>' +
              (isDisabled
                ? '<button type="button" onclick="toggleGuildGeminiBilling(\\'' + esc(gid) + '\\', true, \\'' + esc(gname) + '\\')">🟢 再開</button>'
                : '<button type="button" class="danger" onclick="toggleGuildGeminiBilling(\\'' + esc(gid) + '\\', false, \\'' + esc(gname) + '\\')">⏸️ このサーバーのみ停止</button>') +
            '</td>' +
          '</tr>';
        }).join("") +
      '</tbody></table>';
  const disabledSummaryBadge = disabledGuildIds.length > 0
    ? ' <span class="badge warn">🏠 ' + disabledGuildIds.length + 'サーバー個別停止中</span>'
    : '';
  return (
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>💳 Gemini API 課金機能コントロール</h2>' +
        '<div>' + statusBadge + disabledSummaryBadge + '</div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<input id="' + prefix + '-gemini-reason" value="' + reasonVal + '" placeholder="停止理由メモ（任意・例: 今月の予算節約のため）" style="flex:1;min-width:220px" />' +
        (cfg.enabled
          ? '<button class="danger" onclick="setGeminiBillingFromCard(false, \\'' + prefix + '\\')">⏸️ 課金機能を停止 (OFF)</button>'
          : '<button onclick="setGeminiBillingFromCard(true, \\'' + prefix + '\\')">🟢 課金機能を再開 (ON)</button>') +
      '</div>' +
      '<div class="row" style="justify-content:space-between">' +
        '<label><input type="checkbox" ' + (cfg.autoStopOnBudget100 ? "checked" : "") + ' onchange="toggleGeminiAutoStop(this.checked)" /> 🛑 月間予算 100% 到達時に自動で Gemini API を停止する（オートストップ） <span class="muted">' + budgetHint + '</span></label>' +
        '<span class="muted">最終更新: ' + updatedText + '</span>' +
      '</div>' +
      '<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)">' +
        '<div style="font-weight:700;font-size:0.9rem;margin-bottom:4px">🏠 サーバー別 課金機能コントロール（特定サーバーのみ停止）</div>' +
        '<div class="muted" style="font-size:0.78rem;margin-bottom:6px">全体の課金機能が ON のまま、指定したサーバーからの Gemini API 利用だけをブロックできます。</div>' +
        guildRowsHtml +
      '</div>' +
    '</div>'
  );
}
`;
