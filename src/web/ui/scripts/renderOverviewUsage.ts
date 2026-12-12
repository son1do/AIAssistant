export const DASHBOARD_SCRIPT_RENDER_OVERVIEW_USAGE = `let actViewMode = "timeline";
let lastRenderedActivityTs = 0;

function formatAxisTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return hh + ":" + mm + ":" + ss;
}

function formatRelativeTime(ts) {
  if (!ts) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - Number(ts)) / 1000));
  if (diffSec < 10) return "たった今";
  if (diffSec < 60) return diffSec + "秒前";
  const m = Math.floor(diffSec / 60);
  if (m < 60) return m + "分前";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "時間前";
  return Math.floor(h / 24) + "日前";
}

function buildMiniSparklineSvg(values, color) {
  const nums = (values || []).map((v) => Number(v)).filter((v) => Number.isFinite(v));
  if (nums.length < 2) return "";
  const w = 140, h = 28;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const range = Math.max(0.0001, max - min);
  const pts = nums.map((v, i) => {
    const x = (i / (nums.length - 1)) * w;
    const y = 3 + (h - 6) * (1 - (v - min) / range);
    return x.toFixed(1) + "," + y.toFixed(1);
  }).join(" ");
  const area = "0," + h + " " + pts + " " + w + "," + h;
  const gid = "ms-" + Math.abs(String(color + nums.length + max).split("").reduce((a, c) => ((a * 31) + c.charCodeAt(0)) | 0, 11));
  return (
    '<svg class="kpi-spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="' + color + '" stop-opacity="0.32" />' +
        '<stop offset="100%" stop-color="' + color + '" stop-opacity="0.01" />' +
      '</linearGradient></defs>' +
      '<polygon fill="url(#' + gid + ')" points="' + area + '" />' +
      '<polyline fill="none" stroke="' + color + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="' + pts + '" />' +
    '</svg>'
  );
}

function buildDeltaBadge(current, previous, invertGood) {
  const cur = Number(current);
  const prev = Number(previous);
  if (!Number.isFinite(cur) || !Number.isFinite(prev) || prev <= 0) return "";
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (pct === 0) return '<span class="kpi-delta flat">±0%</span>';
  const isUp = pct > 0;
  const cls = invertGood ? (isUp ? "down" : "up") : (isUp ? "up" : "down");
  return '<span class="kpi-delta ' + cls + '">' + (isUp ? "▲ +" : "▼ ") + pct + '%</span>';
}

function buildRingGaugeSvg(percent, label, valueText, subText, tipText) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  const r = 25;
  const circ = 2 * Math.PI * r;
  const dash = (pct / 100) * circ;
  const color = pct >= 85 ? "var(--err)" : pct >= 70 ? "var(--warn)" : "var(--ok)";
  return (
    '<div class="mem-ring-card" data-tip="' + esc(tipText || (label + ": " + pct + "%")) + '">' +
      '<svg class="mem-ring-svg" viewBox="0 0 64 64">' +
        '<circle cx="32" cy="32" r="' + r + '" fill="none" stroke="var(--border)" stroke-width="6.5" opacity="0.4" />' +
        '<circle cx="32" cy="32" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="6.5" stroke-linecap="round" stroke-dasharray="' + dash.toFixed(1) + ' ' + circ.toFixed(1) + '" transform="rotate(-90 32 32)" />' +
        '<text x="32" y="36" text-anchor="middle" fill="var(--text)" font-size="13" font-weight="800">' + pct + '%</text>' +
      '</svg>' +
      '<div style="min-width:0">' +
        '<div class="muted" style="font-size:0.76rem">' + esc(label) + '</div>' +
        '<div style="font-size:1rem;font-weight:800;font-variant-numeric:tabular-nums">' + esc(valueText) + '</div>' +
        '<div class="muted" style="font-size:0.73rem">' + esc(subText) + '</div>' +
      '</div>' +
    '</div>'
  );
}

function buildGithubStyleHeatmap(hmDays) {
  const days = Array.isArray(hmDays) ? hmDays : [];
  if (days.length === 0) return "";
  const lead = days[0].weekday || 0;
  const totalSlots = lead + days.length;
  const weeks = Math.max(4, Math.ceil(totalSlots / 7));
  const gridCells = Array.from({ length: 7 }, () => Array.from({ length: weeks }, () => null));
  days.forEach((d, idx) => {
    const slot = lead + idx;
    const w = Math.floor(slot / 7);
    const wd = slot % 7;
    if (gridCells[wd] && w < weeks) gridCells[wd][w] = d;
  });
  const dayLabels = ["日", "月", "火", "水", "木", "金", "土"];
  const cellsHtml = [];
  for (let wd = 0; wd < 7; wd++) {
    cellsHtml.push('<div class="gh-hm-daylbl">' + dayLabels[wd] + '</div>');
    for (let w = 0; w < weeks; w++) {
      const d = gridCells[wd][w];
      if (!d) {
        cellsHtml.push('<div class="gh-hm-tile empty"></div>');
      } else {
        const tip = d.date + " (" + dayLabels[wd] + ")\\nリクエスト: " + d.requests.toLocaleString() + "回 / " + d.totalTokens.toLocaleString() + " tok\\n概算コスト: ¥" + d.costJpy.toLocaleString();
        cellsHtml.push('<div class="gh-hm-tile cal-lv' + d.intensity + '" data-tip="' + esc(tip) + '"></div>');
      }
    }
  }
  const activeDays = days.filter((d) => d.requests > 0);
  const totalReq = activeDays.reduce((s, d) => s + d.requests, 0);
  const avgReq = activeDays.length > 0 ? Math.round(totalReq / activeDays.length) : 0;
  const peakDay = activeDays.reduce((best, d) => (!best || d.requests > best.requests ? d : best), null);
  const maxCostDay = activeDays.reduce((best, d) => (!best || d.costJpy > best.costJpy ? d : best), null);
  return (
    '<div class="gh-hm-wrap">' +
      '<div class="gh-hm-grid" style="grid-template-columns:18px repeat(' + weeks + ', 18px)">' + cellsHtml.join("") + '</div>' +
      '<div class="gh-hm-stats">' +
        '<div class="gh-hm-stat"><div class="muted">稼働日数</div><div class="gh-hm-stat-val">' + activeDays.length + ' / ' + days.length + ' 日</div></div>' +
        '<div class="gh-hm-stat"><div class="muted">稼働日平均</div><div class="gh-hm-stat-val">' + avgReq.toLocaleString() + ' 回/日</div></div>' +
        '<div class="gh-hm-stat"><div class="muted">ピーク日</div><div class="gh-hm-stat-val">' + (peakDay ? esc(peakDay.date.slice(5)) + ' (' + peakDay.requests + '回)' : '-') + '</div></div>' +
        '<div class="gh-hm-stat"><div class="muted">最高日次コスト</div><div class="gh-hm-stat-val">' + (maxCostDay ? '¥' + maxCostDay.costJpy.toLocaleString() : '¥0') + '</div></div>' +
      '</div>' +
    '</div>'
  );
}

function buildSparklineSvg(points, color, unit) {
  if (!points || points.length === 0) return '<div class="muted">データ収集中...</div>';
  const w = 360, h = 136;
  const padL = 48, padR = 12, padT = 10, padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const vals = points.map((p) => p.v);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const yMin = rawMin === rawMax ? Math.max(0, Math.floor(rawMin - 1)) : Math.floor(rawMin * 10) / 10;
  const yMax = rawMin === rawMax ? Math.ceil(rawMax + 1) : Math.ceil(rawMax * 10) / 10;
  const yMid = Number(((yMin + yMax) / 2).toFixed(1));
  const yRange = Math.max(0.001, yMax - yMin);

  const xy = points.map((p, i) => {
    const x = points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
    const y = padT + plotH - ((p.v - yMin) / yRange) * plotH;
    return { x, y, v: p.v, ts: p.ts };
  });

  const yTicks = [
    { val: yMax, y: padT },
    { val: yMid, y: padT + plotH / 2 },
    { val: yMin, y: padT + plotH },
  ];
  const gridHtml = yTicks.map((t) =>
    '<line x1="' + padL + '" y1="' + t.y.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + t.y.toFixed(1) + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="2,3" />' +
    '<text x="' + (padL - 5) + '" y="' + (t.y + 3).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-size="9.5">' + t.val + unit.trim() + '</text>'
  ).join("");

  const xLabels = [];
  if (points.length === 1) {
    xLabels.push({ x: padL + plotW / 2, text: formatAxisTime(points[0].ts), anchor: "middle" });
  } else {
    const midIdx = Math.floor((points.length - 1) / 2);
    xLabels.push({ x: padL, text: formatAxisTime(points[0].ts), anchor: "start" });
    if (points.length >= 3) {
      xLabels.push({ x: padL + plotW / 2, text: formatAxisTime(points[midIdx].ts), anchor: "middle" });
    }
    xLabels.push({ x: w - padR, text: formatAxisTime(points[points.length - 1].ts), anchor: "end" });
  }
  const xAxisHtml = xLabels.map((lx) =>
    '<text x="' + lx.x.toFixed(1) + '" y="' + (h - 6) + '" text-anchor="' + lx.anchor + '" fill="var(--muted)" font-size="9.5">' + esc(lx.text) + '</text>'
  ).join("");

  const polylinePoints = xy.map((p) => p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");
  const areaPoints = xy.length >= 2
    ? (xy[0].x.toFixed(1) + "," + (padT + plotH).toFixed(1) + " " + polylinePoints + " " + xy[xy.length - 1].x.toFixed(1) + "," + (padT + plotH).toFixed(1))
    : "";
  const gradId = "sg-" + Math.abs(String(color + unit).split("").reduce((a, c) => ((a * 31) + c.charCodeAt(0)) | 0, 7));
  const dotsHtml = xy.map((p) => {
    const tip = formatAxisTime(p.ts) + " — " + p.v + unit;
    return '<g class="spark-pt">' +
      '<circle class="spark-hit" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="8" fill="transparent" data-tip="' + esc(tip) + '" />' +
      '<circle class="spark-dot" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="2.8" fill="' + color + '" opacity="0.92" />' +
    '</g>';
  }).join("");

  const latest = vals[vals.length - 1];
  return (
    '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:136px;display:block">' +
      '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="' + color + '" stop-opacity="0.28" />' +
        '<stop offset="100%" stop-color="' + color + '" stop-opacity="0.02" />' +
      '</linearGradient></defs>' +
      gridHtml +
      '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-width="1" />' +
      '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (w - padR) + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-width="1" />' +
      (areaPoints ? '<polygon fill="url(#' + gradId + ')" points="' + areaPoints + '" />' : '') +
      '<polyline fill="none" stroke="' + color + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="' + polylinePoints + '" />' +
      dotsHtml +
      xAxisHtml +
    '</svg>' +
    '<div class="muted">最新: ' + latest + unit + ' / 最小: ' + rawMin + unit + ' / 最大: ' + rawMax + unit + ' (' + points.length + '点)</div>'
  );
}

const DONUT_COLORS = ["#60a5fa", "#a78bfa", "#34d399", "#fbbf24", "#f472b6", "#38bdf8", "#fb923c"];

function buildDonutChartSvg(items, opts) {
  const valid = (items || []).filter((x) => Number(x.value) > 0);
  const total = valid.reduce((s, x) => s + Number(x.value), 0);
  if (valid.length === 0 || total <= 0) {
    return '<div class="muted" style="margin-bottom:8px">グラフ表示対象のデータがありません</div>';
  }
  const sorted = [...valid].sort((a, b) => Number(b.value) - Number(a.value));
  const top = sorted.slice(0, 6);
  const rest = sorted.slice(6);
  if (rest.length > 0) {
    const restVal = rest.reduce((s, x) => s + Number(x.value), 0);
    top.push({
      label: "その他 (" + rest.length + "件)",
      value: restVal,
      tip: "その他 (" + rest.length + "件): " + restVal.toLocaleString() + " " + (opts?.unit || ""),
    });
  }

  const r = 52;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  const slices = top.map((it, idx) => {
    const val = Number(it.value);
    const pct = (val / total) * 100;
    const len = (val / total) * circ;
    const color = DONUT_COLORS[idx % DONUT_COLORS.length];
    const tipText = it.tip || (it.label + ": " + val.toLocaleString() + " " + (opts?.unit || "") + " (" + pct.toFixed(1) + "%)");
    const el = '<circle class="donut-slice" cx="74" cy="74" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="20" stroke-dasharray="' + len.toFixed(2) + ' ' + circ.toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 74 74)" data-tip="' + esc(tipText) + '" />';
    offset += len;
    return { el, color, label: it.label, pct, val, tipText };
  });

  const centerVal = opts?.centerValue != null ? String(opts.centerValue) : total.toLocaleString();
  const centerSub = opts?.centerLabel || "合計";
  const legendHtml = slices.map((s) =>
    '<div class="donut-legend-item" data-tip="' + esc(s.tipText) + '">' +
      '<span class="donut-legend-name"><span class="donut-dot" style="background:' + s.color + '"></span><span>' + esc(s.label) + '</span></span>' +
      '<span class="muted" style="white-space:nowrap">' + s.pct.toFixed(1) + '%</span>' +
    '</div>'
  ).join("");

  return (
    '<div class="donut-wrap">' +
      '<svg class="donut-svg" viewBox="0 0 148 148">' +
        '<circle cx="74" cy="74" r="' + r + '" fill="none" stroke="var(--border)" stroke-width="20" opacity="0.35" />' +
        slices.map((s) => s.el).join("") +
        '<text x="74" y="70" text-anchor="middle" fill="var(--text)" font-size="14" font-weight="700">' + esc(centerVal) + '</text>' +
        '<text x="74" y="88" text-anchor="middle" fill="var(--muted)" font-size="10">' + esc(centerSub) + '</text>' +
      '</svg>' +
      '<div class="donut-legend">' + legendHtml + '</div>' +
    '</div>'
  );
}

function buildMonthlyComboChartSvg(trend) {
  const list = Array.isArray(trend) ? trend : [];
  if (list.length === 0) return '<div class="muted" style="margin-bottom:8px">トレンドデータがありません</div>';
  const w = 560, h = 175;
  const padL = 48, padR = 44, padT = 16, padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxCost = Math.max(1, ...list.map((t) => Number(t.costJpy || 0)));
  const maxReq = Math.max(1, ...list.map((t) => Number(t.requests || 0)));
  const step = plotW / Math.max(1, list.length);
  const barW = Math.min(44, Math.max(16, step * 0.48));

  const gridHtml = [0, 0.5, 1].map((ratio) => {
    const y = padT + plotH * (1 - ratio);
    const costLbl = "¥" + Math.round(maxCost * ratio).toLocaleString();
    const reqLbl = Math.round(maxReq * ratio) + "回";
    return '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="2,3" />' +
      '<text x="' + (padL - 5) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-size="9.5">' + costLbl + '</text>' +
      '<text x="' + (w - padR + 5) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="start" fill="var(--accent2)" font-size="9.5">' + reqLbl + '</text>';
  }).join("");

  const pts = list.map((t, i) => {
    const cx = padL + step * i + step / 2;
    const cost = Number(t.costJpy || 0);
    const req = Number(t.requests || 0);
    const barH = Math.max(2, (cost / maxCost) * plotH);
    const barY = padT + plotH - barH;
    const lineY = padT + plotH - (req / maxReq) * plotH;
    const tip = t.month + "\\n概算コスト: ¥" + cost.toLocaleString() + " ($" + Number(t.costUsd || 0).toFixed(4) + ")\\nリクエスト: " + req.toLocaleString() + " 回 / " + Number(t.totalTokens || 0).toLocaleString() + " tok";
    return { cx, barY, barH, lineY, month: t.month, tip };
  });

  const barsHtml = pts.map((p) =>
    '<rect x="' + (p.cx - barW / 2).toFixed(1) + '" y="' + p.barY.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + p.barH.toFixed(1) + '" rx="5" fill="url(#combo-bar-grad)" opacity="0.88" style="cursor:pointer" data-tip="' + esc(p.tip) + '" />'
  ).join("");
  const poly = pts.map((p) => p.cx.toFixed(1) + "," + p.lineY.toFixed(1)).join(" ");
  const dotsHtml = pts.map((p) =>
    '<g class="spark-pt">' +
      '<circle class="spark-hit" cx="' + p.cx.toFixed(1) + '" cy="' + p.lineY.toFixed(1) + '" r="9" fill="transparent" data-tip="' + esc(p.tip) + '" />' +
      '<circle class="spark-dot" cx="' + p.cx.toFixed(1) + '" cy="' + p.lineY.toFixed(1) + '" r="3.6" fill="var(--accent2)" stroke="var(--card)" stroke-width="1.5" />' +
    '</g>'
  ).join("");
  const labelsHtml = pts.map((p) =>
    '<text x="' + p.cx.toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" fill="var(--muted)" font-size="10">' + esc(p.month) + '</text>'
  ).join("");

  return (
    '<div style="margin-bottom:10px">' +
      '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;max-height:190px;display:block">' +
        '<defs><linearGradient id="combo-bar-grad" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="var(--accent)" stop-opacity="0.95" />' +
          '<stop offset="100%" stop-color="var(--accent)" stop-opacity="0.28" />' +
        '</linearGradient></defs>' +
        gridHtml + barsHtml +
        (pts.length >= 2 ? '<polyline fill="none" stroke="var(--accent2)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" points="' + poly + '" />' : '') +
        dotsHtml + labelsHtml +
      '</svg>' +
      '<div class="row muted" style="font-size:0.74rem;justify-content:flex-end;gap:12px">' +
        '<span><span class="donut-dot" style="display:inline-block;background:var(--accent);margin-right:4px"></span>棒: 概算コスト (¥)</span>' +
        '<span><span class="donut-dot" style="display:inline-block;background:var(--accent2);margin-right:4px"></span>線: リクエスト数</span>' +
      '</div>' +
    '</div>'
  );
}

function buildHostResourceCardHtml(showSettingsLink) {
  const hr = state.reliability?.hostResources;
  if (!hr || !hr.current) {
    return '<div class="card"><h2>🖥️ 自宅サブ PC リソース監視（CPU・メモリ・SSD）</h2><div class="muted">リソース情報を読み込み中...</div></div>';
  }
  const cur = hr.current;
  const host = hr.host || {};
  const cfg = hr.config || {};
  const hist = Array.isArray(hr.history) ? hr.history : [cur];
  const alerts = hr.alerts || { cpu: false, memory: false, disk: false, activeMessages: [] };
  const hasAlert = Boolean(alerts.cpu || alerts.memory || alerts.disk);
  const statusBadge = hasAlert
    ? '<span class="badge open">🚨 異常検知: ' + esc((alerts.activeMessages || []).join(" / ")) + '</span>'
    : '<span class="badge ok">🟢 正常稼働</span>';
  const cpuPct = Math.round(Number(cur.cpuPct || 0));
  const memPct = Math.round(Number(cur.memUsedPct || 0));
  const diskPct = Math.round(Number(cur.diskUsedPct || 0));
  const ringsHtml =
    '<div class="mem-rings">' +
      buildRingGaugeSvg(
        cpuPct,
        "CPU 使用率",
        Number(cur.cpuPct || 0).toFixed(1) + "%",
        alerts.cpu ? "🔴 高負荷 (しきい値 " + (cfg.cpuThresholdPct ?? 85) + "%)" : cpuPct >= 70 ? "🟡 やや高め" : "🟢 安定",
        esc(host.cpuModel || "CPU") + " (" + (host.cpuCores || 1) + "コア)",
      ) +
      buildRingGaugeSvg(
        memPct,
        "物理メモリ使用率",
        cur.memUsedGb + " / " + cur.memTotalGb + " GB",
        alerts.memory ? "🔴 逼迫 (しきい値 " + (cfg.memoryThresholdPct ?? 85) + "%)" : memPct >= 75 ? "🟡 やや高め" : "🟢 余裕あり",
        "サブ PC 物理メモリ: " + cur.memUsedGb + " GB 使用 / " + cur.memTotalGb + " GB (" + cur.memUsedPct + "%)",
      ) +
      buildRingGaugeSvg(
        diskPct,
        "SSD 使用率 (" + (cur.diskMount || "-") + ")",
        "空き " + cur.diskFreeGb + " GB / " + cur.diskTotalGb + " GB",
        alerts.disk ? "🔴 空き容量不足 (下限 " + (cfg.diskFreeMinGb ?? 10) + " GB)" : diskPct >= 80 ? "🟡 残量注意" : "🟢 十分",
        "ドライブ " + (cur.diskMount || "-") + ": 使用 " + cur.diskUsedGb + " GB / 空き " + cur.diskFreeGb + " GB / 合計 " + cur.diskTotalGb + " GB",
      ) +
    '</div>';
  const cpuSvg = buildSparklineSvg(hist.map((p) => ({ v: p.cpuPct, ts: p.ts })), "var(--accent)", "%");
  const memSvg = buildSparklineSvg(hist.map((p) => ({ v: p.memUsedPct, ts: p.ts })), "var(--warn)", "%");
  const diskSvg = buildSparklineSvg(hist.map((p) => ({ v: p.diskFreeGb, ts: p.ts })), "var(--ok)", " GB");
  const settingsBtn = showSettingsLink
    ? '<button type="button" onclick="opsSubTab=\\'access\\';showTab(\\'ops\\')">⚙️ アラート設定</button>'
    : '';
  return (
    '<div id="ov-host-resources-card" class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap">' +
        '<div>' +
          '<h2 style="margin:0">🖥️ 自宅サブ PC リソース監視（CPU・メモリ・SSD）</h2>' +
          '<div class="muted" style="font-size:0.78rem">' +
            esc(host.hostname || "localhost") + ' ・ ' + esc(host.platform || "") + ' (' + esc(host.arch || "") + ') ・ ' + (host.cpuCores || 1) + 'コア ・ 1分サンプリング（直近 ' + hist.length + ' 点）' +
          '</div>' +
        '</div>' +
        '<div class="row" style="gap:6px">' + statusBadge + settingsBtn + '</div>' +
      '</div>' +
      ringsHtml +
      '<div class="grid">' +
        '<div><div class="muted">CPU 使用率 (%)</div>' + cpuSvg + '</div>' +
        '<div><div class="muted">物理メモリ使用率 (%)</div>' + memSvg + '</div>' +
        '<div><div class="muted">SSD 空き容量 (GB)</div>' + diskSvg + '</div>' +
      '</div>' +
    '</div>'
  );
}

function renderOverview() {
  const o = state.overview;
  const cbRows = o.circuitBreakers.length === 0
    ? '<tr><td colspan="5" class="muted">まだ外部 API ポーリング履歴はありません</td></tr>'
    : o.circuitBreakers.map((c) => '<tr>' +
        '<td><code>' + esc(c.key) + '</code></td>' +
        '<td><span class="badge ' + (c.state === "open" ? "open" : "ok") + '">' + esc(c.state.toUpperCase()) + '</span></td>' +
        '<td>' + c.consecutiveFailures + '回 / スキップ ' + c.totalSkipped + '回</td>' +
        '<td class="muted">' + esc(c.lastErrorMessage || "-") + '</td>' +
        '<td><button onclick="resetBreaker(\\'' + esc(c.key) + '\\')">リセット</button></td>' +
      '</tr>').join("");
  const permRows = (o.permissionChecks || []).length === 0
    ? '<tr><td colspan="2" class="muted">参加サーバーなし / 未取得</td></tr>'
    : o.permissionChecks.map((p) => '<tr><td>' + esc(p.guildName) + '</td><td>' + (p.missing.length === 0 ? '<span class="badge ok">✅ すべて OK</span>' : '<span class="badge open">⚠️ 不足: ' + esc(p.missing.join("・")) + '</span>') + '</td></tr>').join("");
  const allChPerms = (o.channelPermissionChecks || []).filter((c) => !globalGuildFilter || c.guildId === globalGuildFilter);
  const chPermMissingCount = allChPerms.filter((c) => (c.missing || []).length > 0).length;
  const chPermOkCount = allChPerms.length - chPermMissingCount;
  const pmq = (permMatrixQuery || "").trim().toLowerCase();
  const filteredChPerms = allChPerms.filter((c) => {
    if (permMatrixOnlyMissing && (c.missing || []).length === 0) return false;
    if (permMatrixKind !== "all" && c.channelKind !== permMatrixKind) return false;
    if (pmq && !(c.guildName + " " + c.channelName + " " + (c.missing || []).join(" ")).toLowerCase().includes(pmq)) return false;
    return true;
  });
  const renderPermCell = (v) =>
    v === null || v === undefined
      ? '<td style="text-align:center;opacity:0.35">—</td>'
      : v
        ? '<td style="text-align:center;color:var(--ok)">✅</td>'
        : '<td style="text-align:center;color:#ff6b6b;background:rgba(239,68,68,0.14);font-weight:700">❌</td>';
  const chPermRows = filteredChPerms.length === 0
    ? '<tr><td colspan="11" class="muted">' + (allChPerms.length === 0 ? 'チャンネル権限データ未取得（Bot 接続後に自動診断されます）' : '条件に一致するチャンネルはありません') + '</td></tr>'
    : filteredChPerms.slice(0, 120).map((c) => {
        const ck = c.checks || {};
        const hasMissing = (c.missing || []).length > 0;
        const kindBadge = c.channelKind === "voice" ? '🎙️' : '💬';
        const impactText = hasMissing
          ? '<span class="badge open">⚠️ ' + esc((c.missing || []).join("・")) + '</span><div class="muted" style="font-size:0.74rem;margin-top:2px">' + esc((c.affectedFeatures || []).join(" / ")) + '</div>'
          : '<span class="badge ok">✅ OK</span>';
        return '<tr>' +
          '<td><strong>' + esc(c.guildName) + '</strong></td>' +
          '<td>' + kindBadge + ' ' + esc(c.channelName) + '</td>' +
          renderPermCell(ck.view) +
          renderPermCell(ck.send) +
          renderPermCell(ck.embed) +
          renderPermCell(ck.attach) +
          renderPermCell(ck.thread) +
          renderPermCell(ck.connect) +
          renderPermCell(ck.speak) +
          renderPermCell(ck.move) +
          '<td>' + impactText + '</td>' +
        '</tr>';
      }).join("");
  const chPermMatrixHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">🔬 Bot 権限マトリクス診断（チャンネル別チェッカー）</h2><div class="muted" style="font-size:0.8rem">全テキスト／ボイスチャンネルの権限オーバーライドを含めて診断し、動かない原因を即特定します。</div></div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
          '<span class="badge">対象 ' + allChPerms.length + 'ch</span>' +
          '<span class="badge ok">✅ OK ' + chPermOkCount + 'ch</span>' +
          '<span class="badge ' + (chPermMissingCount > 0 ? 'open' : 'ok') + '">⚠️ 不足あり ' + chPermMissingCount + 'ch</span>' +
        '</div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px;gap:6px;flex-wrap:wrap">' +
        '<button type="button" class="' + (permMatrixOnlyMissing ? 'active' : '') + '" onclick="permMatrixOnlyMissing=!permMatrixOnlyMissing;render()">⚠️ 不足ありのみ (' + chPermMissingCount + ')</button>' +
        '<button type="button" class="' + (permMatrixKind === 'all' ? 'active' : '') + '" onclick="permMatrixKind=\\'all\\';render()">すべて</button>' +
        '<button type="button" class="' + (permMatrixKind === 'text' ? 'active' : '') + '" onclick="permMatrixKind=\\'text\\';render()">💬 テキスト</button>' +
        '<button type="button" class="' + (permMatrixKind === 'voice' ? 'active' : '') + '" onclick="permMatrixKind=\\'voice\\';render()">🎙️ ボイス</button>' +
        '<input value="' + esc(permMatrixQuery) + '" placeholder="サーバー名・チャンネル名・不足権限で絞り込み..." style="flex:1;min-width:200px" oninput="permMatrixQuery=this.value;render()" />' +
      '</div>' +
      '<div style="overflow-x:auto"><table><thead><tr>' +
        '<th>サーバー</th><th>チャンネル</th><th style="text-align:center">閲覧</th><th style="text-align:center">送信</th><th style="text-align:center">Embed</th><th style="text-align:center">添付</th><th style="text-align:center">スレッド</th><th style="text-align:center">VC接続</th><th style="text-align:center">発言</th><th style="text-align:center">移動</th><th>診断結果 / 影響機能</th>' +
      '</tr></thead><tbody>' + chPermRows + '</tbody></table></div>' +
      (filteredChPerms.length > 120 ? '<div class="muted" style="font-size:0.76rem;margin-top:6px">※ 表示上限 120 件（全 ' + filteredChPerms.length + ' 件中・検索や「不足ありのみ」で絞り込めます）</div>' : '') +
    '</div>';
  const env = o.environment || {};
  const envChecklist = env.checklist || [];
  const envConfiguredCount = envChecklist.filter((c) => c.configured).length;
  const envRows = envChecklist.length === 0
    ? '<tr><td colspan="4" class="muted">情報なし</td></tr>'
    : envChecklist.map((c) => '<tr>' +
        '<td><code>' + esc(c.key) + '</code>' + (c.secret ? ' <span class="badge warn">🔒 マスク</span>' : '') + (c.required ? ' <span class="badge open">必須</span>' : '') + '</td>' +
        '<td>' + (c.configured ? '<span class="badge ok">✅ 設定済み</span>' : '<span class="badge">⚪ 未設定</span>') + '</td>' +
        '<td><code>' + esc(c.displayValue) + '</code></td>' +
        '<td class="muted">' + esc(c.hint) + '</td>' +
      '</tr>').join("");
  const mh = o.metricsHistory || [];
  const rssSvg = buildSparklineSvg(mh.map((p) => ({ v: p.rssMb, ts: p.ts })), "var(--accent)", " MB");
  const heapSvg = buildSparklineSvg(mh.map((p) => ({ v: p.heapMb, ts: p.ts })), "var(--ok)", " MB");
  const pingSvg = buildSparklineSvg(mh.map((p) => ({ v: p.pingMs, ts: p.ts })), "var(--warn)", " ms");
  const rawActs = (o.recentActivities || []).map((a) => ({
    ts: Number(a.ts || 0),
    kind: a.kind || "system",
    guildName: a.guildName || "",
    channelName: a.channelName || "",
    userName: a.userName || "",
    summary: a.summary || "",
  }));
  const auditActs = (state.audit?.entries || []).slice(0, 12).map((a) => ({
    ts: Number(a.ts || 0),
    kind: "audit",
    guildName: "ダッシュボード",
    channelName: "",
    userName: a.actor || "admin",
    summary: (a.action || "操作") + (a.detail ? " — " + a.detail : ""),
  }));
  const acts = rawActs.concat(auditActs).sort((a, b) => b.ts - a.ts).slice(0, 50);
  const actKinds = [...new Set(acts.map((a) => a.kind).filter(Boolean))];
  const actGuilds = [...new Set(acts.map((a) => a.guildName).filter(Boolean))];
  const filteredActs = acts.filter((a) =>
    (!actKindFilter || a.kind === actKindFilter) &&
    (!actGuildFilter || a.guildName === actGuildFilter)
  );
  const actKindOpts = ['<option value="">全種別</option>']
    .concat(actKinds.map((k) => '<option value="' + esc(k) + '"' + (actKindFilter === k ? " selected" : "") + '>' + esc(k) + '</option>'))
    .join("");
  const actGuildOpts = ['<option value="">全サーバー</option>']
    .concat(actGuilds.map((g) => '<option value="' + esc(g) + '"' + (actGuildFilter === g ? " selected" : "") + '>' + esc(g) + '</option>'))
    .join("");
  const prevActCutoff = lastRenderedActivityTs;
  const maxActTs = acts.length > 0 ? acts[0].ts : 0;
  if (maxActTs > lastRenderedActivityTs) lastRenderedActivityTs = maxActTs;
  const dotClassForKind = (k) => {
    const s = String(k || "").toLowerCase();
    if (s.includes("err") || s.includes("fail")) return "err";
    if (s.includes("warn") || s.includes("alert") || s.includes("monitor")) return "warn";
    if (s === "audit") return "audit";
    if (s.includes("command") || s.includes("chat") || s.includes("ai")) return "ok";
    return "";
  };
  const actRows = filteredActs.length === 0
    ? '<tr><td colspan="4" class="muted">該当するアクティビティはありません</td></tr>'
    : filteredActs.slice(0, 30).map((a) => '<tr>' +
        '<td class="muted" style="white-space:nowrap">' + esc(formatAxisTime(a.ts)) + '</td>' +
        '<td><span class="badge ok">' + esc(a.kind) + '</span></td>' +
        '<td>' + esc(a.guildName) + (a.channelName ? ' / #' + esc(a.channelName) : '') + (a.userName ? '<div class="muted">' + esc(a.userName) + '</div>' : '') + '</td>' +
        '<td><code>' + esc(a.summary) + '</code></td>' +
      '</tr>').join("");
  const actTimelineHtml = filteredActs.length === 0
    ? '<div class="muted">該当するアクティビティはありません</div>'
    : '<div class="timeline-list">' + filteredActs.slice(0, 24).map((a) => {
        const isNew = prevActCutoff > 0 && a.ts > prevActCutoff;
        const dotCls = dotClassForKind(a.kind);
        const badgeCls = dotCls === "err" ? "open" : dotCls === "warn" ? "warn" : "ok";
        return '<div class="tl-item' + (isNew ? ' tl-new' : '') + '">' +
          '<span class="tl-dot ' + dotCls + '"></span>' +
          '<div class="tl-main">' +
            '<div class="tl-meta">' +
              '<span class="badge ' + badgeCls + '">' + esc(a.kind) + '</span>' +
              '<strong>' + esc(a.guildName || "-") + (a.channelName ? ' / #' + esc(a.channelName) : '') + '</strong>' +
              (a.userName ? '<span class="muted">by ' + esc(a.userName) + '</span>' : '') +
            '</div>' +
            '<div class="tl-summary"><code>' + esc(a.summary) + '</code></div>' +
          '</div>' +
          '<div class="tl-time" title="' + esc(formatAxisTime(a.ts)) + '">' + esc(formatRelativeTime(a.ts) || formatAxisTime(a.ts)) + '</div>' +
        '</div>';
      }).join("") + '</div>';
function formatUptimeHuman(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return d + "日 " + h + "時間 " + m + "分";
  if (h > 0) return h + "時間 " + m + "分";
  return m + "分";
}

function renderOverviewHero(o) {
  const u = state.usage || {};
  const alerts = typeof collectDashboardAlerts === "function" ? collectDashboardAlerts() : [];
  const criticalCount = alerts.filter((a) => a.level === "critical").length;
  const alertCount = alerts.length;
  const hasBudget = Boolean(u.budgetJpy && u.budgetJpy > 0);
  const rawPct = hasBudget ? Number(u.budgetPercent || 0) : 0;
  const clampedPct = Math.max(0, Math.min(100, rawPct));
  const ringR = 25;
  const ringCirc = 2 * Math.PI * ringR;
  const ringDash = hasBudget ? (clampedPct / 100) * ringCirc : ringCirc * 0.25;
  const ringColor = rawPct >= 100 ? "var(--err)" : rawPct >= 80 ? "var(--warn)" : "var(--ok)";
  const botName = o.client?.botTag || "Discord Gemini Bot";
  const ringTip = hasBudget
    ? "今月予算進捗: ¥" + (u.costJpy || 0).toLocaleString() + " / ¥" + u.budgetJpy.toLocaleString() + " (" + rawPct + "%)"
    : "今月概算コスト: ¥" + (u.costJpy || 0).toLocaleString() + "（月間予算未設定）";

  return (
    '<div class="hero-banner">' +
      '<div class="hero-left">' +
        '<div class="hero-title-row">' +
          '<span class="pulse-dot" title="オンライン稼働中"></span>' +
          '<span class="hero-title">' + esc(botName) + '</span>' +
          '<span class="badge ok">ONLINE</span>' +
          '<span class="muted">連続稼働: <strong>' + esc(formatUptimeHuman(o.uptimeSec)) + '</strong></span>' +
        '</div>' +
        '<div class="hero-meta">' +
          '<span class="badge">🏠 ' + (o.client?.guilds ?? 0) + ' サーバー</span>' +
          '<span class="badge">📡 Ping ' + (o.client?.pingMs ?? 0) + ' ms</span>' +
          '<span class="badge">⏱️ ジョブ ' + (o.schedulers?.length ?? 0) + ' 件</span>' +
          '<button type="button" style="padding:3px 9px;font-size:0.76rem" onclick="toggleAlertCenter()">' +
            (criticalCount > 0 ? '🔴 要対応 ' + alertCount + ' 件' : alertCount > 0 ? '🟡 アラート ' + alertCount + ' 件' : '✅ 異常なし') +
          '</button>' +
          '<button type="button" style="padding:3px 9px;font-size:0.76rem" onclick="exportMonthlyReportMarkdown(\\'download\\')" title="月次運用レポートを Markdown ダウンロード">📄 レポート</button>' +
          '<button type="button" style="padding:3px 9px;font-size:0.76rem" onclick="openShortcutsModal()" title="キーボードショートカット (?)">⌨️ ?</button>' +
        '</div>' +
      '</div>' +
      '<div class="hero-ring-wrap" data-tip="' + esc(ringTip) + '">' +
        '<svg class="hero-ring-svg" viewBox="0 0 64 64">' +
          '<circle cx="32" cy="32" r="' + ringR + '" fill="none" stroke="var(--border)" stroke-width="6" opacity="0.45" />' +
          '<circle cx="32" cy="32" r="' + ringR + '" fill="none" stroke="' + ringColor + '" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + ringDash.toFixed(1) + ' ' + ringCirc.toFixed(1) + '" transform="rotate(-90 32 32)" />' +
          '<text x="32" y="36" text-anchor="middle" fill="var(--text)" font-size="12" font-weight="800">' + (hasBudget ? Math.round(rawPct) + "%" : "¥" + (u.costJpy || 0).toLocaleString()) + '</text>' +
        '</svg>' +
        '<div>' +
          '<div class="muted" style="font-size:0.74rem">今月 API コスト</div>' +
          '<div style="font-size:1.05rem;font-weight:800;font-variant-numeric:tabular-nums">¥' + (u.costJpy || 0).toLocaleString() + '</div>' +
          '<div class="muted" style="font-size:0.72rem">' + (hasBudget ? '予算 ¥' + u.budgetJpy.toLocaleString() : '予算未設定') + '</div>' +
        '</div>' +
      '</div>' +
    '</div>'
  );
}

function calcBotHealthScore(o) {
  let score = 100;
  const reasons = [];
  const openCb = (o.circuitBreakers || []).filter((c) => c.state === "open").length;
  if (openCb > 0) {
    const pen = Math.min(30, openCb * 15);
    score -= pen;
    reasons.push({ level: "open", text: "🔌 サーキットブレーカー Open (" + openCb + "件) -" + pen });
  }
  const errSch = (o.schedulers || []).filter((s) => s.status === "error" || (s.consecutiveErrors || 0) > 0).length;
  if (errSch > 0) {
    const pen = Math.min(24, errSch * 12);
    score -= pen;
    reasons.push({ level: "open", text: "⏱️ スケジューラーエラー (" + errSch + "件) -" + pen });
  }
  const permWarn = (o.permissionChecks || []).filter((p) => (p.missing || []).length > 0).length;
  if (permWarn > 0) {
    const pen = Math.min(20, permWarn * 10);
    score -= pen;
    reasons.push({ level: "warn", text: "🔍 権限不足サーバー (" + permWarn + "件) -" + pen });
  }
  const errCount = Number(state.logs?.errorCount || 0);
  if (errCount > 0) {
    const pen = errCount > 20 ? 20 : errCount > 5 ? 12 : 5;
    score -= pen;
    reasons.push({ level: errCount > 5 ? "open" : "warn", text: "🪵 直近エラー (" + errCount + "件) -" + pen });
  }
  const ping = Number(o.client?.pingMs ?? 0);
  if (ping > 300) {
    score -= 6;
    reasons.push({ level: "warn", text: "📡 高レイテンシ (" + ping + "ms) -6" });
  }
  score = Math.max(0, Math.min(100, score));
  const grade = score >= 85 ? { label: "絶好調", color: "var(--ok)", cls: "ok" }
    : score >= 60 ? { label: "注意", color: "var(--warn)", cls: "warn" }
    : { label: "要対応", color: "var(--err)", cls: "open" };
  return { score, grade, reasons };
}

function renderHealthScoreCard(o) {
  const hs = calcBotHealthScore(o);
  const r = 54;
  const semi = Math.PI * r;
  const fillLen = (hs.score / 100) * semi;
  const reasonHtml = hs.reasons.length === 0
    ? '<span class="badge ok">✅ 全項目クリーン（減点なし）</span>'
    : hs.reasons.map((x) => '<span class="badge ' + x.level + '">' + esc(x.text) + '</span>').join(" ");
  return (
    '<div class="card">' +
      '<h2>🩺 Bot 総合ヘルススコア</h2>' +
      '<div class="health-gauge-card">' +
        '<svg class="health-gauge-svg" viewBox="0 0 148 90" data-tip="Bot 総合ヘルススコア: ' + hs.score + ' / 100 点 (' + esc(hs.grade.label) + ')">' +
          '<path d="M 20 76 A 54 54 0 0 1 128 76" fill="none" stroke="var(--border)" stroke-width="12" stroke-linecap="round" opacity="0.4" />' +
          '<path d="M 20 76 A 54 54 0 0 1 128 76" fill="none" stroke="' + hs.grade.color + '" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + fillLen.toFixed(1) + ' ' + semi.toFixed(1) + '" />' +
          '<text x="74" y="64" text-anchor="middle" fill="var(--text)" font-size="24" font-weight="800">' + hs.score + '</text>' +
          '<text x="74" y="81" text-anchor="middle" fill="' + hs.grade.color + '" font-size="11" font-weight="700">' + esc(hs.grade.label) + ' / 100</text>' +
        '</svg>' +
        '<div style="flex:1;min-width:200px">' +
          '<div class="muted" style="margin-bottom:6px">サーキットブレーカー・スケジューラー・権限・直近エラー・Ping から自動算出</div>' +
          '<div class="row">' + reasonHtml + '</div>' +
        '</div>' +
      '</div>' +
    '</div>'
  );
}

  const rssSeries = mh.map((p) => p.rssMb);
  const pingSeries = mh.map((p) => p.pingMs);
  const rssDelta = rssSeries.length >= 2 ? buildDeltaBadge(rssSeries[rssSeries.length - 1], rssSeries[0], true) : "";
  const pingDelta = pingSeries.length >= 2 ? buildDeltaBadge(pingSeries[pingSeries.length - 1], pingSeries[0], true) : "";
  const schOkCnt = (o.schedulers || []).filter((s) => s.status !== "error").length;

  const heapLimitMb = Math.max(Number(o.memoryMb.heapLimit || o.memoryMb.heapTotal || 0), Number(o.memoryMb.heapUsed || 1));
  const heapPct = Math.round((Number(o.memoryMb.heapUsed || 0) / heapLimitMb) * 100);
  const rssRefMb = 512;
  const rssPct = Math.min(100, Math.round((Number(o.memoryMb.rss || 0) / rssRefMb) * 100));
  const memRingsHtml =
    '<div class="mem-rings">' +
      buildRingGaugeSvg(
        heapPct,
        "V8 Heap 使用率",
        o.memoryMb.heapUsed + " / " + Math.round(heapLimitMb).toLocaleString() + " MB",
        heapPct >= 85 ? "🔴 高負荷（掃除推奨）" : heapPct >= 70 ? "🟡 やや高め" : "🟢 余裕あり",
        "Heap Used: " + o.memoryMb.heapUsed + " MB / Heap Limit: " + Math.round(heapLimitMb).toLocaleString() + " MB (" + heapPct + "%)｜確保済み Heap Total: " + Number(o.memoryMb.heapTotal || 0).toFixed(1) + " MB",
      ) +
      buildRingGaugeSvg(
        rssPct,
        "RSS メモリ（512MB 基準）",
        o.memoryMb.rss + " MB",
        rssPct >= 85 ? "🔴 メモリ使用量多め" : rssPct >= 70 ? "🟡 注意ライン" : "🟢 安定稼働",
        "プロセス常駐メモリ (RSS): " + o.memoryMb.rss + " MB（512MB 目安に対して " + rssPct + "%）",
      ) +
    '</div>';

  const cmp = o.guildComparison || { month: "", guilds: [] };
  const cmpGuilds = cmp.guilds || [];
  const cmpMaxReq = Math.max(1, ...cmpGuilds.map((g) => g.monthlyRequests || 0));
  const cmpRows = cmpGuilds.length === 0
    ? '<tr><td colspan="7" class="muted">比較対象のサーバーがありません</td></tr>'
    : cmpGuilds.map((g) => {
        const reqPct = Math.round(((g.monthlyRequests || 0) / cmpMaxReq) * 100);
        const covBadge = g.configCoveragePct === 100 ? "ok" : g.configCoveragePct >= 50 ? "warn" : "open";
        const aiBadge = g.aiDisabled ? '<span class="badge open">⏸️ 停止</span>' : '<span class="badge ok">🟢 ON</span>';
        const permBadge = g.missingPermissions > 0 ? '<span class="badge open">⚠️ 不足 ' + g.missingPermissions + '</span>' : '<span class="badge ok">✅ OK</span>';
        return '<tr>' +
          '<td><button type="button" style="padding:2px 8px;font-size:0.8rem" title="クリックでこのサーバーに絞り込み" onclick="onGlobalGuildFilterChange(\\'' + esc(g.guildId) + '\\')"><strong>' + esc(g.guildName) + '</strong></button><div class="muted" style="font-size:0.72rem"><code>' + esc(g.guildId) + '</code></div></td>' +
          '<td><strong>' + (g.monthlyRequests || 0).toLocaleString() + '</strong> 回 <span class="muted">(' + (g.activeUsers || 0) + '人)</span><div class="bar-bg" style="margin-top:4px"><div class="bar-fill" style="width:' + reqPct + '%"></div></div></td>' +
          '<td style="white-space:nowrap"><strong>¥' + (g.monthlyCostJpy || 0).toLocaleString() + '</strong><div class="muted" style="font-size:0.72rem">' + (g.monthlyTokens || 0).toLocaleString() + ' tok</div></td>' +
          '<td><span class="badge ' + covBadge + '">' + g.configEnabled + '/' + g.configTotal + ' (' + g.configCoveragePct + '%)</span></td>' +
          '<td class="muted" style="font-size:0.78rem">🎂' + g.birthdays + ' / ⚡' + g.triggers + ' / 📅' + g.events + ' / 📮' + g.suggestions + ' / ⭐' + g.quotes + '</td>' +
          '<td>' + aiBadge + '</td>' +
          '<td>' + permBadge + '</td>' +
        '</tr>';
      }).join("");
  const guildCompareCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2 style="margin:0">🏢 複数サーバー横並び比較 (' + cmpGuilds.length + 'サーバー' + (cmp.month ? ' / ' + esc(cmp.month) : '') + ')</h2>' +
        '<span class="muted" style="font-size:0.78rem">サーバー名クリックで全タブをそのサーバーに絞り込み</span>' +
      '</div>' +
      '<table><thead><tr><th>サーバー</th><th>今月 AI 利用 / 人数</th><th>推定コスト / トークン</th><th>機能設定充足率</th><th>コミュニティ</th><th>AI課金</th><th>権限</th></tr></thead><tbody>' + cmpRows + '</tbody></table>' +
    '</div>';

  const ovSub = overviewSubTab || "summary";
  const showOvSummary = ovSub === "summary" || ovSub === "all";
  const showOvMonitor = ovSub === "monitor" || ovSub === "all";
  const showOvEnv = ovSub === "env" || ovSub === "all";
  const openBreakerCnt = (o.circuitBreakers || []).filter((c) => c.state === "open").length;
  const ovSubtabsHtml =
    '<div id="overview-subtabs" class="subtabs" role="tablist" aria-label="概要セクション切替">' +
      '<button type="button" role="tab" aria-selected="' + (ovSub === "summary") + '" class="subtab-btn' + (ovSub === "summary" ? " active" : "") + '" onclick="setOverviewSubTab(\\'summary\\')">📊 サマリー＆ヘルス<span class="subtab-badge">' + cmpGuilds.length + '鯖</span></button>' +
      '<button type="button" role="tab" aria-selected="' + (ovSub === "monitor") + '" class="subtab-btn' + (ovSub === "monitor" ? " active" : "") + '" onclick="setOverviewSubTab(\\'monitor\\')">📡 リソース・障害・活動' + (openBreakerCnt > 0 ? '<span class="subtab-badge">' + openBreakerCnt + '</span>' : '') + '</button>' +
      '<button type="button" role="tab" aria-selected="' + (ovSub === "env") + '" class="subtab-btn' + (ovSub === "env" ? " active" : "") + '" onclick="setOverviewSubTab(\\'env\\')">🔧 環境・権限診断<span class="subtab-badge">' + envConfiguredCount + '/' + envChecklist.length + '</span></button>' +
      '<button type="button" role="tab" aria-selected="' + (ovSub === "all") + '" class="subtab-btn' + (ovSub === "all" ? " active" : "") + '" onclick="setOverviewSubTab(\\'all\\')">📋 すべて表示</button>' +
    '</div>';

  return (
    ovSubtabsHtml +
    (showOvSummary ? (
      (isOverviewWidgetVisible("hero") ? renderOverviewHero(o) : "") +
      (isOverviewWidgetVisible("health") ? renderHealthScoreCard(o) : "") +
      (isOverviewWidgetVisible("kpi") ? (
      '<div class="grid">' +
        '<div class="card kpi-drill" onclick="showTab(\\'ops\\')" title="クリックしてバックアップ・操作タブへ"><div class="kpi-head"><div class="muted">稼働時間</div><span class="kpi-drill-hint">操作タブ →</span></div><div class="kpi" data-countup="' + Math.floor(o.uptimeSec / 60) + '" data-suffix=" 分">' + Math.floor(o.uptimeSec / 60).toLocaleString() + ' 分</div><div class="muted" style="margin-top:4px">' + esc(formatUptimeHuman(o.uptimeSec)) + '</div></div>' +
        '<div class="card kpi-drill" onclick="jumpToOverviewResources()" title="クリックしてリソース推移へ"><div class="kpi-head"><div class="muted">メモリ (RSS / Heap)</div>' + (rssDelta || '<span class="kpi-drill-hint">推移 →</span>') + '</div><div class="kpi"><span data-countup="' + o.memoryMb.rss + '">' + o.memoryMb.rss + '</span> / ' + o.memoryMb.heapUsed + ' MB</div>' + buildMiniSparklineSvg(rssSeries, "var(--accent)") + '</div>' +
        '<div class="card kpi-drill" onclick="showTab(\\'guildadmin\\')" title="クリックしてサーバー管理タブへ"><div class="kpi-head"><div class="muted">参加サーバー / Ping</div>' + (pingDelta || '<span class="kpi-drill-hint">管理 →</span>') + '</div><div class="kpi">' + o.client.guilds + ' / <span data-countup="' + o.client.pingMs + '" data-suffix=" ms">' + o.client.pingMs + ' ms</span></div>' + buildMiniSparklineSvg(pingSeries, "var(--warn)") + '</div>' +
        '<div class="card kpi-drill" onclick="showTab(\\'logs\\')" title="クリックしてログビューアへ"><div class="kpi-head"><div class="muted">稼働スケジューラ</div><span class="badge ok">正常 ' + schOkCnt + '/' + o.schedulers.length + '</span></div><div class="kpi" data-countup="' + o.schedulers.length + '" data-suffix=" 件">' + o.schedulers.length + ' 件</div><div class="muted" style="margin-top:4px">全定期ジョブを監視中 <span class="kpi-drill-hint">ログ →</span></div></div>' +
      '</div>'
      ) : "") +
      (isOverviewWidgetVisible("billing") ? renderGeminiBillingCard("ov") : "") +
      guildCompareCardHtml
    ) : "") +
    (showOvMonitor ? (
      (isOverviewWidgetVisible("resources") ? (
      '<div id="ov-resources-card" class="card"><div class="row" style="justify-content:space-between"><h2>📈 リソース推移（30秒サンプリング・直近60点）</h2><button onclick="runMemoryCleanup()">🧹 今すぐインメモリ掃除</button></div>' +
        memRingsHtml +
        '<div class="grid">' +
          '<div><div class="muted">RSS メモリ</div>' + rssSvg + '</div>' +
          '<div><div class="muted">Heap 使用量</div>' + heapSvg + '</div>' +
          '<div><div class="muted">Discord Ping</div>' + pingSvg + '</div>' +
        '</div>' +
      '</div>' +
      buildHostResourceCardHtml(true)
      ) : "") +
      (isOverviewWidgetVisible("breakers") ? (
      '<div class="card"><div class="row" style="justify-content:space-between"><h2>🔌 外部 API サーキットブレーカー</h2><button onclick="resetBreaker()">全リセット</button></div>' +
      '<table><thead><tr><th>キー</th><th>状態</th><th>失敗 / スキップ</th><th>直近エラー</th><th>操作</th></tr></thead><tbody>' + cbRows + '</tbody></table></div>'
      ) : "") +
      (isOverviewWidgetVisible("timeline") ? (
      '<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:10px"><h2>⚡ リアルタイム・アクティビティタイムライン (' + filteredActs.length + ' / ' + acts.length + '件)</h2><div class="row"><button type="button" class="' + (actViewMode === "timeline" ? "active" : "") + '" onclick="actViewMode=\\'timeline\\';render()">🕒 タイムライン</button><button type="button" class="' + (actViewMode === "table" ? "active" : "") + '" onclick="actViewMode=\\'table\\';render()">📋 テーブル</button><select onchange="actKindFilter=this.value;render()">' + actKindOpts + '</select><select onchange="actGuildFilter=this.value;render()">' + actGuildOpts + '</select></div></div>' +
        (actViewMode === "timeline"
          ? actTimelineHtml
          : '<table><thead><tr><th>時刻</th><th>種別</th><th>場所・ユーザー</th><th>内容</th></tr></thead><tbody>' + actRows + '</tbody></table>') +
      '</div>'
      ) : "") +
      (!isOverviewWidgetVisible("schedulers") ? "" : (() => {
        const schList = o.schedulers || [];
        const schErrCount = schList.filter((s) => s.status === "error" || (s.consecutiveErrors || 0) > 0).length;
        const schOkCount = schList.filter((s) => s.status === "ok").length;
        const fmtInterval = (ms) => {
          const sec = Math.round((ms || 0) / 1000);
          if (sec < 60) return sec + "秒";
          if (sec % 3600 === 0) return (sec / 3600) + "時間";
          if (sec % 60 === 0) return (sec / 60) + "分";
          return Math.floor(sec / 60) + "分" + (sec % 60) + "秒";
        };
        const schRows = schList.length === 0
          ? '<tr><td colspan="7" class="muted">登録されている定期スケジューラーはありません</td></tr>'
          : schList.map((s) => {
              const stBadge = s.status === "running"
                ? '<span class="badge warn">🔵 実行中</span>'
                : s.status === "error"
                  ? '<span class="badge open">🔴 エラー (連続' + (s.consecutiveErrors || 1) + '回)</span>'
                  : s.status === "ok"
                    ? '<span class="badge ok">🟢 正常</span>'
                    : '<span class="badge">⚪ 待機中</span>';
              const runInfo = (s.runCount || 0) + '回' +
                ((s.errorCount || 0) > 0 ? ' / <span style="color:#ef4444">誤' + s.errorCount + '</span>' : '') +
                (s.lastDurationMs != null ? ' <span class="muted">(' + s.lastDurationMs + 'ms)</span>' : '');
              const timeInfo = (s.lastRunAt ? new Date(s.lastRunAt).toLocaleTimeString("ja-JP") : "未実行") +
                (s.nextRunAt ? '<div class="muted" style="font-size:0.74rem">次回: ' + new Date(s.nextRunAt).toLocaleTimeString("ja-JP") + '</div>' : '');
              const errInfo = s.lastErrorMessage
                ? '<span style="color:#ef4444;font-size:0.78rem" title="' + esc(s.lastErrorMessage) + '">' + esc(s.lastErrorMessage.slice(0, 60)) + '</span>'
                : '<span class="muted">なし</span>';
              return '<tr>' +
                '<td><code>' + esc(s.name) + '</code></td>' +
                '<td>' + esc(fmtInterval(s.intervalMs)) + '</td>' +
                '<td>' + stBadge + '</td>' +
                '<td>' + runInfo + '</td>' +
                '<td style="white-space:nowrap">' + timeInfo + '</td>' +
                '<td>' + errInfo + '</td>' +
                '<td><button type="button" onclick="runSchedulerNowDirect(\\'' + esc(s.name) + '\\')">▶️ 今すぐ実行</button></td>' +
              '</tr>';
            }).join("");
        return '<div class="card">' +
          '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">' +
            '<h2 style="margin:0">⏱️ スケジューラー稼働モニター (' + schList.length + '件)</h2>' +
            '<div class="row">' +
              '<span class="badge ok">🟢 正常 ' + schOkCount + '</span>' +
              (schErrCount > 0 ? '<span class="badge open">🔴 エラー ' + schErrCount + '</span>' : '<span class="badge">エラーなし</span>') +
            '</div>' +
          '</div>' +
          '<table><thead><tr><th>ジョブ名</th><th>間隔</th><th>状態</th><th>実行 / 誤</th><th>最終実行 / 次回</th><th>直近エラー</th><th>操作</th></tr></thead><tbody>' + schRows + '</tbody></table>' +
        '</div>';
      })())
    ) : "") +
    (showOvEnv ? (
      '<div class="grid-2">' +
        '<div class="card"><h2>🔍 サーバー権限セルフチェック</h2><table><thead><tr><th>サーバー</th><th>権限状態</th></tr></thead><tbody>' + permRows + '</tbody></table></div>' +
        chPermMatrixHtml +
        '<div class="card"><h2>⚙️ モデル・永続化環境</h2>' +
          '<div><strong>メインモデル:</strong> <code>' + esc(env.geminiModel || "-") + '</code></div>' +
          '<div style="margin-top:6px"><strong>フォールバック:</strong> <code>' + esc((env.fallbackModels || []).join(", ") || "なし") + '</code></div>' +
          '<div style="margin-top:6px"><strong>永続化モード:</strong> ' + (env.splitByGuild ? '<span class="badge ok">ギルド別分離 (data/guilds/*.json)</span>' : '<span class="badge">単一ファイル (data/state.json)</span>') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="card"><h2>🔐 環境変数・設定チェックリスト（設定済み ' + envConfiguredCount + ' / ' + envChecklist.length + '・秘密値マスク表示）</h2><table><thead><tr><th>環境変数</th><th>状態</th><th>現在値</th><th>用途・ヒント</th></tr></thead><tbody>' + envRows + '</tbody></table></div>'
    ) : "")
  );
}

function renderUsage() {
  const u = state.usage;
  const opts = u.availableMonths.map((m) => '<option value="' + esc(m) + '"' + (m === u.monthKey ? " selected" : "") + '>' + esc(m) + '</option>').join("");
  const pct = u.budgetPercent != null ? Math.min(100, u.budgetPercent) : 0;
  const budgetClass = u.budgetPercent >= 100 ? "err" : u.budgetPercent >= 80 ? "warn" : "ok";
  const inPct = u.ioRatio.inputPercent;
  const outPct = u.ioRatio.outputPercent;

  const modelRows = u.models.length === 0
    ? '<tr><td colspan="4" class="muted">データなし</td></tr>'
    : u.models.map((m) => '<tr><td><code>' + esc(m.model) + '</code></td><td>' + m.requests + '回</td><td>' + m.totalTokens.toLocaleString() + '</td><td>$' + m.costUsd.toFixed(4) + ' (¥' + m.costJpy.toLocaleString() + ')</td></tr>').join("");

  const featureRows = u.heavyFeatures.length === 0
    ? '<tr><td colspan="4" class="muted">データなし</td></tr>'
    : u.heavyFeatures.map((f) => '<tr><td>' + esc(f.feature) + '</td><td>' + f.requests + '回</td><td>' + f.avgTokens.toLocaleString() + ' tok/回</td><td>' + f.totalTokens.toLocaleString() + '</td></tr>').join("");

  const trendRows = u.trend.map((t) => '<tr><td>' + esc(t.month) + '</td><td>' + t.requests + '回</td><td>' + t.totalTokens.toLocaleString() + '</td><td>$' + t.costUsd.toFixed(4) + ' (¥' + t.costJpy.toLocaleString() + ')</td></tr>').join("");

  const maxHour = Math.max(1, ...(u.hourBuckets || []).map((b) => b.count));
  const peakHourBucket = (u.hourBuckets || []).reduce((best, b) => (!best || b.count > best.count ? b : best), null);
  const hourBars = (u.hourBuckets || []).map((b) => {
    const ratio = b.count / maxHour;
    const hPct = Math.round(ratio * 100);
    const heatBg = ratio >= 0.85
      ? "linear-gradient(180deg, var(--accent2), var(--accent))"
      : ratio >= 0.55
        ? "var(--accent)"
        : ratio >= 0.25
          ? "rgba(96, 165, 250, .62)"
          : "rgba(96, 165, 250, .28)";
    const tip = b.label + "時台: " + b.count.toLocaleString() + " 回" + (peakHourBucket && b.label === peakHourBucket.label && b.count > 0 ? " (ピーク時間帯)" : "");
    return '<div class="mini-bar-col" data-tip="' + esc(tip) + '"><div class="mini-bar" style="height:' + Math.max(4, hPct) + '%;background:' + heatBg + '"></div><div class="mini-bar-lbl">' + esc(b.label) + '</div></div>';
  }).join("");
  const modelDonutHtml = buildDonutChartSvg(
    (u.models || []).map((m) => ({
      label: m.model,
      value: m.totalTokens,
      tip: m.model + "\\n" + m.requests.toLocaleString() + "回 / " + m.totalTokens.toLocaleString() + " tok / ¥" + m.costJpy.toLocaleString(),
    })),
    {
      unit: "tok",
      centerValue: (u.models || []).length + " 種",
      centerLabel: "モデル構成",
    },
  );
  const featureDonutHtml = buildDonutChartSvg(
    (u.heavyFeatures || []).map((f) => ({
      label: f.feature,
      value: f.totalTokens,
      tip: f.feature + "\\n" + f.requests.toLocaleString() + "回 / 平均 " + f.avgTokens.toLocaleString() + " tok / 計 " + f.totalTokens.toLocaleString() + " tok",
    })),
    {
      unit: "tok",
      centerValue: (u.heavyFeatures || []).length + " 機能",
      centerLabel: "トークン比",
    },
  );
  const userRows = (u.topUsers || []).length === 0
    ? '<tr><td colspan="3" class="muted">データなし</td></tr>'
    : u.topUsers.map((x, i) => '<tr><td>#' + (i + 1) + ' ' + renderUserLink(x.userId, x.name) + '</td><td>' + x.requests + '回</td><td>' + x.totalTokens.toLocaleString() + '</td></tr>').join("");
  const filteredByGuild = (u.byGuild || []).filter((x) => !globalGuildFilter || x.guildId === globalGuildFilter || x.name === getGlobalGuildName());
  const guildDonutHtml = buildDonutChartSvg(
    filteredByGuild.map((x) => ({
      label: x.name,
      value: x.totalTokens,
      tip: x.name + "\\n" + x.requests.toLocaleString() + "回 / " + x.totalTokens.toLocaleString() + " tok",
    })),
    {
      unit: "tok",
      centerValue: filteredByGuild.length + " 鯖",
      centerLabel: "サーバー比",
    },
  );
  const trendComboHtml = buildMonthlyComboChartSvg(u.trend || []);
  const guildRows = filteredByGuild.length === 0
    ? '<tr><td colspan="3" class="muted">データなし</td></tr>'
    : filteredByGuild.map((x) => '<tr><td>' + esc(x.name) + '</td><td>' + x.requests + '回</td><td>' + x.totalTokens.toLocaleString() + '</td></tr>').join("");

  const h = u.healthSummary;
  const healthHtml = !h
    ? '<div class="muted">この月の健全性データはまだありません</div>'
    : '<div class="grid">' +
        '<div><div class="muted">成功率</div><div class="kpi">' + h.successRate + '%</div><div class="muted">成功 ' + h.successCount + ' / エラー ' + h.errorCount + '</div></div>' +
        '<div><div class="muted">平均 / P95 応答</div><div class="kpi">' + h.avgLatencyMs + ' / ' + h.p95LatencyMs + ' ms</div><div class="muted">最遅: ' + h.maxLatencyMs + ' ms (' + esc(h.maxLatencyFeature || "-") + ')</div></div>' +
        '<div><div class="muted">エラー内訳</div><div class="muted">429: ' + h.errorsByType.rate_limit + ' / 503: ' + h.errorsByType.overloaded + ' / Timeout: ' + h.errorsByType.timeout + ' / 他: ' + h.errorsByType.other + '</div></div>' +
        '<div><div class="muted">フォールバック</div><div class="kpi">' + h.fallbackCount + ' 回</div><div class="muted">' + esc(h.topFallbackRoute || "切替なし") + '</div></div>' +
      '</div>';

  const hmDays = u.dailyHeatmap || [];
  const hmLegend =
    '<span class="cal-legend">少 ' +
      '<span class="cal-swatch cal-lv0"></span>' +
      '<span class="cal-swatch cal-lv1"></span>' +
      '<span class="cal-swatch cal-lv2"></span>' +
      '<span class="cal-swatch cal-lv3"></span>' +
      '<span class="cal-swatch cal-lv4"></span> 多' +
    '</span>';

  const unFreqLabel = {
    daily: "📅 毎日",
    weekly: "🗓️ 毎週月曜",
    monthly: "📆 毎月1日",
  };
  const unList = (u.usageNotifies || []).filter((n) => n.targetType === "dm" || isChannelInGlobalGuild(n.targetId));
  const unRows = unList.length === 0
    ? '<tr><td colspan="6" class="muted">登録されている使用量定期通知はありません</td></tr>'
    : unList.map((n) => '<tr>' +
        '<td>' + (n.targetType === "dm" ? '✉️ DM: <code>' + esc(n.targetId) + '</code>' : '📢 ' + esc(getChannelLabel(n.targetId))) + '</td>' +
        '<td><span class="badge ok">' + esc(unFreqLabel[n.frequency] || n.frequency) + '</span></td>' +
        '<td><code>' + esc(n.time) + '</code></td>' +
        '<td><button type="button" style="padding:2px 8px;font-size:0.76rem" title="クリックで0件スキップを切替" onclick="toggleUsageNotifySkipDirect(\\'' + esc(n.id) + '\\')">' + (n.skipIfEmpty ? '⏭️ スキップON' : '📨 毎回送信') + '</button></td>' +
        '<td class="muted">' + (n.lastSentDate ? esc(n.lastSentDate) : '未送信') + '</td>' +
        '<td><div class="row">' +
          '<button type="button" onclick="testUsageNotifyDirect(\\'' + esc(n.id) + '\\')">🧪 テスト送信</button>' +
          '<button type="button" class="danger" onclick="removeUsageNotifyDirect(\\'' + esc(n.id) + '\\')">削除</button>' +
        '</div></td>' +
      '</tr>').join("");
  const usageNotifyCardHtml =
    '<div class="card">' +
      '<h2>📬 使用量定期通知 (/usage notify) (' + unList.length + '件)</h2>' +
      '<div class="row" style="margin-bottom:8px;flex-wrap:wrap">' +
        '<select id="un-target-type" onchange="usageNotifyTargetType=this.value;render()">' +
          '<option value="channel"' + (usageNotifyTargetType === "channel" ? " selected" : "") + '>📢 チャンネル</option>' +
          '<option value="dm"' + (usageNotifyTargetType === "dm" ? " selected" : "") + '>✉️ DM (ユーザーID)</option>' +
        '</select>' +
        (usageNotifyTargetType === "dm"
          ? '<input id="un-dm-id" placeholder="送信先ユーザーID" style="min-width:170px" />'
          : buildChannelPicker("un-ch-id", "通知先チャンネル")) +
        '<select id="un-freq">' +
          '<option value="monthly">📆 毎月1日</option>' +
          '<option value="weekly">🗓️ 毎週月曜</option>' +
          '<option value="daily">📅 毎日</option>' +
        '</select>' +
        '<input id="un-time" type="time" value="09:00" title="送信時刻 (HH:MM)" />' +
        '<label style="font-size:0.82rem"><input id="un-skip-empty" type="checkbox" /> 利用0件のときはスキップ</label>' +
        '<button type="button" onclick="saveUsageNotifyDirect()">＋ 追加 / 更新</button>' +
      '</div>' +
      '<table><thead><tr><th>送信先</th><th>頻度</th><th>時刻</th><th>0件スキップ</th><th>最終送信日</th><th>操作</th></tr></thead><tbody>' + unRows + '</tbody></table>' +
    '</div>';
  const taRaw = u.tokenAlerts || { rules: [], triggered: [] };
  const taRules = (taRaw.rules || []).filter((r) => r.scope !== "guild" || isInGlobalGuild(r.targetId));
  const taGuildOpts = getAllKnownGuilds()
    .map((g) => '<option value="' + esc(g.guildId) + '"' + (g.guildId === globalGuildFilter ? " selected" : "") + '>🏠 ' + esc(g.guildName) + '</option>')
    .join("");
  const taRows = taRules.length === 0
    ? '<tr><td colspan="5" class="muted">設定されているトークン消費上限アラートはありません（超過するとヘッダーの🔔アラートセンターへ通知されます）</td></tr>'
    : taRules.map((r) => {
        const pct = Math.min(100, Math.round(r.usagePercent || 0));
        const cls = r.status === "exceeded" ? "err" : r.status === "warning" ? "warn" : "ok";
        const badge = r.status === "exceeded"
          ? '<span class="badge open">🔴 超過 (' + r.usagePercent + '%)</span>'
          : r.status === "warning"
            ? '<span class="badge warn">🟡 80%超 (' + r.usagePercent + '%)</span>'
            : '<span class="badge ok">🟢 正常 (' + r.usagePercent + '%)</span>';
        return '<tr>' +
          '<td>' + (r.scope === "guild" ? "🏠 " : "👤 ") + '<strong>' + esc(r.targetName) + '</strong> <span class="muted">(' + esc(r.targetId) + ')</span></td>' +
          '<td>' + (r.period === "daily" ? "📅 1日あたり" : "📆 月間") + '</td>' +
          '<td style="min-width:170px"><div>' + Number(r.currentTokens || 0).toLocaleString() + ' / ' + Number(r.maxTokens || 0).toLocaleString() + ' tok</div><div class="bar-bg"><div class="bar-fill ' + cls + '" style="width:' + pct + '%"></div></div></td>' +
          '<td>' + badge + '</td>' +
          '<td><button type="button" class="danger" onclick="removeUsageTokenAlertDirect(\\'' + esc(r.id) + '\\')">削除</button></td>' +
        '</tr>';
      }).join("");
  const tokenAlertCardHtml =
    '<div class="card">' +
      '<h2>🚨 サーバー別・ユーザー別 トークン消費上限アラート (' + taRules.length + '件)</h2>' +
      '<div class="row" style="margin-bottom:8px;flex-wrap:wrap">' +
        '<select id="ta-scope" onchange="tokenAlertScope=this.value;render()">' +
          '<option value="guild"' + (tokenAlertScope === "guild" ? " selected" : "") + '>🏠 サーバー</option>' +
          '<option value="user"' + (tokenAlertScope === "user" ? " selected" : "") + '>👤 ユーザー</option>' +
        '</select>' +
        (tokenAlertScope === "guild"
          ? (taGuildOpts ? '<select id="ta-guild-id" style="min-width:190px">' + taGuildOpts + '</select>' : '<input id="ta-guild-id" placeholder="サーバーID" style="min-width:160px" />')
          : '<input id="ta-user-id" placeholder="ユーザーID" style="min-width:150px" /><input id="ta-user-label" placeholder="表示名メモ (任意)" style="width:130px" />') +
        '<select id="ta-period">' +
          '<option value="daily">📅 1日あたり</option>' +
          '<option value="monthly">📆 月間</option>' +
        '</select>' +
        '<input id="ta-max-tokens" type="number" min="1000" step="10000" value="100000" placeholder="上限トークン数" style="width:140px" />' +
        '<button type="button" onclick="saveUsageTokenAlertDirect()">＋ ルール追加</button>' +
      '</div>' +
      '<table><thead><tr><th>対象</th><th>期間</th><th>消費状況 / 上限</th><th>状態</th><th>操作</th></tr></thead><tbody>' + taRows + '</tbody></table>' +
    '</div>';

  const trendList = Array.isArray(u.trend) ? u.trend : [];
  const curMonthIdx = trendList.findIndex((t) => t.month === u.monthKey);
  const prevMonthTrend = curMonthIdx > 0 ? trendList[curMonthIdx - 1] : (trendList.length >= 2 ? trendList[trendList.length - 2] : null);
  const dailyReqSeries = hmDays.map((d) => d.requests);
  const dailyTokSeries = hmDays.map((d) => d.totalTokens);
  const dailyCostSeries = hmDays.map((d) => d.costJpy);
  const savedJpyVal = Number(u.flashSavings?.savedJpy ?? 0);
  const saveRatePct = u.costJpy > 0 && savedJpyVal > 0 ? Math.round((savedJpyVal / u.costJpy) * 100) : 0;
  const ghHeatmapHtml = buildGithubStyleHeatmap(hmDays);

  const usSub = usageSubTab || "summary";
  const showUsSummary = usSub === "summary" || usSub === "all";
  const showUsBreakdown = usSub === "breakdown" || usSub === "all";
  const showUsAlerts = usSub === "alerts" || usSub === "all";
  const usAlertCnt = (unList?.length || 0) + (taRules?.length || 0);
  const usSubtabsHtml =
    '<div id="usage-subtabs" class="subtabs" role="tablist" aria-label="API使用量セクション切替">' +
      '<button type="button" role="tab" aria-selected="' + (usSub === "summary") + '" class="subtab-btn' + (usSub === "summary" ? " active" : "") + '" onclick="setUsageSubTab(\\'summary\\')">📊 概要・トレンド</button>' +
      '<button type="button" role="tab" aria-selected="' + (usSub === "breakdown") + '" class="subtab-btn' + (usSub === "breakdown" ? " active" : "") + '" onclick="setUsageSubTab(\\'breakdown\\')">🧠 内訳・健全性</button>' +
      '<button type="button" role="tab" aria-selected="' + (usSub === "alerts") + '" class="subtab-btn' + (usSub === "alerts" ? " active" : "") + '" onclick="setUsageSubTab(\\'alerts\\')">🔔 通知・上限アラート<span class="subtab-badge">' + usAlertCnt + '</span></button>' +
      '<button type="button" role="tab" aria-selected="' + (usSub === "all") + '" class="subtab-btn' + (usSub === "all" ? " active" : "") + '" onclick="setUsageSubTab(\\'all\\')">📋 すべて表示</button>' +
    '</div>';

  return (
    usSubtabsHtml +
    '<div class="card row" style="justify-content:space-between">' +
      '<div class="row"><strong>対象月:</strong><select onchange="selectedMonth=this.value;refreshAll()">' + opts + '</select>' +
        '<a href="' + withToken("/api/usage/csv?type=daily&month=" + encodeURIComponent(u.monthKey)) + '"><button type="button">📥 日別CSV</button></a>' +
        '<a href="' + withToken("/api/usage/csv?type=feature&month=" + encodeURIComponent(u.monthKey)) + '"><button type="button">📥 機能別CSV</button></a>' +
        '<a href="' + withToken("/api/usage/csv?type=monthly") + '"><button type="button">📥 月別CSV</button></a>' +
        '<button type="button" onclick="exportMonthlyReportMarkdown(\\'download\\')">📄 レポートDL (MD)</button>' +
        '<button type="button" onclick="exportMonthlyReportMarkdown(\\'copy\\')">📋 レポートコピー</button>' +
      '</div>' +
      '<div class="row"><strong>月間予算 (JPY):</strong><input id="budget-input" type="number" min="0" value="' + (u.budgetJpy ?? "") + '" placeholder="未設定" /><button onclick="saveBudget()">保存</button></div>' +
    '</div>' +
    (showUsSummary ? (
      '<div class="grid">' +
        '<div class="card kpi-drill" onclick="showTab(\\'commands\\')" title="クリックしてコマンド利用ランキングへ"><div class="kpi-head"><div class="muted">リクエスト数</div>' + (prevMonthTrend ? buildDeltaBadge(u.total.requests, prevMonthTrend.requests, false) : '<span class="kpi-drill-hint">詳細 →</span>') + '</div><div class="kpi" data-countup="' + u.total.requests + '">' + u.total.requests.toLocaleString() + '</div>' + buildMiniSparklineSvg(dailyReqSeries, "var(--accent)") + '</div>' +
        '<div class="card kpi-drill" onclick="setUsageSubTab(\\'breakdown\\')" title="クリックしてモデル別内訳へ"><div class="kpi-head"><div class="muted">総トークン</div>' + (prevMonthTrend ? buildDeltaBadge(u.total.totalTokens, prevMonthTrend.totalTokens, false) : '<span class="kpi-drill-hint">内訳 →</span>') + '</div><div class="kpi" data-countup="' + u.total.totalTokens + '">' + u.total.totalTokens.toLocaleString() + '</div>' + buildMiniSparklineSvg(dailyTokSeries, "var(--accent2)") + '</div>' +
        '<div class="card kpi-drill" onclick="document.getElementById(\\'us-trend-card\\')?.scrollIntoView({behavior:\\'smooth\\'})" title="クリックして6ヶ月トレンドへ"><div class="kpi-head"><div class="muted">概算コスト</div>' + (prevMonthTrend ? buildDeltaBadge(u.costJpy, prevMonthTrend.costJpy, true) : '<span class="kpi-drill-hint">推移 →</span>') + '</div><div class="kpi"><span data-countup="' + u.costJpy + '" data-prefix="¥">¥' + u.costJpy.toLocaleString() + '</span> <span class="muted">($' + u.costUsd.toFixed(4) + ')</span></div>' + buildMiniSparklineSvg(dailyCostSeries, "var(--ok)") + '</div>' +
        '<div class="card kpi-drill" onclick="showTab(\\'ai\\')" title="クリックしてAIモデル設定へ"><div class="kpi-head"><div class="muted">💡 Flash 節約試算</div>' + (saveRatePct > 0 ? '<span class="kpi-delta up">-' + saveRatePct + '%</span>' : '<span class="kpi-drill-hint">モデル設定 →</span>') + '</div><div class="kpi" data-countup="' + savedJpyVal + '" data-prefix="¥">¥' + savedJpyVal.toLocaleString() + '</div><div class="muted">全件Flashなら ¥' + (u.flashSavings?.flashEstJpy ?? 0).toLocaleString() + '</div></div>' +
      '</div>' +
      (u.budgetJpy ? '<div class="card"><div class="muted">月間予算進捗: ¥' + u.costJpy.toLocaleString() + ' / ¥' + u.budgetJpy.toLocaleString() + ' (' + u.budgetPercent + '%)</div><div class="bar-bg"><div class="bar-fill ' + budgetClass + '" style="width:' + pct + '%"></div></div></div>' : '') +
      renderGeminiBillingCard("us") +
      '<div class="card"><div class="row" style="justify-content:space-between"><h2>🟩 アクティビティ・ヒートマップ（' + esc(u.monthKey) + '）</h2>' + hmLegend + '</div>' + ghHeatmapHtml + '</div>' +
      '<div id="us-trend-card" class="card"><h2>📈 直近 6 ヶ月トレンド</h2>' + trendComboHtml + '<table><thead><tr><th>月</th><th>回数</th><th>総トークン</th><th>概算コスト</th></tr></thead><tbody>' + trendRows + '</tbody></table></div>' +
      '<div class="card"><h2>🕒 時間帯別アクティビティ（3時間ごと）</h2><div class="mini-bars">' + hourBars + '</div></div>'
    ) : "") +
    (showUsBreakdown ? (
      '<div class="card"><h3>⚖️ 入力 / 出力トークン比率</h3><div class="muted">入力 ' + inPct + '% (' + u.total.promptTokens.toLocaleString() + ') / 出力 ' + outPct + '% (' + u.total.candidatesTokens.toLocaleString() + ')</div><div class="split-bar"><div class="split-in" style="width:' + inPct + '%"></div><div class="split-out" style="width:' + outPct + '%"></div></div></div>' +
      '<div class="card"><h2>🩺 API 健全性レポート</h2>' + healthHtml + '</div>' +
      '<div id="us-models-grid" class="grid-2">' +
        '<div class="card"><h2>🧠 モデル別内訳</h2>' + modelDonutHtml + '<table><thead><tr><th>モデル</th><th>回数</th><th>トークン</th><th>コスト</th></tr></thead><tbody>' + modelRows + '</tbody></table></div>' +
        '<div class="card"><h2>🔥 1回あたり重い機能 Top 5</h2>' + featureDonutHtml + '<table><thead><tr><th>機能</th><th>回数</th><th>平均</th><th>合計</th></tr></thead><tbody>' + featureRows + '</tbody></table></div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="card"><h2>👤 ヘビーユーザー Top 10</h2><table><thead><tr><th>ユーザー</th><th>回数</th><th>総トークン</th></tr></thead><tbody>' + userRows + '</tbody></table></div>' +
        '<div class="card"><h2>🏠 サーバー別内訳</h2>' + guildDonutHtml + '<table><thead><tr><th>サーバー</th><th>回数</th><th>総トークン</th></tr></thead><tbody>' + guildRows + '</tbody></table></div>' +
      '</div>'
    ) : "") +
    (showUsAlerts ? (
      usageNotifyCardHtml +
      tokenAlertCardHtml
    ) : "")
  );
}
`;
