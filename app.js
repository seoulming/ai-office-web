/* AI 비서실 대시보드 — 프레임워크 없이 동작하는 단일 스크립트.
 *
 * · 세션 토큰은 sessionStorage 에만 저장한다(새로고침 유지, 탭 닫으면 삭제).
 * · 401 응답을 받으면 즉시 로그아웃 화면으로 돌아간다.
 * · 비밀값은 이 파일에도, config.js 에도 넣지 않는다.
 */
(function () {
  "use strict";

  var CFG = window.AI_OFFICE_CONFIG || {};
  var RELAY = String(CFG.RELAY_URL || "").replace(/\/+$/, "");
  var CLIENT_ID = String(CFG.GOOGLE_CLIENT_ID || "");

  var KEY = {
    session: "aio.session",
    email: "aio.email",
    turns: "aio.turns",
    mode: "aio.mode",
    tidy: "aio.tidy",
  };

  var ROLE = {
    me: { label: "나", avatar: "🙋", cls: "me" },
    pickle: { label: "피클AI", avatar: "🥒", cls: "pickle" },
    muse: { label: "메타 뮤즈", avatar: "🎧", cls: "muse" },
  };

  var state = {
    items: [],
    tab: "desk",
    mode: "single",
    turns: 4,
    tidy: false,
    acked: Object.create(null),
    timer: null,
    busy: false,
    posting: false,
    lastSync: null,
    email: "",
    googleReady: false,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function byCreated(a, b) {
    var left = String(a.created_at || "");
    var right = String(b.created_at || "");
    if (left === right) return String(a.id || "").localeCompare(String(b.id || ""));
    return left < right ? -1 : 1;
  }

  /* ── 설정 확인 ───────────────────────────────────────── */
  function looksLikePlaceholder(value) {
    return !value || /YOUR[-_]|EXAMPLE|CHANGE[-_]?ME|onrender\.com\/?$/i.test(value.trim());
  }

  function missingConfig() {
    var missing = [];
    if (looksLikePlaceholder(CLIENT_ID)) missing.push("GOOGLE_CLIENT_ID");
    if (looksLikePlaceholder(RELAY) || !/^https?:\/\//.test(RELAY)) missing.push("RELAY_URL");
    return missing;
  }

  /* ── 통신 ────────────────────────────────────────────── */
  function sessionToken() {
    return sessionStorage.getItem(KEY.session) || "";
  }

  function ApiError(status, detail) {
    this.status = status;
    this.detail = detail;
  }

  function messageOf(error) {
    if (error && error.detail) {
      if (typeof error.detail === "string") return error.detail;
      if (Array.isArray(error.detail) && error.detail.length) {
        var first = error.detail[0];
        return (first && (first.msg || first.type)) || "요청 형식이 올바르지 않습니다.";
      }
    }
    if (error && error.status === 429) return "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";
    if (error && error.status === 503) return "서버 설정이 아직 끝나지 않았어요(Render 환경변수).";
    if (error && error.status === 404) return "항목을 찾지 못했어요.";
    return "연결에 문제가 있어요. 잠시 후 다시 시도해 주세요.";
  }

  async function request(path, options) {
    options = options || {};
    var headers = Object.assign({}, options.headers || {});
    var token = sessionToken();
    if (token && options.auth !== false) headers.Authorization = "Bearer " + token;
    if (options.body) headers["Content-Type"] = "application/json";

    var response;
    try {
      response = await fetch(RELAY + path, {
        method: options.method || "GET",
        headers: headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        cache: "no-store",
      });
    } catch (networkError) {
      throw new ApiError(0, "릴레이에 연결하지 못했어요. 주소와 네트워크를 확인해 주세요.");
    }

    var data = null;
    try {
      data = await response.json();
    } catch (parseError) {
      data = null;
    }

    if (response.status === 401 && options.auth !== false) {
      handleSessionExpired();
      throw new ApiError(401, "세션이 만료되었습니다.");
    }
    if (!response.ok) {
      throw new ApiError(response.status, data && data.detail);
    }
    return data;
  }

  /* ── 화면 전환 ───────────────────────────────────────── */
  function showLogin(note, isError) {
    $("app-view").hidden = true;
    $("login-view").hidden = false;
    var noteEl = $("login-note");
    if (note) {
      noteEl.textContent = note;
      noteEl.classList.toggle("is-error", !!isError);
      noteEl.hidden = false;
    } else {
      noteEl.hidden = true;
      noteEl.textContent = "";
    }
  }

  function showSetup(missing) {
    var box = $("setup-notice");
    box.hidden = false;
    var title = box.querySelector(".setup-title");
    if (title) title.textContent = "⚙️ 설정이 " + missing.length + "개 남았어요: " + missing.join(", ");
    $("gsi-button").hidden = true;
  }

  function showApp() {
    $("login-view").hidden = true;
    $("app-view").hidden = false;
    $("who").textContent = state.email || "";
    setMode(state.mode);
    setTurns(state.turns);
    setTidy(state.tidy, true);
    selectTab(state.tab, true);
    refresh();
    startPolling();
  }

  function handleSessionExpired() {
    stopPolling();
    sessionStorage.removeItem(KEY.session);
    sessionStorage.removeItem(KEY.email);
    state.items = [];
    state.acked = Object.create(null);
    showLogin("세션이 만료됐어요. 다시 로그인해 주세요.", true);
    state.googleReady = false;
    initGoogle();
  }

  function logout() {
    stopPolling();
    sessionStorage.removeItem(KEY.session);
    sessionStorage.removeItem(KEY.email);
    state.items = [];
    state.acked = Object.create(null);
    try {
      if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    } catch (ignored) {}
    showLogin("로그아웃했어요.");
    state.googleReady = false;
    initGoogle();
  }

  /* ── 구글 로그인 ─────────────────────────────────────── */
  function initGoogle() {
    if (state.googleReady || missingConfig().length) return;
    state.googleReady = true;
    var existing = document.getElementById("gsi-client");
    if (existing) {
      renderGoogleButton();
      return;
    }
    var script = document.createElement("script");
    script.id = "gsi-client";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleButton;
    script.onerror = function () {
      state.googleReady = false;
      showLogin("구글 로그인 스크립트를 불러오지 못했어요. 네트워크를 확인해 주세요.", true);
    };
    document.head.appendChild(script);
  }

  function renderGoogleButton() {
    if (!window.google || !google.accounts || !google.accounts.id) return;
    try {
      google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: onGoogleCredential,
        auto_select: false,
        cancel_on_tap_outside: true,
        ux_mode: "popup",
      });
      var target = $("gsi-button");
      target.hidden = false;
      target.textContent = "";
      google.accounts.id.renderButton(target, {
        type: "standard",
        theme: "outline",
        size: "large",
        shape: "pill",
        text: "signin_with",
        logo_alignment: "left",
        locale: "ko",
        width: 280,
      });
    } catch (error) {
      showLogin("구글 로그인을 준비하지 못했어요: " + (error && error.message ? error.message : ""), true);
    }
  }

  async function onGoogleCredential(response) {
    if (!response || !response.credential) return;
    var spinner = $("login-spinner");
    spinner.hidden = false;
    try {
      var data = await request("/api/auth/google", {
        method: "POST",
        body: { credential: response.credential },
        auth: false,
      });
      sessionStorage.setItem(KEY.session, data.token);
      sessionStorage.setItem(KEY.email, data.email || "");
      state.email = data.email || "";
      spinner.hidden = true;
      showApp();
    } catch (error) {
      showLogin(messageOf(error), true);
    } finally {
      spinner.hidden = true;
    }
  }

  async function verifySession() {
    var spinner = $("login-spinner");
    if (spinner) spinner.hidden = false;
    try {
      var data = await request("/api/auth/me");
      state.email = (data && data.email) || sessionStorage.getItem(KEY.email) || "";
      if (spinner) spinner.hidden = true;
      showApp();
    } catch (error) {
      if (error && error.status === 401) return; // handleSessionExpired 가 화면을 바꾼다
      if (spinner) spinner.hidden = true;
      showLogin(messageOf(error), true);
      initGoogle();
    }
  }

  /* ── 탭 ─────────────────────────────────────────────── */
  function selectTab(tab, silent) {
    state.tab = tab === "room" ? "room" : "desk";
    var tabs = document.querySelectorAll(".tab");
    for (var i = 0; i < tabs.length; i += 1) {
      var on = tabs[i].getAttribute("data-tab") === state.tab;
      tabs[i].classList.toggle("is-active", on);
      tabs[i].setAttribute("aria-selected", on ? "true" : "false");
    }
    $("desk-panel").hidden = state.tab !== "desk";
    $("room-panel").hidden = state.tab !== "room";
    render();
    startPolling();
    if (!silent) refresh();
  }

  function setMode(mode) {
    state.mode = mode === "meeting" ? "meeting" : "single";
    sessionStorage.setItem(KEY.mode, state.mode);
    var buttons = document.querySelectorAll(".seg-btn");
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].classList.toggle("is-active", buttons[i].getAttribute("data-mode") === state.mode);
    }
    $("turn-pills").hidden = state.mode !== "meeting";
    updateRoomHint();
  }

  function setTurns(turns) {
    var allowed = [4, 6, 8];
    state.turns = allowed.indexOf(Number(turns)) >= 0 ? Number(turns) : 4;
    sessionStorage.setItem(KEY.turns, String(state.turns));
    var pills = document.querySelectorAll(".pill");
    for (var i = 0; i < pills.length; i += 1) {
      pills[i].classList.toggle("is-active", Number(pills[i].getAttribute("data-turns")) === state.turns);
    }
    updateRoomHint();
  }

  function setTidy(tidy, silent) {
    state.tidy = !!tidy;
    sessionStorage.setItem(KEY.tidy, state.tidy ? "1" : "0");
    $("tidy").hidden = state.tidy;
    $("untidy").hidden = !state.tidy;
    if (!silent) render();
  }

  function updateRoomHint() {
    var hint = $("room-hint");
    if (!hint) return;
    hint.textContent =
      state.mode === "meeting"
        ? state.turns + "턴 회의 · 메타 뮤즈 → 피클AI 교대"
        : "메타 뮤즈가 한 번만 답해요";
  }

  /* ── 동기화 ─────────────────────────────────────────── */
  function startPolling() {
    stopPolling();
    var every = state.tab === "room" ? 28000 : 25000;
    state.timer = setInterval(function () {
      refresh();
    }, every);
  }

  function stopPolling() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
  }

  async function refresh() {
    if (state.busy || $("app-view").hidden) return;
    state.busy = true;
    try {
      var data = await request("/api/agent-chat/feed?limit=100");
      state.items = Array.isArray(data && data.items) ? data.items : [];
      state.lastSync = new Date();
      var shown = render();
      ackShown(shown);
      var sync = $("sync-state");
      if (sync) sync.textContent = "마지막 확인 " + fmtTime(state.lastSync.toISOString());
    } catch (error) {
      if (error && error.status !== 401) {
        var sync = $("sync-state");
        if (sync) sync.textContent = "동기화 실패 · " + messageOf(error);
      }
    } finally {
      state.busy = false;
    }
  }

  function ackShown(ids) {
    var fresh = [];
    for (var i = 0; i < ids.length; i += 1) {
      var id = ids[i];
      if (!state.acked[id]) fresh.push(id);
    }
    if (!fresh.length) return;
    fresh.slice(0, 30).forEach(function (id) {
      state.acked[id] = true;
    });
    request("/api/muse-chat/ack", { method: "POST", body: { ids: fresh.slice(0, 30) } }).catch(
      function () {
        fresh.forEach(function (id) {
          delete state.acked[id];
        });
      }
    );
  }

  /* ── 렌더 ───────────────────────────────────────────── */
  function render() {
    var deskShown = renderDesk();
    var roomShown = renderRoom();
    return state.tab === "room" ? roomShown : deskShown;
  }

  function emptyBox(text) {
    return el("p", "empty", text);
  }

  function renderDesk() {
    var list = $("desk-list");
    if (!list) return [];
    list.textContent = "";
    var singles = state.items.filter(function (item) {
      return !item.meeting_id;
    });
    singles.sort(function (a, b) {
      return byCreated(b, a);
    });
    if (!singles.length) {
      list.appendChild(emptyBox("아직 지시가 없어요. 대상(피클AI·메타 뮤즈)을 고르고 한 번만 물어보세요."));
      return [];
    }
    var shown = [];
    singles.forEach(function (item) {
      var role = ROLE[item.role === "pickle" ? "pickle" : "muse"];
      var card = el("article", "desk-card");
      var head = el("div", "desk-head");
      var target = el("span", "desk-target", role.avatar + " " + role.label);
      var time = el("span", "desk-time", fmtDateTime(item.created_at));
      head.appendChild(target);
      head.appendChild(time);
      card.appendChild(head);
      card.appendChild(el("p", "desk-message", item.message));
      if (item.status === "done" && item.reply) {
        card.appendChild(el("p", "desk-reply", item.reply));
        shown.push(item.id);
      } else {
        var status = el("span", "desk-status");
        status.appendChild(el("span", "dot"));
        status.appendChild(document.createTextNode("답변 대기 중"));
        card.appendChild(status);
      }
      list.appendChild(card);
    });
    return shown;
  }

  function parseMeeting(message) {
    if (!message) return null;
    var match = /^\[자동 회의 (\d+)\/(\d+)\]\s*주제:\s*([\s\S]*)$/.exec(String(message));
    if (!match) return null;
    var rest = match[3];
    var cut = rest.indexOf("\n\n직전 답변");
    var topic = (cut >= 0 ? rest.slice(0, cut) : rest).trim();
    return { index: Number(match[1]), max: Number(match[2]), topic: topic };
  }

  function bubbleRow(kind, text, iso) {
    var role = ROLE[kind] || ROLE.pickle;
    var row = el("div", "row " + role.cls);
    if (kind !== "me") {
      row.appendChild(el("div", "avatar " + role.cls, role.avatar));
    }
    var wrap = el("div", "bubble-wrap");
    if (kind !== "me") wrap.appendChild(el("span", "name", role.label));
    wrap.appendChild(el("div", "bubble", text));
    if (iso) wrap.appendChild(el("span", "bubble-time", fmtTime(iso)));
    row.appendChild(wrap);
    return row;
  }

  function pendingRow(kind) {
    var role = ROLE[kind] || ROLE.muse;
    var row = el("div", "row " + role.cls);
    row.appendChild(el("div", "avatar " + role.cls, role.avatar));
    var wrap = el("div", "bubble-wrap");
    wrap.appendChild(el("span", "name", role.label));
    wrap.appendChild(el("div", "bubble", "답변 준비 중…"));
    row.appendChild(wrap);
    return row;
  }

  function badgeRow(item, parsed) {
    var role = ROLE[item.role === "pickle" ? "pickle" : "muse"];
    var done = item.status === "done";
    var row = el("div", "badge-row");
    var text = done
      ? "🤝 회의 " + parsed.index + "/" + parsed.max + " · " + role.label + " 답변 완료"
      : "🤝 회의 " + parsed.index + "/" + parsed.max + " · " + role.label + "에게 전달 중";
    var badge = el("span", "badge" + (done ? " is-done" : ""), text);
    row.appendChild(badge);
    return row;
  }

  function renderRoom() {
    var list = $("room-list");
    if (!list) return [];
    list.textContent = "";
    var items = state.items.slice().sort(byCreated);
    if (!items.length) {
      list.appendChild(emptyBox("아직 대화가 없어요. 아래에 주제를 적고 [자동 회의]를 켜 보세요."));
      return [];
    }

    var collapsed = 0;
    if (state.tidy) {
      var meetingIds = [];
      items.forEach(function (item) {
        if (item.meeting_id && meetingIds.indexOf(item.meeting_id) < 0) meetingIds.push(item.meeting_id);
      });
      var last = meetingIds[meetingIds.length - 1];
      var keep = items.filter(function (item) {
        return item.meeting_id && item.meeting_id === last;
      });
      collapsed = items.length - keep.length;
      items = keep;
    }
    if (collapsed > 0) {
      list.appendChild(el("div", "collapsed-row", "이전 대화 " + collapsed + "개 접힘"));
    }

    var shown = [];
    var seenMeetings = Object.create(null);

    items.forEach(function (item) {
      var parsed = parseMeeting(item.message);
      var roleKey = item.role === "pickle" ? "pickle" : "muse";

      if (item.meeting_id && parsed) {
        if (!seenMeetings[item.meeting_id]) {
          seenMeetings[item.meeting_id] = true;
          list.appendChild(bubbleRow("me", parsed.topic || "(주제)", item.created_at));
        }
        if (parsed.index > 1) {
          list.appendChild(badgeRow(item, parsed));
        }
        if (item.status === "done" && item.reply) {
          list.appendChild(bubbleRow(roleKey, item.reply, item.replied_at));
          shown.push(item.id);
        } else if (parsed.index === 1) {
          list.appendChild(pendingRow(roleKey));
        }
      } else {
        list.appendChild(bubbleRow("me", item.message, item.created_at));
        if (item.status === "done" && item.reply) {
          list.appendChild(bubbleRow(roleKey, item.reply, item.replied_at));
          shown.push(item.id);
        } else {
          list.appendChild(pendingRow(roleKey));
        }
      }
    });
    return shown;
  }

  /* ── 보내기 ─────────────────────────────────────────── */
  async function sendDesk(event) {
    event.preventDefault();
    var input = $("desk-input");
    var message = input.value.trim();
    if (!message || state.posting) return;
    var targetInput = document.querySelector('input[name="target"]:checked');
    var target = targetInput ? targetInput.value : "pickle";
    state.posting = true;
    try {
      await request("/api/muse-chat/send", {
        method: "POST",
        body: { message: message, target: target, meeting_turns: 1 },
      });
      input.value = "";
      toast(target === "pickle" ? "피클AI에게 전달했어요" : "메타 뮤즈에게 전달했어요");
      await refresh();
    } catch (error) {
      toast(messageOf(error));
    } finally {
      state.posting = false;
    }
  }

  async function sendRoom(event) {
    event.preventDefault();
    var input = $("room-input");
    var message = input.value.trim();
    if (!message || state.posting) return;
    var meeting = state.mode === "meeting";
    state.posting = true;
    try {
      await request("/api/muse-chat/send", {
        method: "POST",
        body: {
          message: message,
          target: "muse",
          meeting_turns: meeting ? state.turns : 1,
        },
      });
      input.value = "";
      toast(meeting ? state.turns + "턴 회의를 시작했어요" : "메타 뮤즈에게 물었어요");
      await refresh();
    } catch (error) {
      toast(messageOf(error));
    } finally {
      state.posting = false;
    }
  }

  /* ── 유틸 ───────────────────────────────────────────── */
  var toastTimer = null;
  function toast(text) {
    var box = $("toast");
    if (!box) return;
    box.textContent = text;
    box.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      box.hidden = true;
    }, 3000);
  }

  function fmtTime(iso) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  }

  function fmtDateTime(iso) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    var month = date.getMonth() + 1;
    var day = date.getDate();
    return month + "/" + day + " " + fmtTime(iso);
  }

  /* ── 이벤트 ─────────────────────────────────────────── */
  function bindEvents() {
    $("tab-desk").addEventListener("click", function () {
      selectTab("desk");
    });
    $("tab-room").addEventListener("click", function () {
      selectTab("room");
    });
    document.querySelectorAll(".seg-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        setMode(button.getAttribute("data-mode"));
      });
    });
    document.querySelectorAll(".pill").forEach(function (button) {
      button.addEventListener("click", function () {
        setTurns(button.getAttribute("data-turns"));
      });
    });
    $("tidy").addEventListener("click", function () {
      setTidy(true);
    });
    $("untidy").addEventListener("click", function () {
      setTidy(false);
    });
    $("logout").addEventListener("click", logout);
    $("desk-form").addEventListener("submit", sendDesk);
    $("room-form").addEventListener("submit", sendRoom);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        if (document.activeElement === $("desk-input")) sendDesk(event);
        if (document.activeElement === $("room-input")) sendRoom(event);
      }
    });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && !$("app-view").hidden) refresh();
    });
  }

  /* ── 시작 ───────────────────────────────────────────── */
  function boot() {
    state.turns = Number(sessionStorage.getItem(KEY.turns) || 4);
    state.mode = sessionStorage.getItem(KEY.mode) === "meeting" ? "meeting" : "single";
    state.tidy = sessionStorage.getItem(KEY.tidy) === "1";
    state.email = sessionStorage.getItem(KEY.email) || "";

    bindEvents();
    setMode(state.mode);
    setTurns(state.turns);

    var missing = missingConfig();
    if (missing.length) {
      showLogin("");
      showSetup(missing);
      return;
    }
    if (sessionToken()) {
      verifySession();
    } else {
      showLogin("");
      initGoogle();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
