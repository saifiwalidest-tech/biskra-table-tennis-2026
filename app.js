(() => {
  const REPO_OWNER = "saifiwalidest-tech";
  const REPO_NAME = "biskra-table-tennis-2026";
  const STATE_PATH = "state.json";
  const TOKEN_KEY = "biskra_tt_owner_token_v1";
  const DRAFT_KEY = "biskra_tt_owner_draft_v1";
  const ARABIC_LETTERS = ["أ", "ب", "ج", "د", "ه", "و", "ز", "ح", "ط", "ي", "ك", "ل"];
  const SET_SCORES = ["3-0", "3-1", "3-2", "2-3", "1-3", "0-3"];

  let state = createEmptyState();
  let activeDivision = "men";
  let activeView = "roster";
  let ownerToken = localStorage.getItem(TOKEN_KEY) || "";
  let isOwner = false;
  let dirty = false;
  let lastUpdated = null;
  let isDrawing = false;

  function createEmptyState() {
    return {
      men: { label: "الذكور", roster: [], groups: [], knockout: {}, drawMeta: null },
      women: { label: "الإناث", roster: [], groups: [], knockout: {}, drawMeta: null },
    };
  }

  function normalizeDivision(div) {
    const safeRoster = Array.isArray(div?.roster)
      ? div.roster
          .map((p) => ({
            name: String(p.name || "").trim(),
            wilaya: String(p.wilaya || "").trim(),
            present: p.present !== false,
          }))
          .filter((p) => p.name)
      : [];
    return {
      label: div?.label || "",
      roster: safeRoster,
      groups: Array.isArray(div?.groups) ? div.groups : [],
      knockout: div?.knockout && typeof div.knockout === "object" ? div.knockout : {},
      drawMeta: div?.drawMeta || null,
    };
  }

  function setOwnerUI() {
    document.body.classList.toggle("owner-mode", isOwner);
    const authBtn = document.getElementById("btn-owner-auth");
    const modeText = document.getElementById("mode-text");
    const syncMeta = document.getElementById("sync-meta");

    if (isOwner) {
      authBtn.textContent = "🔓 خروج المالك";
      modeText.textContent = dirty
        ? "✏️ وضع المالك — لديك تعديلات غير منشورة (اضغط «حفظ ونشر للجميع»)."
        : "✏️ وضع المالك مفعّل — يمكنك تسجيل الحضور وإجراء القرعة ونشر النتائج.";
    } else {
      authBtn.textContent = "🔐 دخول المالك";
      modeText.textContent = "👁️ وضع المشاهدة فقط — التعديل متاح لصاحب المشروع فقط.";
    }

    syncMeta.textContent = lastUpdated
      ? `آخر تحديث رسمي: ${new Date(lastUpdated).toLocaleString("ar-DZ")}`
      : "بانتظار تسجيل اللاعبين";
  }

  function saveDraftIfOwner() {
    if (!isOwner) return;
    dirty = true;
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ state, savedAt: new Date().toISOString() }));
    setOwnerUI();
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  async function verifyOwnerToken(token) {
    if (!token) return false;
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}`, {
        headers: { Authorization: `token ${token}`, Accept: "application/vnd.github+json" },
        cache: "no-store",
      });
      if (!res.ok) return false;
      const repo = await res.json();
      return Boolean(repo && repo.permissions && repo.permissions.push);
    } catch {
      return false;
    }
  }

  async function fetchOfficialState(showMsg = false) {
    const ts = Date.now();
    const urls = [
      `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/main/${STATE_PATH}?t=${ts}`,
      `./${STATE_PATH}?t=${ts}`,
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) continue;
        const data = await res.json();
        if (data && data.men && data.women) {
          state = { men: normalizeDivision(data.men), women: normalizeDivision(data.women) };
          lastUpdated = data.updatedAt || null;
          dirty = false;
          render();
          setOwnerUI();
          if (showMsg) showToast("تم تحديث النتائج الرسمية.");
          return true;
        }
      } catch {
        // try next fallback
      }
    }
    render();
    setOwnerUI();
    return false;
  }

  async function publishStateToGitHub() {
    if (!isOwner || !ownerToken) return showToast("سجّل الدخول كمالك أولًا.");
    const btn = document.getElementById("btn-publish");
    btn.disabled = true;
    btn.textContent = "⏳ جارٍ النشر...";
    try {
      const apiUrl = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/${STATE_PATH}`;
      let sha;
      const getRes = await fetch(`${apiUrl}?t=${Date.now()}`, {
        headers: { Authorization: `token ${ownerToken}`, Accept: "application/vnd.github+json" },
        cache: "no-store",
      });
      if (getRes.ok) sha = (await getRes.json()).sha;

      const updatedAt = new Date().toISOString();
      const payload = JSON.stringify({ updatedAt, men: state.men, women: state.women }, null, 2);
      const putRes = await fetch(apiUrl, {
        method: "PUT",
        headers: {
          Authorization: `token ${ownerToken}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: `chore: update official table tennis results (${updatedAt.slice(0, 16)})`,
          content: utf8ToBase64(payload),
          ...(sha ? { sha } : {}),
          branch: "main",
        }),
      });
      if (!putRes.ok) {
        const err = await putRes.json().catch(() => ({}));
        throw new Error(err.message || `HTTP ${putRes.status}`);
      }
      lastUpdated = updatedAt;
      dirty = false;
      localStorage.removeItem(DRAFT_KEY);
      setOwnerUI();
      showToast("✅ تم حفظ النتائج ونشرها لجميع المتصفحات!");
    } catch (err) {
      showToast(`تعذر النشر: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "☁️ حفظ ونشر للجميع";
    }
  }

  function parseScore(score) {
    if (!score || !/^\d+-\d+$/.test(score)) return null;
    const [a, b] = score.split("-").map(Number);
    return { a, b };
  }

  // ITTF Scoring: Win = 2 pts, Loss = 1 pt; Tiebreaks: H2H (2-way) -> Set Diff -> Sets Won
  function computeGroupStandings(group) {
    const stats = {};
    for (const p of group.players) {
      stats[p.id] = {
        ...p,
        groupId: group.id,
        groupName: group.name,
        played: 0,
        won: 0,
        lost: 0,
        setsFor: 0,
        setsAgainst: 0,
        points: 0,
      };
    }

    for (const m of group.matches) {
      const sc = parseScore(m.result);
      if (!sc) continue;
      const p1 = stats[m.p1];
      const p2 = stats[m.p2];
      if (!p1 || !p2) continue;
      p1.played++; p2.played++;
      p1.setsFor += sc.a; p1.setsAgainst += sc.b;
      p2.setsFor += sc.b; p2.setsAgainst += sc.a;
      if (sc.a > sc.b) {
        p1.won++; p1.points += 2;
        p2.lost++; p2.points += 1;
      } else if (sc.b > sc.a) {
        p2.won++; p2.points += 2;
        p1.lost++; p1.points += 1;
      }
    }

    const headToHead = (idA, idB) => {
      for (const m of group.matches) {
        const sc = parseScore(m.result);
        if (!sc) continue;
        if (m.p1 === idA && m.p2 === idB) return sc.b - sc.a;
        if (m.p1 === idB && m.p2 === idA) return sc.a - sc.b;
      }
      return 0;
    };

    const rows = Object.values(stats).map((r) => ({ ...r, setDiff: r.setsFor - r.setsAgainst }));
    const ptsCount = {};
    for (const r of rows) ptsCount[r.points] = (ptsCount[r.points] || 0) + 1;

    rows.sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (ptsCount[a.points] === 2) {
        const h2h = headToHead(a.id, b.id);
        if (h2h !== 0) return h2h;
      }
      if (b.setDiff !== a.setDiff) return b.setDiff - a.setDiff;
      if (b.setsFor !== a.setsFor) return b.setsFor - a.setsFor;
      return a.seed - b.seed;
    });
    return rows;
  }

  function computeDivisionSummary(div) {
    const groupStandings = div.groups.map((g) => ({ group: g, rows: computeGroupStandings(g) }));
    const leaders = groupStandings.filter((gs) => gs.rows.length > 0).map((gs) => ({ ...gs.rows[0], role: "متصدر مجموعة" }));
    const runnersUp = groupStandings.filter((gs) => gs.rows.length > 1).map((gs) => ({ ...gs.rows[1], role: "ثاني مجموعة" }));

    const cmp = (a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.setDiff !== a.setDiff) return b.setDiff - a.setDiff;
      if (b.setsFor !== a.setsFor) return b.setsFor - a.setsFor;
      return a.groupId.localeCompare(b.groupId);
    };
    leaders.sort(cmp);
    runnersUp.sort(cmp);

    const needed = Math.max(0, 8 - leaders.length);
    const wildcardIds = new Set(runnersUp.slice(0, needed).map((r) => r.id));
    const qualified = [...leaders, ...runnersUp.slice(0, needed).map((r) => ({ ...r, role: "أفضل ثاني" }))].slice(0, 8);

    const totalMatches = div.groups.reduce((s, g) => s + g.matches.length, 0);
    const playedMatches = div.groups.reduce((s, g) => s + g.matches.filter((m) => Boolean(parseScore(m.result))).length, 0);
    const presentCount = div.roster.filter((p) => p.present !== false).length;

    return { groupStandings, leaders, runnersUp, wildcardIds, qualified, totalMatches, playedMatches, neededWildcards: needed, presentCount };
  }

  function cryptoShuffle(list) {
    const arr = [...list];
    const buf = new Uint32Array(arr.length);
    crypto.getRandomValues(buf);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = buf[i] % (i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function makeVerificationCode() {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  }

  function generateRoundRobinMatches(groupId, players) {
    if (players.length === 4) {
      const [p1, p2, p3, p4] = players;
      return [
        { id: `${groupId}-R1-M1`, round: 1, p1: p1.id, p2: p4.id, result: null },
        { id: `${groupId}-R1-M2`, round: 1, p1: p2.id, p2: p3.id, result: null },
        { id: `${groupId}-R2-M1`, round: 2, p1: p4.id, p2: p2.id, result: null },
        { id: `${groupId}-R2-M2`, round: 2, p1: p3.id, p2: p1.id, result: null },
        { id: `${groupId}-R3-M1`, round: 3, p1: p1.id, p2: p2.id, result: null },
        { id: `${groupId}-R3-M2`, round: 3, p1: p3.id, p2: p4.id, result: null },
      ];
    }
    const list = [...players];
    if (list.length % 2 === 1) list.push(null);
    const n = list.length;
    const matches = [];
    for (let r = 0; r < n - 1; r++) {
      for (let i = 0; i < n / 2; i++) {
        const a = list[i];
        const b = list[n - 1 - i];
        if (!a || !b) continue;
        matches.push({ id: `${groupId}-R${r + 1}-M${i + 1}`, round: r + 1, p1: a.id, p2: b.id, result: null });
      }
      const fixed = list[0];
      const rest = list.slice(1);
      rest.unshift(rest.pop());
      list.splice(0, list.length, fixed, ...rest);
    }
    return matches;
  }

  function buildGroupsFromOrder(orderedPlayers, prefix) {
    const numGroups = Math.max(1, Math.round(orderedPlayers.length / 4));
    const groups = Array.from({ length: numGroups }, (_, idx) => ({
      id: `${prefix}${idx + 1}`,
      name: `المجموعة ${ARABIC_LETTERS[idx] || idx + 1}`,
      players: [],
      matches: [],
    }));
    orderedPlayers.forEach((p, idx) => {
      const g = groups[idx % numGroups];
      const seed = g.players.length + 1;
      g.players.push({ id: `${g.id}-${seed}`, seed, name: p.name, wilaya: p.wilaya || "" });
    });
    for (const g of groups) g.matches = generateRoundRobinMatches(g.id, g.players);
    return groups;
  }

  function switchToView(viewName) {
    activeView = viewName;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === viewName));
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    document.getElementById(`view-${viewName}`).classList.add("active");
  }

  async function runElectronicDraw(animated) {
    if (!isOwner || isDrawing) return;
    const div = state[activeDivision];
    const presentPlayers = div.roster.filter((p) => p.present !== false);
    if (presentPlayers.length < 4) return showToast("يجب حضور 4 لاعبين على الأقل لإجراء القرعة.");
    if (div.groups.length > 0 && !confirm("توجد قرعة سابقة. هل تريد إعادة القرعة ومسح نتائج المجموعات الحالية؟")) return;

    isDrawing = true;
    const prefix = activeDivision === "men" ? "M" : "W";
    const shuffled = cryptoShuffle(presentPlayers);
    const numGroups = Math.max(1, Math.round(shuffled.length / 4));
    const spotlight = document.getElementById("draw-spotlight");
    const spName = document.getElementById("spotlight-name");
    const spMeta = document.getElementById("spotlight-meta");
    const bar = document.getElementById("draw-progress-bar");

    if (animated && spotlight && spName && spMeta && bar) {
      spotlight.classList.add("rolling");
      const drawnGroups = Array.from({ length: numGroups }, (_, idx) => ({
        id: `${prefix}${idx + 1}`,
        name: `المجموعة ${ARABIC_LETTERS[idx] || idx + 1}`,
        players: [],
        matches: [],
      }));
      for (let i = 0; i < shuffled.length; i++) {
        for (let t = 0; t < 4; t++) {
          spName.textContent = shuffled[(i + t) % shuffled.length].name;
          spMeta.textContent = "جارٍ السحب العشوائي...";
          await new Promise((r) => setTimeout(r, 65));
        }
        const player = shuffled[i];
        const g = drawnGroups[i % numGroups];
        const seed = g.players.length + 1;
        g.players.push({ id: `${g.id}-${seed}`, seed, name: player.name, wilaya: player.wilaya || "" });
        spName.textContent = `🎯 ${player.name}${player.wilaya ? ` (${player.wilaya})` : ""}`;
        spMeta.textContent = `→ ${g.name} • (${i + 1} / ${shuffled.length})`;
        bar.style.width = `${Math.round(((i + 1) / shuffled.length) * 100)}%`;
        await new Promise((r) => setTimeout(r, 260));
      }
      for (const g of drawnGroups) g.matches = generateRoundRobinMatches(g.id, g.players);
      div.groups = drawnGroups;
      spotlight.classList.remove("rolling");
    } else {
      div.groups = buildGroupsFromOrder(shuffled, prefix);
    }

    div.knockout = {};
    div.drawMeta = {
      drawnAt: new Date().toISOString(),
      verificationCode: makeVerificationCode(),
      totalPlayers: shuffled.length,
      groupCount: div.groups.length,
      mode: animated ? "قرعة مباشرة أمام الجمهور" : "قرعة إلكترونية سريعة",
    };
    isDrawing = false;
    saveDraftIfOwner();
    render();
    showToast(`✅ تمت القرعة العشوائية (رمز التحقق: ${div.drawMeta.verificationCode}). اضغط «حفظ ونشر للجميع».`);
  }

  function renderStats(summary) {
    document.getElementById("badge-men").textContent = state.men.roster.length;
    document.getElementById("badge-women").textContent = state.women.roster.length;
    const div = state[activeDivision];
    const pct = summary.totalMatches ? Math.round((summary.playedMatches / summary.totalMatches) * 100) : 0;

    document.getElementById("stats-strip").innerHTML = `
      <div class="stat-card"><div class="stat-label">الحاضرون / المسجلون</div><div class="stat-value">${summary.presentCount} / ${div.roster.length}</div></div>
      <div class="stat-card"><div class="stat-label">حالة القرعة</div><div class="stat-value" style="font-size:1.1rem">${div.groups.length > 0 ? `تمت (${div.groups.length} مجموعات)` : "بانتظار القرعة"}</div></div>
      <div class="stat-card"><div class="stat-label">مباريات المجموعات</div><div class="stat-value">${summary.playedMatches} / ${summary.totalMatches} <small style="font-size:0.8rem;color:#4f6477">(${pct}%)</small></div></div>
      <div class="stat-card"><div class="stat-label">بطاقات التأهل</div><div class="stat-value">${summary.leaders.length} متصدر + ${summary.neededWildcards} أفضل ثاني</div></div>
    `;
  }

  function renderRoster(summary) {
    const container = document.getElementById("view-roster");
    const div = state[activeDivision];
    const divTitle = activeDivision === "men" ? "الذكور" : "الإناث";
    const rosterLocked = div.groups.length > 0;
    const canEditRoster = isOwner && !rosterLocked;

    const drawMetaHtml = div.drawMeta
      ? `<span class="draw-meta-pill">✅ آخر قرعة: ${new Date(div.drawMeta.drawnAt).toLocaleString("ar-DZ")} • رمز التحقق: ${esc(div.drawMeta.verificationCode)}</span>`
      : `<span class="draw-meta-pill">⏳ تأكد من الحضور ثم أجرِ القرعة — الإضافة والحذف متاح الآن</span>`;

    const drawControlsHtml = isOwner
      ? `<div class="draw-controls no-print">
           <button id="btn-draw-live" class="btn btn-accent" type="button" ${summary.presentCount < 4 ? "disabled" : ""}>🎲 إجراء قرعة مباشرة أمام الجمهور</button>
           <button id="btn-draw-fast" class="btn btn-light" type="button" ${summary.presentCount < 4 ? "disabled" : ""}>⚡ قرعة سريعة</button>
           ${rosterLocked ? `<button id="btn-clear-draw" class="btn btn-danger-outline" type="button">🔓 مسح القرعة وإعادة فتح القائمة</button>` : ""}
         </div>`
      : "";

    const rowsHtml = div.roster.length
      ? div.roster
          .map(
            (p, idx) => `
              <tr class="${p.present === false ? "absent-row" : ""}">
                <td><span class="rank-pill">${idx + 1}</span></td>
                <td class="name-col"><span class="player-name">${esc(p.name)}</span></td>
                <td>${esc(p.wilaya || "—")}</td>
                <td>
                  <button class="att-btn ${p.present !== false ? "present" : "absent"}" data-att-idx="${idx}" type="button" ${canEditRoster ? "" : "disabled"}>
                    ${p.present !== false ? "حاضر ✓" : "غائب ×"}
                  </button>
                </td>
                ${canEditRoster ? `<td class="no-print"><button class="roster-del" data-del-idx="${idx}" type="button" title="حذف قبل القرعة">×</button></td>` : ""}
              </tr>
            `
          )
          .join("")
      : `<tr><td colspan="${canEditRoster ? 5 : 4}" style="padding:20px;color:#4f6477">لا توجد أسماء مسجلة في فئة ${divTitle} بعد.</td></tr>`;

    const sideHtml = canEditRoster
      ? `
        <div class="card setup-card">
          <h2>إضافة أو حذف اللاعبين قبل القرعة (${divTitle})</h2>
          <p class="setup-hint">سجّل اللاعبين وأكّد حضورهم (حاضر/غائب). يدخل <strong>الحاضرون فقط</strong> في القرعة، وتُقفل القائمة تلقائيًا بعدها.</p>
          <div class="setup-form">
            <div class="roster-form-row">
              <input id="roster-add-name" class="roster-input" type="text" placeholder="الاسم الكامل" />
              <input id="roster-add-wilaya" class="roster-input" type="text" placeholder="الولاية (اختياري)" />
              <button id="btn-roster-add" class="btn btn-primary" type="button">+ إضافة</button>
            </div>
            <textarea id="roster-bulk-input" placeholder="لصق قائمة كاملة دفعة واحدة (اسم في كل سطر):
أحمد بن علي - بسكرة
محمد مرابط - الجزائر"></textarea>
            <div style="display:flex;flex-wrap:wrap;gap:8px">
              <button id="btn-roster-bulk" class="btn btn-outline" type="button">استبدال القائمة بالنص أعلاه</button>
              <button id="btn-roster-append" class="btn btn-outline" type="button">إضافة النص للقائمة الحالية</button>
            </div>
          </div>
        </div>
      `
      : isOwner && rosterLocked
      ? `
        <div class="card setup-card">
          <h2>🔒 القائمة مغلقة بعد القرعة</h2>
          <p class="setup-hint">تم توزيع اللاعبين الحاضرين على <strong>${div.groups.length} مجموعات</strong>. لإضافة أو حذف لاعبين، اضغط «🔓 مسح القرعة وإعادة فتح القائمة» أعلاه.</p>
          <div style="margin-top:12px"><button id="btn-goto-groups" class="btn btn-primary" type="button">عرض المجموعات والجولات ←</button></div>
        </div>
      `
      : `
        <div class="card setup-card">
          <h2>شفافية الحضور والقرعة</h2>
          <p class="setup-hint">تعرض هذه الصفحة القائمة الاسمية وحالة الحضور الرسمية لفئة <strong>${divTitle}</strong>. التعديل وإجراء القرعة محصوران بصاحب المشروع فقط قبل بدء الدورة.</p>
          ${rosterLocked ? `<div style="margin-top:12px"><button id="btn-goto-groups" class="btn btn-primary" type="button">عرض المجموعات والجولات ←</button></div>` : ""}
        </div>
      `;

    container.innerHTML = `
      <div class="draw-stage">
        <div class="draw-stage-head">
          <div>
            <h2>🎲 منصة القرعة الإلكترونية — تنس الطاولة (${divTitle})</h2>
            <p>الحاضرون: <strong>${summary.presentCount}</strong> من أصل <strong>${div.roster.length}</strong> • عشوائية تشفيرية عادلة</p>
          </div>
          ${drawControlsHtml}
        </div>
        <div id="draw-spotlight" class="draw-spotlight">
          <div id="spotlight-name" class="spotlight-name">${rosterLocked ? "✅ تم توزيع اللاعبين على المجموعات" : summary.presentCount >= 4 ? "جاهز لبدء القرعة الإلكترونية" : "أضف 4 لاعبين حاضرين على الأقل"}</div>
          <div id="spotlight-meta" class="spotlight-meta">${rosterLocked ? `${div.groups.length} مجموعات • اضغط «المجموعات والجولات» لمشاهدة الجدول` : `سيُوزّع ${summary.presentCount} لاعبًا حاضرًا عشوائيًا عند بدء القرعة`}</div>
        </div>
        <div class="draw-progress"><div id="draw-progress-bar" class="draw-progress-bar" style="width:${rosterLocked ? "100%" : "0%"}"></div></div>
        ${drawMetaHtml}
      </div>

      <div class="roster-grid">
        <div class="card">
          <div class="section-head">
            <h2>القائمة الاسمية الرسمية (${divTitle})</h2>
            <p>${summary.presentCount} حاضر • ${rosterLocked ? "🔒 مغلقة بعد القرعة" : "🟢 مفتوحة قبل القرعة"}</p>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>#</th><th class="name-col">الاسم واللقب</th><th>الولاية</th><th>الحضور</th>${canEditRoster ? `<th class="no-print">حذف</th>` : ""}</tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
        ${sideHtml}
      </div>
    `;

    const gotoBtn = document.getElementById("btn-goto-groups");
    if (gotoBtn) gotoBtn.addEventListener("click", () => switchToView("groups"));

    if (isOwner) {
      const liveBtn = document.getElementById("btn-draw-live");
      const fastBtn = document.getElementById("btn-draw-fast");
      const clearBtn = document.getElementById("btn-clear-draw");
      if (liveBtn) liveBtn.addEventListener("click", () => runElectronicDraw(true));
      if (fastBtn) fastBtn.addEventListener("click", () => runElectronicDraw(false));
      if (clearBtn) {
        clearBtn.addEventListener("click", () => {
          if (!confirm("هل تريد مسح القرعة وإعادة فتح القائمة لإضافة أو حذف اللاعبين؟")) return;
          div.groups = []; div.knockout = {}; div.drawMeta = null;
          saveDraftIfOwner(); render();
          showToast("تم مسح القرعة وإعادة فتح القائمة.");
        });
      }

      if (canEditRoster) {
        document.getElementById("btn-roster-add").addEventListener("click", () => {
          const name = document.getElementById("roster-add-name").value.trim();
          const wilaya = document.getElementById("roster-add-wilaya").value.trim();
          if (!name) return showToast("أدخل اسم اللاعب(ة) أولًا.");
          div.roster.push({ name, wilaya, present: true });
          saveDraftIfOwner(); render();
          showToast(`تمت إضافة "${name}".`);
        });

        const parseBulk = () =>
          (document.getElementById("roster-bulk-input").value || "")
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .map((line) => {
              const parts = line.split(/[-–—,]/).map((s) => s.trim());
              return { name: parts[0], wilaya: parts[1] || "", present: true };
            });

        document.getElementById("btn-roster-bulk").addEventListener("click", () => {
          const parsed = parseBulk();
          if (!parsed.length) return showToast("الصق قائمة الأسماء أولًا.");
          div.roster = parsed;
          saveDraftIfOwner(); render();
          showToast(`تم تحديث القائمة (${parsed.length}).`);
        });

        document.getElementById("btn-roster-append").addEventListener("click", () => {
          const parsed = parseBulk();
          if (!parsed.length) return showToast("الصق قائمة الأسماء أولًا.");
          div.roster.push(...parsed);
          saveDraftIfOwner(); render();
          showToast(`تمت إضافة ${parsed.length} مشارك(ة).`);
        });

        container.querySelectorAll("[data-att-idx]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const p = div.roster[Number(btn.dataset.attIdx)];
            if (!p) return;
            p.present = p.present === false;
            saveDraftIfOwner(); render();
          });
        });

        container.querySelectorAll("[data-del-idx]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const idx = Number(btn.dataset.delIdx);
            const removed = div.roster[idx];
            div.roster.splice(idx, 1);
            saveDraftIfOwner(); render();
            if (removed) showToast(`تم حذف "${removed.name}".`);
          });
        });
      }
    }
  }

  function renderWaitingForDraw() {
    const div = state[activeDivision];
    const divTitle = activeDivision === "men" ? "الذكور" : "الإناث";
    return `
      <div class="card waiting-draw-card">
        <div style="font-size:2.4rem">🏓</div>
        <h2>الدورة لم تبدأ بعد — بانتظار إجراء القرعة الإلكترونية</h2>
        <p>تأكد من حضور اللاعبين في فئة <strong>${divTitle}</strong> (${div.roster.filter((p) => p.present !== false).length} حاضر) ثم أجرِ القرعة من تبويب «اللاعبون والقرعة».</p>
        <button class="btn btn-primary" type="button" id="btn-go-roster-draw">الانتقال إلى اللاعبون والقرعة ←</button>
      </div>
    `;
  }

  function renderGroups(summary) {
    const container = document.getElementById("view-groups");
    if (state[activeDivision].groups.length === 0) {
      container.innerHTML = renderWaitingForDraw();
      container.querySelector("#btn-go-roster-draw").addEventListener("click", () => switchToView("roster"));
      return;
    }

    const cardsHtml = summary.groupStandings
      .map(({ group, rows }) => {
        const byId = Object.fromEntries(group.players.map((p) => [p.id, p]));
        const played = group.matches.filter((m) => Boolean(parseScore(m.result))).length;
        const allDone = played === group.matches.length && played > 0;

        const tableRows = rows
          .map((r, idx) => {
            const isLeader = idx === 0 && r.played > 0;
            const isWild = idx === 1 && summary.wildcardIds.has(r.id) && r.played > 0;
            const tag = isLeader ? `<span class="q-tag leader">متصدر</span>` : isWild ? `<span class="q-tag wildcard">أفضل 2</span>` : "";
            return `
              <tr class="${isLeader ? "rank-1" : isWild ? "rank-2-best" : ""}">
                <td><span class="rank-pill">${idx + 1}</span></td>
                <td class="name-col"><span class="player-name">${esc(r.name)}</span>${tag}${r.wilaya ? `<span class="player-wilaya">${esc(r.wilaya)}</span>` : ""}</td>
                <td>${r.played}</td>
                <td>${r.setsFor} - ${r.setsAgainst}</td>
                <td>${r.setDiff > 0 ? `+${r.setDiff}` : r.setDiff}</td>
                <td class="pts-cell">${r.points}</td>
              </tr>
            `;
          })
          .join("");

        const rounds = [...new Set(group.matches.map((m) => m.round))].sort((a, b) => a - b);
        const roundsHtml = rounds
          .map((rNum) => {
            const ms = group.matches.filter((m) => m.round === rNum);
            return `
              <div class="round-block">
                <div class="round-title">الجولة ${rNum}</div>
                ${ms
                  .map((m) => {
                    const p1 = byId[m.p1] || { name: "?", wilaya: "" };
                    const p2 = byId[m.p2] || { name: "?", wilaya: "" };
                    const sc = parseScore(m.result);
                    const center = isOwner
                      ? `<select class="score-select no-print" data-group="${group.id}" data-match="${m.id}">
                           <option value="">—</option>
                           ${SET_SCORES.map((opt) => `<option value="${opt}" ${m.result === opt ? "selected" : ""}>${opt}</option>`).join("")}
                         </select>`
                      : `<span class="result-pill ${sc ? "done" : ""}">${sc ? m.result : "—"}</span>`;
                    return `
                      <div class="match-row">
                        <div class="side p1 ${sc && sc.a > sc.b ? "winner" : ""}"><span class="p-n">${esc(p1.name)}</span>${p1.wilaya ? `<span class="p-w">(${esc(p1.wilaya)})</span>` : ""}</div>
                        ${center}
                        <div class="side p2 ${sc && sc.b > sc.a ? "winner" : ""}"><span class="p-n">${esc(p2.name)}</span>${p2.wilaya ? `<span class="p-w">(${esc(p2.wilaya)})</span>` : ""}</div>
                      </div>
                    `;
                  })
                  .join("")}
              </div>
            `;
          })
          .join("");

        return `
          <article class="card">
            <div class="group-header">
              <h2 class="group-title">${esc(group.name)}</h2>
              <span class="group-progress ${allDone ? "done" : ""}">${played} / ${group.matches.length} مباريات</span>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>#</th><th class="name-col">اللاعب</th><th>لعب</th><th>الأشواط</th><th>±</th><th>النقاط</th></tr></thead>
                <tbody>${tableRows}</tbody>
              </table>
            </div>
            <div class="rounds-box">${roundsHtml}</div>
          </article>
        `;
      })
      .join("");

    container.innerHTML = `<div class="groups-grid">${cardsHtml}</div>`;

    if (isOwner) {
      container.querySelectorAll(".score-select").forEach((sel) => {
        sel.addEventListener("change", () => {
          const g = state[activeDivision].groups.find((x) => x.id === sel.dataset.group);
          const m = g && g.matches.find((x) => x.id === sel.dataset.match);
          if (!m) return;
          m.result = sel.value || null;
          saveDraftIfOwner(); render();
        });
      });
    }
  }

  function renderQualifiers(summary) {
    const container = document.getElementById("view-qualifiers");
    if (!summary.groupStandings.length) {
      container.innerHTML = renderWaitingForDraw();
      container.querySelector("#btn-go-roster-draw").addEventListener("click", () => switchToView("roster"));
      return;
    }

    const qRows = summary.qualified
      .map(
        (p, idx) => `
          <tr class="${p.role === "أفضل ثاني" ? "rank-2-best" : "rank-1"}">
            <td><span class="rank-pill">${idx + 1}</span></td>
            <td class="name-col"><span class="player-name">${esc(p.name)}</span>${p.wilaya ? `<span class="player-wilaya">${esc(p.wilaya)}</span>` : ""}</td>
            <td>${esc(p.groupName)}</td>
            <td><span class="q-tag ${p.role === "أفضل ثاني" ? "wildcard" : "leader"}">${esc(p.role)}</span></td>
            <td>${p.played}</td>
            <td>${p.setsFor}-${p.setsAgainst}</td>
            <td>${p.setDiff > 0 ? `+${p.setDiff}` : p.setDiff}</td>
            <td class="pts-cell">${p.points}</td>
          </tr>
        `
      )
      .join("");

    const r2Rows = summary.runnersUp
      .map(
        (p, idx) => `
          <tr class="${summary.wildcardIds.has(p.id) ? "rank-2-best" : ""}">
            <td><span class="rank-pill">${idx + 1}</span></td>
            <td class="name-col"><span class="player-name">${esc(p.name)}</span>${summary.wildcardIds.has(p.id) ? `<span class="q-tag wildcard">متأهل</span>` : ""}${p.wilaya ? `<span class="player-wilaya">${esc(p.wilaya)}</span>` : ""}</td>
            <td>${esc(p.groupName)}</td>
            <td>${p.played}</td>
            <td>${p.setsFor}-${p.setsAgainst}</td>
            <td>${p.setDiff > 0 ? `+${p.setDiff}` : p.setDiff}</td>
            <td class="pts-cell">${p.points}</td>
          </tr>
        `
      )
      .join("");

    container.innerHTML = `
      <div class="qual-grid">
        <div class="card">
          <div class="section-head"><h2>المتأهلون إلى ربع النهائي (التصنيف #1 – #8)</h2><p>الترتيب حسب النقاط ← فارق الأشواط ← الأشواط المسجّلة</p></div>
          <div class="table-wrap"><table><thead><tr><th>التصنيف</th><th class="name-col">اللاعب</th><th>المجموعة</th><th>الصفة</th><th>لعب</th><th>الأشواط</th><th>±</th><th>النقاط</th></tr></thead><tbody>${qRows}</tbody></table></div>
        </div>
        <div class="card">
          <div class="section-head"><h2>ترتيب أصحاب المركز الثاني عبر المجموعات</h2><p>يتأهل ${summary.neededWildcards} لاعب(ين) لإكمال العدد إلى 8</p></div>
          <div class="table-wrap"><table><thead><tr><th>#</th><th class="name-col">اللاعب</th><th>المجموعة</th><th>لعب</th><th>الأشواط</th><th>±</th><th>النقاط</th></tr></thead><tbody>${r2Rows}</tbody></table></div>
        </div>
      </div>
    `;
  }

  function getKoOutcome(key, p1, p2) {
    const sc = parseScore(state[activeDivision].knockout[key]);
    if (!sc || !p1 || !p2) return { winner: null, loser: null, score: "" };
    if (sc.a > sc.b) return { winner: p1, loser: p2, score: state[activeDivision].knockout[key] };
    if (sc.b > sc.a) return { winner: p2, loser: p1, score: state[activeDivision].knockout[key] };
    return { winner: null, loser: null, score: "" };
  }

  function renderKoMatch(key, title, p1, p2, extraClass = "") {
    const out = getKoOutcome(key, p1, p2);
    const slot = (p, isWin, fallback) =>
      p
        ? `<div class="ko-slot ${isWin ? "winner" : ""}"><div class="ko-player">${p.seedLabel ? `<span class="seed-badge">${esc(p.seedLabel)}</span>` : ""}<div><div class="ko-name">${esc(p.name)}</div><span class="ko-origin">${esc(p.groupName || "")}${p.wilaya ? ` • ${esc(p.wilaya)}` : ""}</span></div></div><strong>${isWin ? "فائز ✓" : ""}</strong></div>`
        : `<div class="ko-slot"><div class="ko-player"><span class="ko-name" style="color:#8194a5">${esc(fallback)}</span></div></div>`;

    const actions =
      isOwner && p1 && p2
        ? `<div class="ko-actions no-print">
             <select class="score-select" data-ko="${key}">
               <option value="">نتيجة الأشواط...</option>
               ${SET_SCORES.map((opt) => `<option value="${opt}" ${out.score === opt ? "selected" : ""}>${opt}</option>`).join("")}
             </select>
           </div>`
        : "";

    return `
      <div class="ko-card ${extraClass}">
        <div class="ko-meta"><span>${esc(title)}</span><span>${out.score || "بانتظار النتيجة"}</span></div>
        ${slot(p1, out.winner === p1, "يُحدد لاحقًا")}
        ${slot(p2, out.winner === p2, "يُحدد لاحقًا")}
        ${actions}
      </div>
    `;
  }

  function renderKnockout(summary) {
    const container = document.getElementById("view-knockout");
    if (!summary.groupStandings.length) {
      container.innerHTML = renderWaitingForDraw();
      container.querySelector("#btn-go-roster-draw").addEventListener("click", () => switchToView("roster"));
      return;
    }
    const q = summary.qualified.map((p, i) => ({ ...p, seedLabel: `#${i + 1}` }));
    const s = (i) => q[i] || null;
    const qf1 = getKoOutcome("QF1", s(0), s(7));
    const qf2 = getKoOutcome("QF2", s(3), s(4));
    const qf3 = getKoOutcome("QF3", s(1), s(6));
    const qf4 = getKoOutcome("QF4", s(2), s(5));
    const sf1 = getKoOutcome("SF1", qf1.winner, qf2.winner);
    const sf2 = getKoOutcome("SF2", qf3.winner, qf4.winner);
    const fin = getKoOutcome("FINAL", sf1.winner, sf2.winner);
    const thr = getKoOutcome("THIRD", sf1.loser, sf2.loser);

    const champHtml = fin.winner
      ? `<div class="champion-banner"><div class="trophy">🏆</div><div><h2>بطل الدورة: ${esc(fin.winner.name)}</h2><p>${esc(fin.winner.wilaya || "")}${thr.winner ? ` • المركز الثالث: ${esc(thr.winner.name)}` : ""}</p></div></div>`
      : "";

    container.innerHTML = `
      ${champHtml}
      <div class="bracket-wrap">
        <div class="bracket-col">
          <div class="bracket-col-title">ربع النهائي (4 مباريات)</div>
          ${renderKoMatch("QF1", "ربع النهائي 1 (#1 × #8)", s(0), s(7))}
          ${renderKoMatch("QF2", "ربع النهائي 2 (#4 × #5)", s(3), s(4))}
          ${renderKoMatch("QF3", "ربع النهائي 3 (#2 × #7)", s(1), s(6))}
          ${renderKoMatch("QF4", "ربع النهائي 4 (#3 × #6)", s(2), s(5))}
        </div>
        <div class="bracket-col" style="justify-content:center;">
          <div class="bracket-col-title">نصف النهائي (مباراتان)</div>
          ${renderKoMatch("SF1", "نصف النهائي 1", qf1.winner, qf2.winner)}
          ${renderKoMatch("SF2", "نصف النهائي 2", qf3.winner, qf4.winner)}
        </div>
        <div class="bracket-col" style="justify-content:center;">
          <div class="bracket-col-title">النهائي والمركز الثالث</div>
          ${renderKoMatch("FINAL", "🏆 المباراة النهائية", sf1.winner, sf2.winner, "final-card")}
          ${renderKoMatch("THIRD", "🥉 تحديد المركز الثالث", sf1.loser, sf2.loser)}
        </div>
      </div>
    `;

    if (isOwner) {
      container.querySelectorAll("[data-ko]").forEach((sel) => {
        sel.addEventListener("change", () => {
          if (!sel.value) delete state[activeDivision].knockout[sel.dataset.ko];
          else state[activeDivision].knockout[sel.dataset.ko] = sel.value;
          saveDraftIfOwner(); render();
        });
      });
    }
  }

  function render() {
    const summary = computeDivisionSummary(state[activeDivision]);
    renderStats(summary);
    renderRoster(summary);
    renderGroups(summary);
    renderQualifiers(summary);
    renderKnockout(summary);
  }

  // Owner Auth Modal
  const modal = document.getElementById("owner-modal");
  const tokenInput = document.getElementById("owner-token-input");
  const modalErr = document.getElementById("owner-error");

  document.getElementById("btn-owner-auth").addEventListener("click", () => {
    if (isOwner) {
      if (dirty && !confirm("لديك تعديلات غير منشورة. هل تريد الخروج؟")) return;
      isOwner = false; ownerToken = ""; dirty = false;
      localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(DRAFT_KEY);
      setOwnerUI(); fetchOfficialState(false);
      showToast("تم العودة إلى وضع المشاهدة فقط.");
      return;
    }
    modalErr.textContent = ""; tokenInput.value = "";
    modal.classList.remove("hidden"); tokenInput.focus();
  });
  document.getElementById("btn-owner-cancel").addEventListener("click", () => modal.classList.add("hidden"));
  document.getElementById("btn-owner-confirm").addEventListener("click", async () => {
    const candidate = tokenInput.value.trim();
    if (!candidate) return (modalErr.textContent = "أدخل رمز GitHub أولًا.");
    modalErr.textContent = "جارٍ التحقق من الصلاحية...";
    if (!(await verifyOwnerToken(candidate))) {
      return (modalErr.textContent = "الرمز غير صالح أو لا يملك صلاحية التعديل على هذا المستودع.");
    }
    ownerToken = candidate; isOwner = true;
    localStorage.setItem(TOKEN_KEY, ownerToken);
    modal.classList.add("hidden");
    setOwnerUI(); render();
    showToast("✅ تم تفعيل وضع المالك بنجاح!");
  });

  document.getElementById("btn-publish").addEventListener("click", publishStateToGitHub);
  document.getElementById("btn-refresh").addEventListener("click", () => fetchOfficialState(true));

  // QR Share Modal & Copy Link
  const SITE_URL = `https://${REPO_OWNER}.github.io/${REPO_NAME}/`;
  const qrModal = document.getElementById("qr-modal");
  async function copySiteLink() {
    try {
      await navigator.clipboard.writeText(SITE_URL);
      showToast("✅ تم نسخ رابط الموقع!");
    } catch {
      const tmp = document.createElement("input");
      tmp.value = SITE_URL; document.body.appendChild(tmp); tmp.select();
      document.execCommand("copy"); document.body.removeChild(tmp);
      showToast("✅ تم نسخ رابط الموقع!");
    }
  }
  document.getElementById("btn-share-qr").addEventListener("click", () => qrModal.classList.remove("hidden"));
  document.getElementById("btn-qr-close").addEventListener("click", () => qrModal.classList.add("hidden"));
  qrModal.addEventListener("click", (e) => { if (e.target === qrModal) qrModal.classList.add("hidden"); });
  document.getElementById("btn-copy-link").addEventListener("click", copySiteLink);
  document.getElementById("btn-modal-copy-link").addEventListener("click", copySiteLink);

  // Switchers
  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".seg-btn").forEach((b) => { b.classList.remove("active"); b.setAttribute("aria-selected", "false"); });
      btn.classList.add("active"); btn.setAttribute("aria-selected", "true");
      activeDivision = btn.dataset.division; render();
    });
  });
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchToView(btn.dataset.view));
  });

  document.getElementById("btn-export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ updatedAt: lastUpdated, ...state }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "biskra-table-tennis-2026-backup.json"; a.click();
    URL.revokeObjectURL(a.href); showToast("تم تصدير النسخة الاحتياطية.");
  });

  document.getElementById("input-import").addEventListener("change", (ev) => {
    if (!isOwner) return;
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed.men || !parsed.women) throw new Error("invalid");
        state = { men: normalizeDivision(parsed.men), women: normalizeDivision(parsed.women) };
        saveDraftIfOwner(); render();
        showToast("تم الاستيراد. اضغط «حفظ ونشر للجميع».");
      } catch {
        showToast("ملف JSON غير صالح.");
      }
      ev.target.value = "";
    };
    reader.readAsText(file);
  });

  document.getElementById("btn-print").addEventListener("click", () => window.print());
  document.getElementById("btn-reset").addEventListener("click", () => {
    if (!isOwner) return;
    if (!confirm("هل تريد إعادة ضبط جميع البيانات إلى البداية؟")) return;
    state = createEmptyState();
    saveDraftIfOwner(); render();
    showToast("تمت إعادة الضبط محليًا.");
  });

  (async () => {
    await fetchOfficialState(false);
    if (ownerToken) {
      if (await verifyOwnerToken(ownerToken)) {
        isOwner = true;
        try {
          const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
          if (draft?.state?.men && draft?.state?.women && (!lastUpdated || draft.savedAt > lastUpdated)) {
            state = { men: normalizeDivision(draft.state.men), women: normalizeDivision(draft.state.women) };
            dirty = true;
          }
        } catch {
          // ignore corrupted draft
        }
      } else {
        ownerToken = ""; localStorage.removeItem(TOKEN_KEY);
      }
      setOwnerUI(); render();
    }
  })();
})();
