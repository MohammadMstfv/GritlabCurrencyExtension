(() => {
  "use strict";

  /* ---------- Rules (tweak here) ---------- */
  const AUDITS_PER_PROJECT = 5;        // audits needed per project
  const MIN_RATIO = 0.5;               // you need ratio >= this to submit
  const COUNT_EXTRA_IN_TOTALS = false; // true = also add the small "+ 1.26 kB" shown under Done
  const COINS_PER_KB = 1;              // how many coins 1 kB is worth (change this to rescale)
  const WARN_MARGIN = 0.1;             // ratio within this much of MIN_RATIO shows amber (almost locked)
  const OBJECT_API_PATH = "/api/object/gritlab"; // where the school lists its projects (with baseXp)
  const BASE_XP_TO_KB = 0.001;         // baseXp is in bytes: 9200 -> 9.2 kB
  const INDEX_MAX_AGE_MS = 24 * 60 * 60 * 1000;  // refresh the project list once a day
  const INDEX_VERSION = 2;             // bump when the saved project list changes shape
  /* ---------------------------------------- */

  // currency = Done - MIN_RATIO * Received  (>= 0 means ratio >= MIN_RATIO)
  // XP moved by one audit = project XP / AUDITS_PER_PROJECT / group size

  const UNIT_TO_KB = { b: 0.001, kb: 1, mb: 1000, gb: 1000000 };
  const LEAF_TAGS = "span, div, p, dt, th, td, label";
  const SIDES = ["R", "G"]; // R = Receiving tab, G = Doing tab

  let state = null; // { done, received, savedAt, live } in kB
  let settings = { costR: "", groupR: 1, projectR: "", costG: "", projectG: "", tab: "receive" };
  let host = null;
  let ui = null;
  let badgeHost = null;
  let badgeUi = null;
  let timer = null;
  let indexCache = null; // { v, fetchedAt, projects: { name: { name, xp, groupMin, groupMax, active } } }
  let indexError = null;
  let indexLoading = false;
  let lastStored = null;
  let lastStoredAt = 0;

  const store =
    typeof chrome !== "undefined" && chrome.storage && chrome.storage.local
      ? chrome.storage.local
      : null;

  function saveSettings() {
    if (!store) return;
    store.set({
      costR: settings.costR,
      groupR: settings.groupR,
      projectR: settings.projectR,
      costG: settings.costG,
      projectG: settings.projectG,
      tab: settings.tab,
    });
  }

  /* ---------- Helpers ---------- */

  const num = (v) => Math.max(0, parseFloat(v) || 0);
  const grp = (v) => Math.max(1, parseInt(v, 10) || 1);
  const perAudit = (cost, group) => num(cost) / AUDITS_PER_PROJECT / grp(group);
  const currencyOf = (done, received) => done - MIN_RATIO * received;

  // These take kB and show the amount in coins.
  const fmt = (kb) => (kb < 0 ? "−" : "+") + Math.abs(kb * COINS_PER_KB).toFixed(1);
  const plain = (kb) => (kb < 0 ? "−" : "") + Math.abs(kb * COINS_PER_KB).toFixed(1);
  const ratioStr = (d, r) => (r > 0 ? (d / r).toFixed(2) : "∞");
  const fmtNum = (x) => String(Math.round(x * 1000) / 1000);

  function ago(ts) {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    const h = Math.round(m / 60);
    if (h < 48) return h + " h ago";
    return Math.round(h / 24) + " days ago";
  }

  /* ---------- Rich text: gold coin + colors ---------- */
  // Text mini-format used in the panel:
  //   🪙            -> a gold coin
  //   {g|text}      -> green   {r|text} red   {a|text} amber   {y|text} gold   {m|text} muted
  function appendText(parent, text) {
    text.split("🪙").forEach((part, i) => {
      if (i) {
        const c = document.createElement("span");
        c.className = "coin";
        parent.appendChild(c);
      }
      if (part) parent.appendChild(document.createTextNode(part));
    });
  }

  function appendRich(parent, line) {
    const re = /\{([gramy])\|([^}]*)\}/g;
    let last = 0;
    let m;
    while ((m = re.exec(line))) {
      appendText(parent, line.slice(last, m.index));
      const span = document.createElement("span");
      span.className = "c-" + m[1];
      appendText(span, m[2]);
      parent.appendChild(span);
      last = re.lastIndex;
    }
    appendText(parent, line.slice(last));
  }

  function set(el, lines, cls) {
    el.textContent = "";
    (Array.isArray(lines) ? lines : [lines]).forEach((line, i) => {
      if (i) el.appendChild(document.createElement("br"));
      appendRich(el, line);
    });
    el.className = [...el.classList].filter((c) => c === "row" || c === "big").join(" ");
    if (cls) el.classList.add(cls);
  }

  const L = (color, text) => `{${color}|${text}}`;

  // colour for a (done, received) situation: red = locked, amber = almost locked, green = fine
  function lvl(done, received) {
    if (currencyOf(done, received) < 0) return "r";
    const ratio = received > 0 ? done / received : Infinity;
    return ratio < MIN_RATIO + WARN_MARGIN ? "a" : "g";
  }

  // Two separate lines for "before -> after":
  //   Currency 52.0 → 31.0 🪙 (−21.0)
  //   Ratio 0.68 → 0.59
  function currencyLine(d1, r1, d2, r2) {
    const c1 = currencyOf(d1, r1);
    const c2 = currencyOf(d2, r2);
    const delta = c2 - c1;
    return `${L("m", "Currency")} ${plain(c1)} → ${L(lvl(d2, r2), plain(c2))} 🪙 (${L(delta < 0 ? "r" : "g", fmt(delta))})`;
  }
  function ratioLine(d1, r1, d2, r2) {
    return `${L("m", "Ratio")} ${ratioStr(d1, r1)} → ${L(lvl(d2, r2), ratioStr(d2, r2))}`;
  }

  /* ---------- Reading the Done / Received card ---------- */

  function toNumber(raw) {
    let s = raw.replace(/\s/g, "");
    if (s.includes(",") && !s.includes(".")) {
      s = /,\d{3}$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
    return parseFloat(s);
  }

  function parseSizes(text) {
    const out = [];
    const re = /([+-]?)\s*(\d[\d.,]*)\s*(GB|MB|kB|B)\b/gi;
    let m;
    while ((m = re.exec(text))) {
      const n = toNumber(m[2]);
      if (!isNaN(n)) {
        out.push({ kb: n * UNIT_TO_KB[m[3].toLowerCase()], extra: m[1] === "+" });
      }
    }
    return out;
  }

  function leavesFor(label) {
    const want = label.toLowerCase();
    return [...document.querySelectorAll(LEAF_TAGS)].filter(
      (el) => el.children.length === 0 && el.textContent.trim().toLowerCase() === want
    );
  }

  function readValue(label) {
    for (const leaf of leavesFor(label)) {
      let box = leaf.parentElement;
      for (let i = 0; i < 2 && box; i++, box = box.parentElement) {
        const sizes = parseSizes(box.innerText || "");
        if (sizes.length) {
          const main = sizes.find((s) => !s.extra) || sizes[0];
          const extra = sizes
            .filter((s) => s !== main && s.extra)
            .reduce((sum, s) => sum + s.kb, 0);
          return main.kb + (COUNT_EXTRA_IN_TOTALS ? extra : 0);
        }
      }
    }
    return null;
  }

  /* ---------- Shared look ---------- */

  const THEME_CSS = `
    :host { all: initial; }
    .box { box-sizing: border-box; padding: 12px 14px; border-radius: 10px;
      background: linear-gradient(160deg, #2b2214 0%, #1a140a 100%);
      color: #f1e2b8; border: 1px solid #b8912b;
      font: 13px/1.4 ui-monospace, Menlo, Consolas, monospace;
      box-shadow: 0 4px 18px rgba(0,0,0,.5), inset 0 0 0 1px rgba(255,215,120,.12); }
    .float { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: 290px; }
    .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
    .title { font-weight: 600; letter-spacing: 1.5px; color: #e8c24f; }
    button { background: none; border: 0; color: #e8c24f; cursor: pointer; font: inherit; font-size: 15px; }
    .big { font-size: 28px; line-height: 1; margin: 2px 0 4px; font-weight: 600; }
    .muted { color: #a8946a; }
    .c-g { color: #6fdc8c; } .c-a { color: #f0a93b; } .c-r { color: #ef6f5e; }
    .c-y { color: #f5c542; } .c-m { color: #a8946a; }
    .coin { display: inline-block; position: relative; width: .95em; height: .95em;
      border-radius: 50%; vertical-align: -0.14em; margin: 0 .12em;
      background: radial-gradient(circle at 35% 30%, #fff3b0 0%, #f7cf4a 35%, #d9a521 70%, #a97a12 100%);
      box-shadow: inset 0 0 0 1px #8a6512, 0 0 4px rgba(245,197,66,.45); }
    .coin::after { content: ""; position: absolute; inset: 22%; border-radius: 50%;
      border: 1px solid rgba(122,86,10,.65); }
    .row { margin-top: 8px; }
    #stamp { font-size: 11px; margin-top: 2px; }
    .tabs { display: flex; margin-top: 10px; border-bottom: 1px solid #3a2f17; }
    .tab { flex: 1; padding: 6px 0; font-size: 12px; letter-spacing: .5px; color: #a8946a;
      border-bottom: 2px solid transparent; margin-bottom: -1px; }
    .tab.active { color: #f5c542; border-bottom-color: #e8c24f; }
    .inputs { display: flex; gap: 8px; margin-top: 10px; }
    .inputs label { flex: 1; font-size: 11px; color: #a8946a; text-align: left; }
    input { width: 100%; box-sizing: border-box; margin-top: 2px; padding: 4px 6px;
      background: #130e06; color: #f1e2b8; border: 1px solid #6b5420; border-radius: 4px; font: inherit; }
    input:focus { outline: none; border-color: #e8c24f; }
    .reset { align-self: flex-end; box-sizing: border-box; width: 28px; height: 27px; padding: 0;
      border: 1px solid #6b5420; border-radius: 4px; background: #130e06; font-size: 15px; line-height: 1; }
    .reset:not(:disabled):hover { border-color: #e8c24f; }
    .reset:disabled { opacity: .35; cursor: default; }
    .hidden { display: none; }
  `;

  const stopKeys = (input) =>
    ["keydown", "keyup", "keypress"].forEach((t) =>
      input.addEventListener(t, (e) => e.stopPropagation())
    );

  /* ---------- Main panel (bottom-right) ---------- */

  function ensurePanel() {
    if (host && host.isConnected) return;
    host = document.createElement("div");
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>${THEME_CSS}</style>
      <div class="box float">
        <div class="head"><span class="title"><span class="coin"></span> AUDIT COINS</span><button id="toggle" title="Collapse">–</button></div>
        <div id="body">
          <div class="big" id="currency"></div>
          <div id="status"></div>
          <div id="stamp"></div>
          <div class="tabs">
            <button class="tab" id="tabReceive">Receiving</button>
            <button class="tab" id="tabGive">Doing</button>
          </div>
          <datalist id="projList"></datalist>
          <div id="paneReceive">
            <div class="inputs">
              <label style="flex: 1.6">Project<input id="projR" type="text" list="projList" placeholder="type a name" autocomplete="off"></label>
              <label>XP (kB)<input id="costR" type="number" min="0" step="any" placeholder="auto"></label>
              <button class="reset" id="resetR" title="Reset the XP to the school's data">↺</button>
            </div>
            <div class="inputs">
              <label style="flex: 0 0 46%">Group size<input id="groupR" type="number" min="1" step="1"></label>
            </div>
            <div id="idxNoteR" class="row muted"></div>
            <div id="hintR" class="row muted"></div>
            <div id="recv1" class="row"></div>
            <div id="recvAll" class="row"></div>
          </div>
          <div id="paneGive" class="hidden">
            <div class="inputs">
              <label style="flex: 1.6">Project<input id="projG" type="text" list="projList" placeholder="type a name" autocomplete="off"></label>
              <label>XP (kB)<input id="costG" type="number" min="0" step="any" placeholder="auto"></label>
              <button class="reset" id="resetG" title="Reset the XP to the school's data">↺</button>
            </div>
            <div id="idxNoteG" class="row muted"></div>
            <div id="hintG" class="row muted"></div>
            <div id="give1" class="row"></div>
            <div id="unlock" class="row"></div>
          </div>
        </div>
      </div>`;
    document.documentElement.appendChild(host);

    ui = {};
    [
      "toggle", "body", "currency", "status", "stamp", "tabReceive", "tabGive",
      "paneReceive", "paneGive", "projList",
      "projR", "costR", "resetR", "groupR", "idxNoteR", "hintR", "recv1", "recvAll",
      "projG", "costG", "resetG", "idxNoteG", "hintG", "give1", "unlock",
    ].forEach((id) => (ui[id] = root.getElementById(id)));

    ui.projR.value = settings.projectR;
    ui.costR.value = settings.costR;
    ui.groupR.value = settings.groupR;
    ui.projG.value = settings.projectG;
    ui.costG.value = settings.costG;
    fillProjectList();

    // typing in the XP / group boxes
    const onInput = () => {
      settings.costR = ui.costR.value;
      settings.groupR = ui.groupR.value;
      settings.costG = ui.costG.value;
      saveSettings();
      render();
    };
    ["costR", "groupR", "costG"].forEach((id) => {
      ui[id].addEventListener("input", onInput);
      stopKeys(ui[id]);
    });

    // picking a project fills the XP; the reset button puts the school's XP back
    SIDES.forEach((side) => {
      ui["proj" + side].addEventListener("input", () => {
        settings["project" + side] = ui["proj" + side].value;
        const entry = lookupProject(settings["project" + side]);
        if (entry) setCost(side, fmtNum(entry.xp));
        saveSettings();
        render();
      });
      stopKeys(ui["proj" + side]);
      ui["reset" + side].addEventListener("click", () => {
        const entry = lookupProject(settings["project" + side]);
        if (!entry) return;
        setCost(side, fmtNum(entry.xp));
        saveSettings();
        render();
      });
    });

    ui.tabReceive.addEventListener("click", () => { settings.tab = "receive"; saveSettings(); render(); });
    ui.tabGive.addEventListener("click", () => { settings.tab = "give"; saveSettings(); render(); });
    ui.toggle.addEventListener("click", () => {
      const hidden = ui.body.classList.toggle("hidden");
      ui.toggle.textContent = hidden ? "+" : "–";
    });
  }

  function setCost(side, value) {
    settings["cost" + side] = value;
    if (ui) ui["cost" + side].value = value;
  }

  /* ---------- Project list from the school's own data ---------- */

  function lookupProject(name) {
    if (!indexCache || !name) return null;
    return indexCache.projects[String(name).trim().toLowerCase()] || null;
  }

  // Walks the JSON and collects every object that has attrs.baseXp (the project's XP in bytes).
  function extractProjects(root) {
    const out = {};
    const seen = new Set();
    (function walk(node) {
      if (!node || typeof node !== "object" || seen.has(node)) return;
      seen.add(node);
      const a = !Array.isArray(node) && node.attrs;
      if (a && typeof a.baseXp === "number" && a.baseXp > 0) {
        const name = String(a.displayedName || node.key || node.name || "").trim();
        if (name) {
          const k = name.toLowerCase();
          const active = node.lifeCycle === undefined || node.lifeCycle === "active";
          if (!out[k] || (!out[k].active && active)) {
            out[k] = {
              name,
              xp: a.baseXp * BASE_XP_TO_KB,
              groupMin: typeof a.groupMin === "number" ? a.groupMin : undefined,
              groupMax: typeof a.groupMax === "number" ? a.groupMax : undefined,
              active,
            };
          }
        }
      }
      for (const v of Object.values(node)) walk(v);
    })(root);
    return out;
  }

  function fillProjectList() {
    if (!ui || !ui.projList) return;
    ui.projList.textContent = "";
    if (!indexCache) return;
    Object.values(indexCache.projects)
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((p) => {
        const o = document.createElement("option");
        o.value = p.name;
        o.label = fmtNum(p.xp) + " kB";
        ui.projList.appendChild(o);
      });
  }

  function renderIndexNote(side) {
    if (!ui) return;
    const note = ui["idxNote" + side];
    const entry = lookupProject(settings["project" + side]);
    const same = entry && Math.abs(num(settings["cost" + side]) - entry.xp) < 0.0005;
    ui["reset" + side].disabled = !entry || !!same;

    if (entry) {
      const groups =
        side === "R" && entry.groupMax > 1 ? ` · groups of ${entry.groupMin}–${entry.groupMax}` : "";
      if (same) {
        set(note, `${L("g", "✓")} ${entry.name}: ${fmtNum(entry.xp)} kB, from the school's data${groups}`, "muted");
      } else {
        set(note, `${entry.name} is ${fmtNum(entry.xp)} kB in the school's data. Press ↺ to put it back.${groups}`, "muted");
      }
    } else if (indexCache) {
      set(note, `Project list loaded: ${Object.keys(indexCache.projects).length} projects. Type a name to fill the XP.`, "muted");
    } else if (indexLoading) {
      set(note, "Loading the project list…", "muted");
    } else if (indexError) {
      set(note, `${L("a", "Couldn't load the project list")} (${indexError}). Type the XP by hand.`, "muted");
    } else {
      set(note, "");
    }
  }

  async function loadProjectIndex(force) {
    const fresh =
      indexCache && indexCache.v === INDEX_VERSION && Date.now() - indexCache.fetchedAt < INDEX_MAX_AGE_MS;
    if (!force && fresh) return;
    indexLoading = true;
    SIDES.forEach(renderIndexNote);
    try {
      const res = await fetch(location.origin + OBJECT_API_PATH, { credentials: "include" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const projects = extractProjects(await res.json());
      if (!Object.keys(projects).length) throw new Error("no projects with baseXp found");
      indexCache = { v: INDEX_VERSION, fetchedAt: Date.now(), projects };
      indexError = null;
      if (store) store.set({ projectIndex: indexCache });
      // a project name typed earlier, before the list existed
      SIDES.forEach((side) => {
        const entry = lookupProject(settings["project" + side]);
        if (entry && !num(settings["cost" + side])) {
          setCost(side, fmtNum(entry.xp));
          saveSettings();
        }
      });
    } catch (e) {
      indexError = String((e && e.message) || e);
    }
    indexLoading = false;
    fillProjectList();
    if (ui && state) render();
    else SIDES.forEach(renderIndexNote);
  }

  /* ---------- Receiving / Doing / main render ---------- */

  function renderReceive(done, received) {
    const cost = num(settings.costR);
    if (!cost) {
      set(ui.hintR, "Pick the project you submit (or type its XP) to see what its audits cost you.", "muted");
      set(ui.recv1, "");
      set(ui.recvAll, "");
      return;
    }
    const group = grp(settings.groupR);
    const per = perAudit(settings.costR, settings.groupR);
    set(ui.hintR, `Per audit: ${per.toFixed(1)} kB (${fmtNum(cost)} ÷ ${AUDITS_PER_PROJECT}${group > 1 ? " ÷ " + group : ""})`, "muted");

    const rOne = received + per;
    const rAll = received + per * AUDITS_PER_PROJECT;
    set(ui.recv1, [
      L("y", "Receive 1 audit"),
      currencyLine(done, received, done, rOne),
      ratioLine(done, received, done, rOne),
    ]);
    set(ui.recvAll, [
      L("y", `Receive all ${AUDITS_PER_PROJECT} audits`),
      currencyLine(done, received, done, rAll),
      ratioLine(done, received, done, rAll),
    ]);
  }

  function renderGive(done, received) {
    const cost = num(settings.costG);
    if (!cost) {
      set(ui.hintG, "Pick the project you audit (or type its XP) to see what you earn.", "muted");
      set(ui.give1, "");
      set(ui.unlock, "");
      return;
    }
    const per = perAudit(settings.costG, 1); // you always audit alone
    set(ui.hintG, `Per audit: ${per.toFixed(1)} kB (${fmtNum(cost)} ÷ ${AUDITS_PER_PROJECT})`, "muted");

    const dAfter = done + per;
    set(ui.give1, [
      L("y", "Do 1 audit"),
      currencyLine(done, received, dAfter, received),
      ratioLine(done, received, dAfter, received),
    ]);
    const currency = currencyOf(done, received);
    if (currency < 0 && per > 0) {
      set(ui.unlock, `Audits like this needed to submit again: ${L("a", String(Math.ceil(-currency / per)))}`);
    } else {
      set(ui.unlock, "");
    }
  }

  function render() {
    if (!ui || !state) return;
    const { done, received } = state;
    const currency = currencyOf(done, received);
    const l = lvl(done, received);

    set(ui.currency, `${L(l, plain(currency))} 🪙`);
    set(
      ui.status,
      `Ratio ${L(l, ratioStr(done, received))} · ` +
        (currency >= 0 ? L(l, "can submit ✓") : L("r", `locked ✗ (needs ≥ ${MIN_RATIO})`))
    );
    set(
      ui.stamp,
      state.live ? "" : `Numbers from ${ago(state.savedAt)} · open the page with Done/Received to refresh`,
      "muted"
    );

    const give = settings.tab === "give";
    ui.tabReceive.classList.toggle("active", !give);
    ui.tabGive.classList.toggle("active", give);
    ui.paneReceive.classList.toggle("hidden", give);
    ui.paneGive.classList.toggle("hidden", !give);

    renderReceive(done, received);
    renderGive(done, received);
    SIDES.forEach(renderIndexNote);
    renderBadge();
  }

  /* ---------- Coin badge next to the ratio on the page ---------- */

  function removeBadge() {
    if (badgeHost) badgeHost.remove();
    badgeHost = null;
    badgeUi = null;
  }

  function createBadge() {
    badgeHost = document.createElement("div");
    badgeHost.style.cssText = "display:block;align-self:flex-start;margin:0;";
    const root = badgeHost.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>${THEME_CSS}
        .pill { display: inline-flex; align-items: center; gap: 10px; padding: 8px 14px; border-radius: 999px;
          background: linear-gradient(160deg, #2b2214 0%, #1a140a 100%); border: 1px solid #b8912b;
          color: #f1e2b8; font: 13px/1.2 ui-monospace, Menlo, Consolas, monospace;
          box-shadow: inset 0 0 0 1px rgba(255,215,120,.12); }
        .pill .coin { width: 22px; height: 22px; margin: 0; }
        #amt { font-size: 24px; font-weight: 600; }
      </style>
      <div class="pill"><span class="coin"></span><span id="amt"></span><span id="st" class="muted"></span></div>`;
    badgeUi = { amt: root.getElementById("amt"), st: root.getElementById("st") };
  }

  function renderBadge() {
    if (!badgeUi || !state) return;
    const { done, received } = state;
    const currency = currencyOf(done, received);
    const l = lvl(done, received);
    set(badgeUi.amt, L(l, plain(currency)));
    set(
      badgeUi.st,
      currency >= 0 ? `coins · ${L(l, "can submit ✓")}` : `coins · ${L("r", `locked (ratio under ${MIN_RATIO})`)}`
    );
  }

  // Puts the badge between the big ratio and the Done / Received bars.
  function placeBadge() {
    const d = leavesFor("Done")[0];
    const r = leavesFor("Received")[0];
    if (!d || !r) return removeBadge();
    let common = d.parentElement;
    while (common && !common.contains(r)) common = common.parentElement;
    if (!common) return removeBadge();
    let wrap = common;
    while (wrap.parentElement && wrap.parentElement.children.length === 1) wrap = wrap.parentElement;
    const parent = wrap.parentElement;
    if (!parent || parent === document.body || parent === document.documentElement) return removeBadge();

    if (!badgeHost) createBadge();
    if (!(badgeHost.isConnected && badgeHost.nextElementSibling === wrap)) {
      wrap.insertAdjacentElement("beforebegin", badgeHost);
    }
    renderBadge();
  }

  /* ---------- Scanning ---------- */

  function scan() {
    const done = readValue("Done");
    const received = readValue("Received");
    if (done != null && received != null) {
      state = { done, received, savedAt: Date.now(), live: true };
      const changed = !lastStored || lastStored.done !== done || lastStored.received !== received;
      if (store && (changed || Date.now() - lastStoredAt > 60000)) {
        store.set({ snapshot: { done, received, savedAt: state.savedAt } });
        lastStored = { done, received };
        lastStoredAt = Date.now();
      }
    } else if (state) {
      state.live = false; // not on the page with the card: keep the last known numbers
    }
    if (state) {
      ensurePanel();
      render();
    }
    if (state && state.live) placeBadge();
    else removeBadge();
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(scan, 300);
  }

  function start() {
    new MutationObserver(schedule).observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    scan();
    loadProjectIndex(false);
  }

  if (store) {
    store.get(
      ["costR", "groupR", "projectR", "costG", "projectG", "tab", "cost", "group", "snapshot", "projectIndex"],
      (r) => {
        r = r || {};
        // older versions saved a single cost/group: treat it as the "receiving" one
        settings.costR = r.costR !== undefined ? r.costR : r.cost !== undefined ? r.cost : "";
        settings.groupR = r.groupR !== undefined ? r.groupR : r.group !== undefined ? r.group : 1;
        if (r.projectR !== undefined) settings.projectR = r.projectR;
        if (r.costG !== undefined) settings.costG = r.costG;
        if (r.projectG !== undefined) settings.projectG = r.projectG;
        if (r.tab) settings.tab = r.tab;
        if (r.projectIndex && r.projectIndex.projects && r.projectIndex.v === INDEX_VERSION) {
          indexCache = r.projectIndex;
        }
        if (r.snapshot) state = { ...r.snapshot, live: false };
        start();
      }
    );
    chrome.storage.onChanged.addListener((changes) => {
      if (changes.snapshot && changes.snapshot.newValue && !(state && state.live)) {
        state = { ...changes.snapshot.newValue, live: false };
        ensurePanel();
        render();
      }
    });
  } else {
    start();
  }
})();