// 男女主角標記平臺：畫面與資料存取
(function () {
  const CP = window.CP;
  const $ = (s) => document.querySelector(s);
  const SRC_NAME = { homer: "官網", pubu: "Pubu", readmoo: "讀墨" };
  const ICON = { 未開始: "", 標記中: "✎", 已完成: "✓", 無法判斷: "？" };
  const SAVE_DELAY = 1000;
  const PAGE = 1000;

  const S = {
    client: null, me: null, books: [], byId: new Map(), tags: new Map(),
    cur: null, tag: null, loadedAt: null, texts: [], src: null,
    active: "male", timer: null, conflict: false, saving: null,
  };

  // ---------- 資料 ----------
  async function pageAll(table, cols) {
    const out = [];
    for (let a = 0; ; a += PAGE) {
      const { data, error } = await S.client.from(table).select(cols).order(table === "tags" ? "book_id" : "id").range(a, a + PAGE - 1);
      if (error) throw new Error(error.message);
      out.push(...data);
      if (data.length < PAGE) return out;
    }
  }

  const emptyTag = (id) => ({ book_id: id, male: [], female: [], note: "", status: "未開始", claimed_by: null, updated_by: null, updated_at: null });
  const tagOf = (id) => S.tags.get(id) || emptyTag(id);

  async function loadAll() {
    S.books = await pageAll("books", "id,title,author,series,pub_date,blurb,master_keys,sources,candidates");
    S.byId = new Map(S.books.map((b) => [b.id, b]));
    await refreshTags();
  }

  async function refreshTags() {
    const rows = await pageAll("tags", "*");
    S.tags = new Map(rows.map((t) => [t.book_id, t]));
    renderList();
  }

  // ---------- 登入 ----------
  async function showApp() {
    $("#login").hidden = true;
    $("#app").hidden = false;
    $("#who").textContent = S.me;
    try { await loadAll(); } catch (e) { setSave("err", "讀取失敗：" + e.message); }
  }

  async function onLogin(ev) {
    ev.preventDefault();
    $("#loginMsg").textContent = "";
    const { data, error } = await S.client.auth.signInWithPassword({ email: $("#email").value.trim(), password: $("#password").value });
    if (error) { $("#loginMsg").textContent = "登入失敗：" + error.message; return; }
    S.me = data.session.user.email.toLowerCase();
    await showApp();
  }

  // ---------- 列表 ----------
  function listItemHTML(b) {
    const t = tagOf(b.id);
    const other = t.status === "標記中" && t.claimed_by && t.claimed_by !== S.me;
    const st = other ? `（${CP.esc(t.claimed_by.split("@")[0])} 標記中）` : (t.status === "標記中" ? " 標記中" : "");
    return `<span class="st">${ICON[t.status] || ""}</span>${CP.esc(b.title)}<span class="meta">　${CP.esc(b.author || "")}${st}</span>`;
  }

  function renderList() {
    const q = $("#search").value.trim();
    const f = $("#filter").value;
    const ul = $("#bookList");
    const items = [];
    for (const b of S.books) {
      const t = tagOf(b.id);
      if (q && !(b.title.includes(q) || (b.author || "").includes(q))) continue;
      if (f === "mine" ? !(t.claimed_by === S.me || t.updated_by === S.me) : f !== "all" && t.status !== f) continue;
      items.push(`<li data-id="${CP.esc(b.id)}"${S.cur && S.cur.id === b.id ? ' class="on"' : ""}>${listItemHTML(b)}</li>`);
    }
    ul.innerHTML = items.join("");
    const done = S.books.filter((b) => tagOf(b.id).status === "已完成").length;
    $("#progress").textContent = `已完成 ${done} / ${S.books.length}`;
  }

  // ---------- 開書 ----------
  async function openBook(id) {
    if (S.timer) await flush();
    const b = S.byId.get(id);
    if (!b) return;
    S.cur = b;
    S.conflict = false;
    $("#conflict").hidden = true;
    S.tag = JSON.parse(JSON.stringify(tagOf(id)));
    S.loadedAt = S.tag.updated_at;
    $("#bookTitle").textContent = `《${b.title}》${b.author || ""}`;
    $("#note").value = S.tag.note || "";
    renderClaim();
    renderFields();
    renderCandidates();
    renderList();
    const { data, error } = await S.client.from("trial_texts").select("source,chapter,title,text").eq("book_id", id).order("source").order("chapter");
    if (S.cur !== b) return;
    if (error) { $("#reader").textContent = "試閱讀取失敗：" + error.message; return; }
    S.texts = data;
    const srcs = (b.sources || []).filter((s) => data.some((t) => t.source === s.src));
    S.src = CP.pickDefaultSource(srcs);
    $("#sourceTabs").innerHTML = srcs.length > 1
      ? srcs.map((s) => `<button type="button" data-src="${s.src}"${s.src === S.src ? ' class="on"' : ""}>${SRC_NAME[s.src] || s.src}</button>`).join("")
      : (srcs[0] ? `<span class="label">來源：${SRC_NAME[srcs[0].src] || srcs[0].src}</span>` : "");
    renderReader();
  }

  function renderClaim() {
    const t = S.tag;
    $("#claimNote").textContent = t.status === "標記中" && t.claimed_by && t.claimed_by !== S.me
      ? `${t.claimed_by} 正在標這本（仍可修改）` : "";
    $("#doneBtn").textContent = t.status === "已完成" ? "重新開啟" : "✓ 標成已完成";
  }

  function nameList() {
    const out = [];
    for (const n of S.tag.male) out.push({ name: n, cls: "male" });
    for (const n of S.tag.female) out.push({ name: n, cls: "female" });
    for (const c of S.cur.candidates || []) out.push({ name: c.name, cls: "cand" });
    return out;
  }

  function renderReader() {
    if (!S.cur) return;
    const names = nameList();
    $("#blurb").innerHTML = S.cur.blurb ? CP.highlight(S.cur.blurb, names) : "";
    const chs = S.texts.filter((t) => t.source === S.src);
    $("#reader").innerHTML = chs.length ? chs.map((c) =>
      `<h3>${CP.esc(c.title || "")}</h3>` + c.text.split("\n").map((p) => `<p>${CP.highlight(p, names)}</p>`).join("")
    ).join("") : "<p>（沒有試閱文字，可直接手動輸入名字）</p>";
  }

  function renderCandidates() {
    $("#candidates").innerHTML = (S.cur.candidates || []).map((c) =>
      `<span class="cand${c.in_blurb ? " inBlurb" : ""}" draggable="true" data-name="${CP.esc(c.name)}" title="出現 ${c.count} 次${c.in_blurb ? "，文案有提到" : ""}">${CP.esc(c.name)}<small>${c.count}</small></span>`
    ).join("") || '<span class="label">（沒有候選，請手動輸入或在內文中選取文字）</span>';
  }

  function renderFields() {
    for (const f of ["male", "female"]) {
      const el = $(`#${f}Field`);
      el.classList.toggle("active", S.active === f);
      el.querySelector(".chips").innerHTML = S.tag[f].map((n) =>
        `<span class="chip" data-name="${CP.esc(n)}">${CP.esc(n)}<button type="button" class="x" title="移除">✕</button></span>`).join("");
    }
  }

  // ---------- 編輯 ----------
  function setActive(f) { S.active = f; renderFields(); }

  function addName(name, field) {
    name = (name || "").trim();
    if (!S.cur || !name) return;
    const f = field || S.active;
    const other = f === "male" ? "female" : "male";
    S.tag[other] = S.tag[other].filter((n) => n !== name);
    if (!S.tag[f].includes(name)) S.tag[f].push(name);
    edited();
  }

  function removeName(f, name) {
    S.tag[f] = S.tag[f].filter((n) => n !== name);
    edited();
  }

  function edited() {
    const before = S.tag.status;
    S.tag.status = CP.nextStatus(before, "edit");
    if (S.tag.status === "標記中" && !S.tag.claimed_by) S.tag.claimed_by = S.me;
    renderFields();
    renderReader();
    renderClaim();
    schedule();
  }

  function schedule() {
    clearTimeout(S.timer);
    setSave("", "待存檔…");
    S.timer = setTimeout(() => { S.timer = null; save(); }, SAVE_DELAY);
  }

  async function flush() {
    clearTimeout(S.timer);
    S.timer = null;
    await save();
  }

  function setSave(cls, text) {
    const el = $("#saveState");
    el.className = cls;
    el.textContent = text;
  }

  async function save(force) {
    if (S.saving) await S.saving;
    if (!S.cur || (S.conflict && !force)) return;
    S.saving = (async () => {
      const t = S.tag;
      setSave("", "存檔中…");
      if (!force) {
        const r = await S.client.from("tags").select("updated_at,updated_by").eq("book_id", t.book_id).maybeSingle();
        if (r.error) { setSave("err", "未存檔：" + r.error.message); return; }
        if (r.data && CP.checkConflict(S.loadedAt, r.data.updated_at)) {
          S.conflict = true;
          $("#conflict").hidden = false;
          setSave("err", "未存檔（夥伴剛改過）");
          return;
        }
      }
      const row = { book_id: t.book_id, male: t.male, female: t.female, note: t.note || "", status: t.status, claimed_by: t.claimed_by };
      const { data, error } = await S.client.from("tags").upsert(row).select().single();
      if (error) { setSave("err", "未存檔：" + error.message); return; }
      S.loadedAt = data.updated_at;
      S.tags.set(data.book_id, data);
      if (S.cur && S.cur.id === data.book_id) S.tag.updated_at = data.updated_at;
      S.conflict = false;
      $("#conflict").hidden = true;
      setSave("", "已存檔 " + new Date().toTimeString().slice(0, 5));
      renderList();
    })();
    try { await S.saving; } finally { S.saving = null; }
  }

  async function setStatus(action) {
    if (!S.cur) return;
    S.tag.status = CP.nextStatus(S.tag.status, action);
    if (!S.tag.claimed_by) S.tag.claimed_by = S.me;
    renderClaim();
    await flush();
  }

  async function reloadRemote() {
    const { data } = await S.client.from("tags").select("*").eq("book_id", S.cur.id).maybeSingle();
    if (data) S.tags.set(data.book_id, data);
    S.conflict = false;
    await openBook(S.cur.id);
  }

  // ---------- 匯出 ----------
  function buildExport(onlyDone) {
    const rows = [];
    for (const b of S.books) {
      const t = tagOf(b.id);
      if (onlyDone ? t.status !== "已完成" : t.status === "未開始" && !t.male.length && !t.female.length) continue;
      rows.push({ id: b.id, 書名: b.title, 作者: b.author, 男主角: t.male, 女主角: t.female, 狀態: t.status,
        備註: t.note, 標記者: t.updated_by, 時間: t.updated_at, master_keys: (b.master_keys || []).map((k) => k.replace("\t", "／")) });
    }
    return CP.toCSV(rows, ["id", "書名", "作者", "男主角", "女主角", "狀態", "備註", "標記者", "時間", "master_keys"]);
  }

  function download() {
    const blob = new Blob([buildExport($("#exportDone").checked)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `男女主角標記_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // ---------- 事件 ----------
  function bind() {
    $("#loginForm").addEventListener("submit", onLogin);
    $("#logoutBtn").addEventListener("click", async () => { if (S.timer) await flush(); await S.client.auth.signOut(); location.reload(); });
    $("#bookList").addEventListener("click", (e) => { const li = e.target.closest("li[data-id]"); if (li) openBook(li.dataset.id); });
    $("#search").addEventListener("input", renderList);
    $("#filter").addEventListener("change", renderList);
    $("#exportBtn").addEventListener("click", download);
    $("#doneBtn").addEventListener("click", () => setStatus(S.tag && S.tag.status === "已完成" ? "reopen" : "done"));
    $("#unknownBtn").addEventListener("click", () => setStatus("unknown"));
    $("#reloadBtn").addEventListener("click", reloadRemote);
    $("#overwriteBtn").addEventListener("click", () => save(true));
    $("#note").addEventListener("input", () => { if (S.tag) { S.tag.note = $("#note").value; edited(); } });
    $("#sourceTabs").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-src]");
      if (!b) return;
      S.src = b.dataset.src;
      for (const x of $("#sourceTabs").children) x.classList.toggle("on", x === b);
      renderReader();
    });
    $("#candidates").addEventListener("click", (e) => { const c = e.target.closest("[data-name]"); if (c) addName(c.dataset.name); });
    for (const id of ["#reader", "#blurb"]) {
      $(id).addEventListener("click", (e) => { const m = e.target.closest("mark[data-name]"); if (m) addName(m.dataset.name); });
    }
    document.addEventListener("dragstart", (e) => {
      const n = e.target.closest && e.target.closest("[data-name]");
      if (n && e.dataTransfer) e.dataTransfer.setData("text/plain", n.dataset.name);
    });
    for (const f of ["male", "female"]) {
      const el = $(`#${f}Field`), inp = $(`#${f}Input`), sugg = el.querySelector(".sugg");
      el.addEventListener("click", (e) => {
        const x = e.target.closest(".chip .x");
        if (x) { removeName(f, x.closest(".chip").dataset.name); return; }
        const s = e.target.closest(".sugg button");
        if (s) { addName(s.dataset.name, f); inp.value = ""; sugg.innerHTML = ""; return; }
        setActive(f);
      });
      inp.addEventListener("focus", () => setActive(f));
      inp.addEventListener("input", () => {
        const cands = (S.cur ? S.cur.candidates || [] : []).map((c) => c.name);
        sugg.innerHTML = CP.suggest(inp.value, cands).map((n) => `<button type="button" data-name="${CP.esc(n)}">${CP.esc(n)}</button>`).join("");
      });
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { addName(inp.value, f); inp.value = ""; sugg.innerHTML = ""; }
        if (e.key === "Escape") sugg.innerHTML = "";
      });
      el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("dragover"); });
      el.addEventListener("dragleave", () => el.classList.remove("dragover"));
      el.addEventListener("drop", (e) => {
        e.preventDefault();
        el.classList.remove("dragover");
        addName(e.dataTransfer.getData("text/plain"), f);
      });
    }
    // 選取內文 -> 「加為名字」
    const add = $("#addSel");
    $("#main").addEventListener("mouseup", (e) => {
      const sel = (window.getSelection && String(window.getSelection())).trim();
      if (sel && sel.length <= 10 && !/\s/.test(sel)) {
        add.style.left = e.clientX + 8 + "px";
        add.style.top = e.clientY + 8 + "px";
        add.dataset.name = sel;
        add.hidden = false;
      } else add.hidden = true;
    });
    add.addEventListener("mousedown", (e) => e.preventDefault());
    add.addEventListener("click", () => { addName(add.dataset.name); add.hidden = true; });
    window.addEventListener("beforeunload", (e) => { if (S.timer) { save(); e.preventDefault(); } });
  }

  async function init() {
    const cfg = window.CP_CONFIG || {};
    S.client = window.CP_CLIENT || (window.supabase && cfg.url && window.supabase.createClient(cfg.url, cfg.anonKey));
    bind();
    if (!S.client) { $("#loginMsg").textContent = "尚未設定資料庫連線（config.js）"; return; }
    const { data } = await S.client.auth.getSession();
    if (data && data.session) { S.me = data.session.user.email.toLowerCase(); await showApp(); }
    if (!window.CP_CLIENT) setInterval(() => { if (S.me && !S.timer) refreshTags().catch(() => {}); }, 60000);
  }

  window.CPApp = { init, buildExport, state: S };
})();
