// 男女主角標記平臺：不碰畫面的純邏輯（瀏覽器掛 window.CP，node 可 require）
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CP = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function highlight(text, names) {
    const list = (names || []).filter((n) => n && n.name).sort((a, b) => b.name.length - a.name.length);
    if (!list.length) return esc(text);
    const cls = new Map();
    for (const n of list) if (!cls.has(n.name)) cls.set(n.name, n.cls);
    const re = new RegExp([...cls.keys()].map(reEsc).join("|"), "g");
    let out = "", last = 0, m;
    while ((m = re.exec(text))) {
      out += esc(text.slice(last, m.index)) +
        `<mark class="${esc(cls.get(m[0]))}" data-name="${esc(m[0])}">${esc(m[0])}</mark>`;
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }

  function suggest(input, candidates, limit = 8) {
    const q = (input || "").trim();
    if (!q) return [];
    const pre = [], mid = [];
    for (const c of candidates || []) {
      if (c === q) continue;
      if (c.startsWith(q)) pre.push(c);
      else if (c.includes(q)) mid.push(c);
    }
    return pre.concat(mid).slice(0, limit);
  }

  function checkConflict(localUpdatedAt, remoteUpdatedAt) {
    if (!remoteUpdatedAt) return false;
    if (!localUpdatedAt) return true;
    return new Date(remoteUpdatedAt).getTime() > new Date(localUpdatedAt).getTime();
  }

  function toCSV(rows, cols) {
    const cell = (v) => {
      const s = Array.isArray(v) ? v.join("、") : v == null ? "" : String(v);
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return "\uFEFF" + [cols.map(cell).join(",")]
      .concat(rows.map((r) => cols.map((c) => cell(r[c])).join(","))).join("\r\n") + "\r\n";
  }

  function pickDefaultSource(sources) {
    return (sources || []).reduce((a, b) => (!a || b.chars > a.chars ? b : a), null)?.src ?? null;
  }

  function nextStatus(current, action) {
    if (action === "edit") return current === "未開始" ? "標記中" : current;
    if (action === "done") return "已完成";
    if (action === "unknown") return "無法判斷";
    if (action === "reopen") return "標記中";
    return current;
  }

  return { esc, highlight, suggest, checkConflict, toCSV, pickDefaultSource, nextStatus };
});
