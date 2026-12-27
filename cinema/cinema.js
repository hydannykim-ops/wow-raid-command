(() => {
  "use strict";

  const SEATS = 20;
  const POLL_MS = 2000;
  const EMOTES = { clap: ["👏", "박수"], cheer: ["🎉", "환호"], laugh: ["😂", "웃음"], cry: ["😭", "눈물"], heart: ["❤️", "하트"] };
  const RACES = {
    human: "인간", orc: "오크", troll: "트롤", tauren: "타우렌", undead: "언데드", belf: "블러드 엘프", goblin: "고블린",
    dwarf: "드워프", gnome: "노움", nelf: "나이트 엘프", draenei: "드레나이", worgen: "늑대인간", drakthyr: "드랙티르",
  };
  const SKINS = {
    human: ["#e0ac85", "#a8714c"], orc: ["#5c8a38", "#7a9a4a"], troll: ["#4f8f9c", "#5a7fae"], tauren: ["#7a5236", "#4a3529"],
    undead: ["#9aa695", "#b3b09a"], belf: ["#eec3a0", "#d9a57e"], goblin: ["#6fa83c", "#86b84a"], dwarf: ["#dba27c", "#5b5560"],
    gnome: ["#ecb894", "#a9b4c0"], nelf: ["#8b78b8", "#a68fc4"], draenei: ["#7f93cf", "#9aa3dc"], worgen: ["#55505a", "#7b6a58"],
    drakthyr: ["#a63d2c", "#3f6f9c"],
  };
  const HAIRS = ["#2b211c", "#7a3a1c", "#d9b45a", "#e8e2d4", "#9c3b2f", "#4f6fae", "#7d4f9a"];
  const CLOTHS = ["#8d3030", "#2f5f8d", "#3c7a4c", "#6d4a94", "#a8762c", "#3d4450", "#a34a72"];

  const $ = (id) => document.getElementById(id);
  const hall = $("hall");
  const video = $("video");
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const clockText = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  // 열쇠는 # 뒤에 두어 서버 기록이나 다른 사이트로 새지 않게 한다.
  const [roomKey, hostKey] = location.hash.slice(1).split(".");
  const store = `cinema-${(roomKey || "").slice(0, 8)}`;
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(store)) || {};
    } catch {
      return {};
    }
  })();
  const save = () => {
    try {
      localStorage.setItem(store, JSON.stringify(saved));
    } catch {}
  };

  let snap = null;
  let roster = [];
  let videos = [];
  let isHost = false;
  let quality = null;

  /* ---------- 서버와 시계 ---------- */

  let clockOffset = 0;
  let bestRtt = Infinity;
  const serverNow = () => performance.timeOrigin + performance.now() + clockOffset;

  async function api(action, extra = {}) {
    const sent = performance.now();
    const res = await fetch(`/api/cinema/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ k: roomKey, t: saved.t, ...extra }),
    });
    const data = await res.json().catch(() => ({}));
    const got = performance.now();
    if (!res.ok) throw Object.assign(new Error(data.error || "server"), { code: data.error || "server", status: res.status });
    // 왕복이 가장 빨랐던 응답으로만 시계를 맞춘다. 기준은 서서히 풀어 시계 틀어짐을 따라간다.
    bestRtt *= 1.02;
    if (data.now && got - sent <= bestRtt) {
      bestRtt = got - sent;
      clockOffset = data.now - (performance.timeOrigin + (sent + got) / 2);
    }
    return data;
  }

  const target = () => {
    const r = snap.room;
    const p = r.playing ? r.pos + Math.max(0, serverNow() - r.started) / 1000 : r.pos;
    return Math.min(p, r.duration);
  };
  const seated = () => snap && snap.me !== null;

  /* ---------- 캐릭터 그림 ---------- */

  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  }

  /** front=false 는 스크린을 보고 앉은 뒷모습. */
  function figure(look, front) {
    const race = RACES[look.race] ? look.race : "human";
    const color = (v, d) => (/^#[0-9a-f]{6}$/i.test(v || "") ? v : d);
    const skin = color(look.skin, "#d9a57e");
    const hair = color(look.hair, "#3a2a20");
    const cloth = color(look.cloth, "#8d3030");
    const both = (d, fill) => `<path d="${d}" fill="${fill}"/><path d="${d}" fill="${fill}" transform="matrix(-1 0 0 1 100 0)"/>`;
    const small = race === "gnome" || race === "goblin" || race === "dwarf";
    let back = "";
    let over = "";
    if (race === "belf" || race === "nelf") back += both(race === "nelf" ? "M30 44 2 24 28 56Z" : "M30 42 8 26 28 55Z", skin);
    if (race === "troll" || race === "goblin") back += both("M30 42 0 36 28 58Z", skin);
    if (race === "orc") back += both("M30 44 14 38 28 56Z", skin);
    if (race === "worgen") back += both("M30 34 24 4 46 24Z", skin);
    if (race === "tauren") back += both("M34 32C16 32 8 22 12 6c6 12 16 14 28 14Z", "#e3d6ba") + both("M30 42 10 44 28 54Z", skin);
    if (race === "drakthyr") back += both("M36 30C28 18 18 14 14 2c14 4 26 12 32 24Z", shade(skin, -0.4));
    if (race === "draenei") back += both("M40 28C32 20 26 10 34 0c2 10 8 16 14 22Z", shade(skin, -0.35));

    const head = `<ellipse cx="50" cy="46" rx="${race === "tauren" || race === "drakthyr" ? 25 : 23}" ry="24" fill="${skin}"/>`;
    const furry = race === "worgen" || race === "drakthyr";
    if (front) {
      over += furry ? "" : `<path d="M26 46C22 18 40 16 50 18s30-2 24 28c-4-10-10-15-24-15s-20 5-24 15Z" fill="${hair}"/>`;
      if (race === "tauren" || furry) over += `<ellipse cx="50" cy="58" rx="13" ry="9" fill="${shade(skin, 0.22)}"/><circle cx="45" cy="56" r="1.7"/><circle cx="55" cy="56" r="1.7"/>`;
      else over += `<path d="M44 59q6 5 12 0" fill="none" stroke="#2a1512" stroke-width="2" stroke-linecap="round"/>`;
      const eye = race === "undead" || race === "nelf" || race === "draenei" || race === "belf" ? "#f3e27a" : "#1c1210";
      over += `<ellipse cx="41" cy="47" rx="3" ry="4" fill="${eye}"/><ellipse cx="59" cy="47" rx="3" ry="4" fill="${eye}"/>`;
      if (look.beard === true) over += `<path d="M28 52c2 26 12 34 22 34s20-8 22-34c-6 8-10 6-22 5-12 1-16 3-22-5Z" fill="${hair}"/>`;
      if (race === "orc") over += both("M42 62l-3-10 6 7Z", "#f1e8d2");
      if (race === "troll") over += both("M42 60C32 60 28 52 30 44c3 7 7 9 14 10Z", "#f1e8d2");
    } else if (furry) {
      over += `<path d="M50 22v46" stroke="${shade(skin, -0.35)}" stroke-width="7" stroke-linecap="round" stroke-dasharray="1 10"/>`;
    } else {
      over += `<path d="M27 50C22 18 40 16 50 18s28-2 23 32c-1 14-10 22-23 22S28 64 27 50Z" fill="${hair}"/><path d="M40 28q-4 18 0 36M58 26q5 20 1 38" fill="none" stroke="${shade(hair, -0.3)}" stroke-width="2"/>`;
    }
    const body = `<path d="M18 104c0-24 12-34 32-34s32 10 32 34Z" fill="${cloth}"/><path d="M38 71q12 9 24 0l-3 8q-9 5-18 0Z" fill="${shade(cloth, 0.3)}"/>`;
    return `<g${small ? ' transform="translate(9 18) scale(.82)"' : ""}>${back}${body}${head}${over}</g>`;
  }
  const portrait = (look) => `<svg viewBox="-4 -2 108 106" aria-hidden="true">${figure(look, true)}</svg>`;
  const seatArt = (m) =>
    `<svg viewBox="0 0 100 112" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${m ? figure(m.look, false) : ""}` +
    `<path class="chair" d="M14 112V${m ? 82 : 58}q0-12 12-12h48q12 0 12 12v${m ? 30 : 54}Z"/><path class="arm" d="M4 112V92q0-6 6-6h4q5 0 5 6v20ZM81 112V92q0-6 5-6h4q6 0 6 6v20Z"/></svg>`;

  /* ---------- 좌석 ---------- */

  const seatEls = Array.from({ length: SEATS }, (_, i) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "seat";
    el.innerHTML = `<span class="art" style="display:contents"></span><span class="name"></span>`;
    el.addEventListener("click", () => (snap.me === i ? setMode("watch") : openPicker(i)));
    $("seats").append(el);
    return el;
  });
  const drawn = [];
  const emoteSeen = {};

  function renderSeats() {
    const watch = hall.dataset.mode === "watch";
    for (let i = 0; i < SEATS; i++) {
      const m = snap.members.find((x) => x.seat === i);
      const el = seatEls[i];
      const mine = snap.me === i;
      const sig = JSON.stringify([m?.name, m?.look, mine, watch]);
      if (drawn[i] !== sig) {
        drawn[i] = sig;
        el.querySelector(".art").innerHTML = seatArt(m);
        el.querySelector(".name").textContent = m ? m.name : watch ? "" : `${i + 1}번`;
        el.classList.toggle("taken", !!m);
        el.classList.toggle("mine", mine);
        el.disabled = (!!m && !mine) || watch;
        el.setAttribute("aria-label", m ? `${i + 1}번 좌석, ${m.name}${mine ? ", 내 자리로 돌아가기" : ""}` : `${i + 1}번 좌석, 비어 있음`);
      }
      if (m?.emoteAt && m.emoteAt > (emoteSeen[m.name] ?? 0)) {
        const fresh = serverNow() - m.emoteAt < 6000;
        emoteSeen[m.name] = m.emoteAt;
        if (fresh && !mine) popEmote(i, m.emote);
      }
    }
    const readyCount = snap.members.filter((m) => m.ready).length;
    $("count").textContent = `${snap.members.length} / ${SEATS}명 착석`;
    $("count").dataset.ready = readyCount;
  }

  function popEmote(seat, id) {
    if (!EMOTES[id]) return;
    const el = document.createElement("span");
    el.className = "pop";
    el.textContent = EMOTES[id][0];
    el.addEventListener("animationend", () => el.remove());
    seatEls[seat].append(el);
  }

  for (const [id, [icon, label]] of Object.entries(EMOTES)) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = icon;
    b.title = label;
    b.setAttribute("aria-label", label);
    let last = 0;
    b.addEventListener("click", () => {
      if (!seated() || Date.now() - last < 900) return;
      last = Date.now();
      popEmote(snap.me, id);
      poll({ emote: id });
    });
    $("emotes").append(b);
  }

  /* ---------- 채팅 ---------- */

  const CHAT_CHARS = 20;
  let lastChat = 0;
  let enteredAt = 0;

  /** 말한 사람 자리에 잠깐 띄운다. 옆 말풍선과 겹치면 이름 바로 위까지 내려 덜 가리는 쪽을 고른다. */
  function bubble(seat, text) {
    const box = $("seats");
    const el = seatEls[seat];
    if (!el.offsetParent) return;
    box.querySelector(`.bubble[data-seat="${seat}"]`)?.remove();
    const others = [...box.querySelectorAll(".bubble")];
    const b = document.createElement("span");
    b.className = "bubble";
    b.dataset.seat = seat;
    b.textContent = text;
    box.append(b);
    const width = b.offsetWidth;
    const height = b.offsetHeight;
    const middle = el.offsetLeft + el.offsetWidth / 2;
    const left = Math.max(2, Math.min(middle - width / 2, box.clientWidth - width - 2));
    const covered = (top) =>
      others.reduce((sum, o) => {
        const w = Math.min(left + width, o.offsetLeft + o.offsetWidth) - Math.max(left, o.offsetLeft);
        const h = Math.min(top + height, o.offsetTop + o.offsetHeight) - Math.max(top, o.offsetTop);
        return sum + Math.max(0, w) * Math.max(0, h);
      }, 0);
    const high = el.offsetTop;
    const low = high + Math.max(0, el.offsetHeight - height - 20);
    b.style.left = `${left}px`;
    b.style.top = `${covered(low) < covered(high) ? low : high}px`;
    b.style.setProperty("--tail", `${Math.max(10, Math.min(middle - left, width - 10))}px`);
    b.addEventListener("animationend", () => b.remove());
  }

  function chatLine(tag, m) {
    const el = document.createElement(tag);
    el.classList.toggle("mine", seated() && m.name === saved.name);
    el.append(Object.assign(document.createElement("b"), { textContent: m.name }), m.text);
    return el;
  }

  function addChat(list = []) {
    const log = $("chatLog");
    // 지난 대화를 올려 보는 중이면 새 글이 와도 끌어내리지 않는다.
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
    for (const m of list) {
      if (m.id <= lastChat) continue;
      lastChat = m.id;
      // 내가 들어오기 전에 오간 말은 보여 주지 않는다.
      if (m.at < enteredAt) continue;
      log.append(chatLine("li", m));
      const line = chatLine("p", m);
      line.id = "chatLast";
      $("chatLast").replaceWith(line);
      const who = snap.members.find((x) => x.name === m.name);
      if (who && serverNow() - m.at < 8000) bubble(who.seat, m.text);
    }
    while (log.children.length > 100) log.firstChild.remove();
    if (atEnd) log.scrollTop = log.scrollHeight;
  }

  function openLog(open) {
    $("chatLog").hidden = !open;
    $("chatMore").textContent = open ? "−" : "+";
    $("chatMore").setAttribute("aria-expanded", String(open));
    $("chatMore").setAttribute("aria-label", open ? "지난 대화 닫기" : "지난 대화 보기");
    if (open) $("chatLog").scrollTop = $("chatLog").scrollHeight;
  }
  $("chatMore").addEventListener("click", () => openLog($("chatLog").hidden));

  let sending = false;
  $("chatForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("chatText");
    // 한글 조합 중에는 maxlength 를 한 글자 넘길 수 있어 여기서 다시 자른다.
    const text = [...input.value.trim()].slice(0, CHAT_CHARS).join("");
    if (!text || sending) return;
    sending = true;
    try {
      const data = await api("chat", { text, since: lastChat });
      input.value = "";
      $("chatNote").textContent = "";
      apply(data);
      addChat(data.chat);
    } catch (err) {
      $("chatNote").textContent = err.code === "too_fast" ? "천천히!" : "전송 실패";
    } finally {
      sending = false;
    }
  });
  $("chatText").addEventListener("input", (e) => {
    const n = [...e.target.value].length;
    $("chatNote").textContent = n ? `${Math.min(n, CHAT_CHARS)}/${CHAT_CHARS}` : "";
  });

  /* ---------- 캐릭터 고르기 ---------- */

  let pickSeat = 0;
  let guestMode = false;
  let chosen = null;
  let guest = saved.guest || rollGuest();

  function rollGuest() {
    const race = pick(Object.keys(RACES));
    return { race, skin: pick(SKINS[race]), hair: pick(HAIRS), cloth: pick(CLOTHS), beard: race === "dwarf" && Math.random() < 0.5 };
  }
  function showGuest() {
    $("guestArt").innerHTML = portrait(guest);
    $("guestRace").value = guest.race;
    $("guestSkin").value = guest.skin;
    $("guestHair").value = guest.hair;
    $("guestCloth").value = guest.cloth;
    $("guestBeard").checked = guest.beard;
  }
  for (const [id, label] of Object.entries(RACES)) $("guestRace").add(new Option(label, id));
  $("guestRace").addEventListener("change", (e) => {
    guest = { ...guest, race: e.target.value, skin: SKINS[e.target.value][0] };
    showGuest();
  });
  for (const [id, part] of [["guestSkin", "skin"], ["guestHair", "hair"], ["guestCloth", "cloth"]])
    $(id).addEventListener("input", (e) => {
      guest = { ...guest, [part]: e.target.value };
      $("guestArt").innerHTML = portrait(guest);
    });
  $("guestBeard").addEventListener("change", (e) => {
    guest = { ...guest, beard: e.target.checked };
    showGuest();
  });
  $("reroll").addEventListener("click", () => {
    guest = rollGuest();
    showGuest();
  });

  function setTab(isGuest) {
    guestMode = isGuest;
    $("tabRoster").setAttribute("aria-pressed", String(!isGuest));
    $("tabGuest").setAttribute("aria-pressed", String(isGuest));
    $("roster").hidden = isGuest;
    $("guest").hidden = !isGuest;
  }
  $("tabRoster").addEventListener("click", () => setTab(false));
  $("tabGuest").addEventListener("click", () => setTab(true));

  function renderRoster() {
    const taken = new Set(snap.members.filter((m) => m.seat !== snap.me).map((m) => m.name));
    $("roster").replaceChildren(
      ...roster.map((c) => {
        const b = document.createElement("button");
        b.type = "button";
        b.innerHTML = portrait(c);
        const label = document.createElement("span");
        label.textContent = c.name;
        b.append(label);
        b.disabled = taken.has(c.name);
        b.setAttribute("aria-pressed", String(chosen?.name === c.name));
        b.addEventListener("click", () => {
          chosen = c;
          for (const o of $("roster").children) o.setAttribute("aria-pressed", String(o === b));
        });
        return b;
      })
    );
  }

  function openPicker(seat) {
    pickSeat = seat;
    chosen = roster.find((c) => c.name === saved.name) || null;
    $("pickTitle").textContent = `${seat + 1}번 좌석에 앉을 캐릭터`;
    $("pickError").textContent = "";
    $("guestName").value = saved.guestName || "";
    renderRoster();
    showGuest();
    setTab(!roster.length || !!(saved.name && !chosen));
    $("picker").showModal();
  }
  $("cancel").addEventListener("click", () => $("picker").close());

  const ERRORS = {
    seat_taken: "방금 다른 분이 앉은 자리입니다. 다른 자리를 골라 주세요.",
    name_taken: "이미 앉아 있는 캐릭터입니다. 다른 캐릭터를 골라 주세요.",
    name: "이름을 적어 주세요.",
  };
  $("pickForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = guestMode ? $("guestName").value.trim() : chosen?.name;
    if (!name) {
      $("pickError").textContent = guestMode ? ERRORS.name : "캐릭터를 골라 주세요.";
      return;
    }
    unlock();
    $("sit").disabled = true;
    try {
      await sitDown(pickSeat, name, guestMode ? guest : chosen);
      if (guestMode) Object.assign(saved, { guest, guestName: name });
      save();
      $("picker").close();
    } catch (err) {
      $("pickError").textContent = ERRORS[err.code] || "연결이 끊겼습니다. 다시 눌러 주세요.";
    } finally {
      $("sit").disabled = false;
    }
  });

  async function sitDown(seat, name, look) {
    const data = await api("join", { seat, name, look });
    Object.assign(saved, { t: data.t, name, look, seat });
    save();
    apply(data);
    setMode("watch");
    loadVideo();
  }

  function setMode(mode) {
    hall.dataset.mode = mode;
    $("controls").hidden = mode !== "watch";
    renderSeats();
  }
  $("standup").addEventListener("click", () => setMode(hall.dataset.mode === "watch" ? "lobby" : "watch"));

  /* ---------- 영상 ---------- */

  let unlocked = false;
  let aborter = null;
  let blobUrl = null;
  let lastSeek = 0;

  // 브라우저는 클릭 직후에만 소리 있는 재생을 허락하므로, 앉는 클릭에서 미리 허락을 받아 둔다.
  function unlock() {
    if (unlocked) return;
    unlocked = true;
    video.muted = true;
    video.play().catch(() => {});
    video.pause();
    video.muted = false;
  }

  const streamUrl = (v = quality) => `/api/cinema/video?k=${encodeURIComponent(roomKey)}&q=${encodeURIComponent(v.id)}`;
  // 휴대폰은 큰 파일을 통째로 들고 있기 어려워 이어받기로만 본다.
  const canPreload = !matchMedia("(pointer: coarse)").matches && (navigator.deviceMemory ?? 8) >= 4;

  function useSource(src) {
    video.src = src;
    video.preload = "auto";
    video.load();
    lastSeek = 0;
  }

  async function loadVideo() {
    if (!quality || video.dataset.q === quality.id) return;
    video.dataset.q = quality.id;
    aborter?.abort();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = null;
    const started = snap.room.playing && target() > 0;
    if (!canPreload || started) {
      useSource(streamUrl());
      return;
    }
    const job = (aborter = new AbortController());
    try {
      const res = await fetch(streamUrl(), { signal: job.signal });
      if (!res.ok) throw new Error("video");
      let got = 0;
      const counted = res.body.pipeThrough(
        new TransformStream({
          transform(chunk, ctl) {
            got += chunk.byteLength;
            $("load").textContent = `영상 미리 받는 중 ${Math.floor((got / quality.size) * 100)}%`;
            ctl.enqueue(chunk);
          },
        })
      );
      const blob = await new Response(counted, { headers: { "content-type": "video/mp4" } }).blob();
      if (job.signal.aborted) return;
      if (blob.size !== quality.size) throw new Error("short");
      blobUrl = URL.createObjectURL(blob);
      useSource(blobUrl);
    } catch {
      if (!job.signal.aborted) useSource(streamUrl());
    } finally {
      if (aborter === job) aborter = null;
    }
  }

  const isReady = () => !!blobUrl || video.readyState >= 4;

  function sync() {
    if (!snap || !seated()) return;
    const r = snap.room;
    const want = target();
    const wait = r.playing ? r.started - serverNow() : 0;
    const ended = want >= r.duration - 0.1;

    // 다 받기 전에 상영이 시작되면 이어받기로 바꿔 바로 보여 준다.
    if (r.playing && aborter) {
      aborter.abort();
      aborter = null;
      useSource(streamUrl());
    }
    if (video.src && video.readyState >= 1) {
      if (!r.playing || wait > 0 || ended) {
        if (!video.paused) video.pause();
        if (!ended && Math.abs(video.currentTime - want) > 0.05 && !video.seeking) video.currentTime = want;
        if (wait > 0 && wait < 700) startAt(r.started);
      } else {
        if (video.paused) start();
        const drift = video.currentTime - want;
        if (Math.abs(drift) > 1 && !video.seeking && performance.now() - lastSeek > 5000) {
          lastSeek = performance.now();
          video.currentTime = want + 0.2;
          video.playbackRate = 1;
        } else if (Math.abs(drift) > 0.12) video.playbackRate = drift > 0 ? 0.97 : 1.03;
        else if (Math.abs(drift) < 0.03) video.playbackRate = 1;
      }
    }
    render(wait, ended);
  }

  let startTimer = 0;
  function startAt(at) {
    if (startTimer) return;
    startTimer = setTimeout(() => {
      startTimer = 0;
      if (snap.room.playing && snap.room.started === at) start();
    }, Math.max(0, at - serverNow()));
  }
  let starting = false;
  async function start() {
    if (starting) return;
    starting = true;
    try {
      await video.play();
    } catch (err) {
      if (err.name === "NotAllowedError") {
        video.muted = true;
        $("sound").hidden = false;
        await video.play().catch(() => {});
      }
    } finally {
      starting = false;
    }
  }
  $("sound").addEventListener("click", () => {
    video.muted = false;
    $("sound").hidden = true;
  });

  function setCard(big, small = "") {
    const text = `${big}|${small}`;
    if ($("card").dataset.t === text) return;
    $("card").dataset.t = text;
    $("card").replaceChildren();
    for (const [tag, value] of [["strong", big], ["span", small]])
      if (value) $("card").append(Object.assign(document.createElement(tag), { textContent: value }));
  }

  function render(wait, ended) {
    const r = snap.room;
    const begun = r.playing || r.pos > 0;
    hall.dataset.open = begun && !(r.playing && wait > 2600 && r.pos === 0) ? "1" : "0";
    hall.dataset.dark = r.playing && !ended ? "1" : "0";
    if (!begun) setCard("곧 상영을 시작합니다", "진행자가 시작하면 모두 함께 재생됩니다");
    else if (r.playing && wait > 0) setCard(String(Math.ceil(wait / 1000)), "잠시 후 시작합니다");
    else if (ended) setCard("");
    else if (!r.playing) setCard("잠시 멈춤");
    else if (video.readyState < 3) setCard("", "영상을 불러오는 중입니다");
    else setCard("");
    if (!aborter) $("load").textContent = begun ? "" : isReady() ? "상영 준비 완료" : "영상 준비 중";
  }

  /** 상영이 끝나면 자리에 앉지 않은 사람에게도 소장용 링크를 보여 준다. */
  function renderKeep() {
    const ended = snap.room.duration > 0 && target() >= snap.room.duration - 0.1;
    if ($("keep").hidden !== ended) return;
    $("keep").hidden = !ended;
    if (!ended) return;
    $("keepLinks").replaceChildren(
      ...videos.map((v) => {
        const a = document.createElement("a");
        // 이미 통째로 받아 둔 영상이면 다시 내려받지 않고 바로 저장한다.
        a.href = blobUrl && v === quality ? blobUrl : `${streamUrl(v)}&save=1`;
        a.download = v.name || `${v.id}.mp4`;
        a.append(`${v.label} 저장`, Object.assign(document.createElement("small"), { textContent: `${Math.round(v.size / 1e6)}MB` }));
        return a;
      })
    );
    const until = new Date(snap.room.closes).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
    $("keepUntil").textContent = `${until}까지 받을 수 있습니다`;
  }

  $("quality").addEventListener("change", (e) => {
    quality = videos.find((v) => v.id === e.target.value);
    saved.quality = quality.id;
    save();
    loadVideo();
  });
  video.volume = saved.volume ?? 0.8;
  $("volume").value = video.volume;
  $("volume").addEventListener("input", (e) => {
    video.volume = Number(e.target.value);
    saved.volume = video.volume;
    save();
  });
  $("full").addEventListener("click", () => {
    if (hall.requestFullscreen) hall.requestFullscreen().catch(() => {});
    else video.webkitEnterFullscreen?.();
  });
  video.addEventListener("dblclick", () => (document.fullscreenElement ? document.exitFullscreen() : $("full").click()));

  /* ---------- 진행자 ---------- */

  let seeking = false;
  async function control(op, pos) {
    try {
      apply(await api("control", { h: hostKey, op, pos }));
    } catch {
      setCard("신호를 보내지 못했습니다", "다시 눌러 주세요");
    }
  }
  $("playpause").addEventListener("click", () => control(snap.room.playing && target() < snap.room.duration - 0.1 ? "pause" : "play"));
  $("restart").addEventListener("click", () => control("restart"));
  $("seek").addEventListener("input", (e) => {
    seeking = true;
    $("clock").textContent = clockText(Number(e.target.value));
  });
  $("seek").addEventListener("change", async (e) => {
    await control("seek", Number(e.target.value));
    seeking = false;
  });
  function renderHost() {
    if (!isHost) return;
    const r = snap.room;
    const active = r.playing && target() < r.duration - 0.1;
    $("playpause").textContent = active ? "일시정지" : r.pos > 0 && !r.playing ? "이어서 상영" : `상영 시작 (준비 ${$("count").dataset.ready || 0}/${snap.members.length})`;
    if (!seeking) {
      $("seek").max = Math.floor(r.duration);
      $("seek").value = target();
      $("clock").textContent = `${clockText(target())} / ${clockText(r.duration)}`;
    }
  }

  /* ---------- 시작과 반복 ---------- */

  function apply(data) {
    // 늦게 도착한 옛 응답이 새 상태를 덮지 않게 한다.
    if (snap && data.now < snap.now) return;
    snap = { now: data.now, room: data.room, me: data.me, members: data.members };
    renderSeats();
    sync();
    renderKeep();
    renderHost();
  }

  let misses = 0;
  async function poll(extra) {
    try {
      const data = await api("state", { ready: isReady(), since: lastChat, ...extra });
      misses = 0;
      const lost = seated() && data.me === null;
      apply(data);
      addChat(data.chat);
      if (lost) await sitDown(saved.seat, saved.name, saved.look).catch(() => setMode("lobby"));
    } catch (err) {
      if (err.status === 404) return closed();
      if (++misses === 3) $("load").textContent = "서버와 다시 연결하는 중입니다. 영상은 계속 나옵니다.";
    }
  }

  let ticking = [];
  function closed() {
    ticking.forEach(clearInterval);
    video.pause();
    hall.dataset.open = "0";
    $("keep").hidden = true;
    $("seats").hidden = $("controls").hidden = $("host").hidden = true;
    setCard("입장할 수 없는 링크입니다", "상영이 끝났거나 주소가 잘렸을 수 있습니다. 받은 링크를 다시 확인해 주세요.");
  }

  async function init() {
    setCard("상영관을 여는 중입니다");
    let data;
    try {
      if (!roomKey) return closed();
      data = await api("enter", { h: hostKey });
    } catch (err) {
      if (err.status === 404) return closed();
      setCard("연결하지 못했습니다", "잠시 후 다시 시도합니다");
      setTimeout(init, 3000);
      return;
    }
    roster = data.roster;
    videos = data.videos;
    isHost = data.host;
    quality = videos.find((v) => v.id === saved.quality) || videos[0];
    for (const v of videos) $("quality").add(new Option(v.label, v.id));
    $("quality").value = quality?.id;
    $("quality").parentElement.hidden = videos.length < 2;
    document.title = $("title").textContent = data.room.title;
    $("host").hidden = !isHost;
    hall.classList.toggle("is-host", isHost);
    apply(data);
    enteredAt = data.now;
    setCard(data.members.length >= SEATS && !seated() ? "자리가 모두 찼습니다" : "빈자리를 골라 앉아 주세요");
    if (seated()) {
      setMode("watch");
      loadVideo();
    }
    ticking = [setInterval(poll, POLL_MS), setInterval(sync, 250), setInterval(renderHost, 500), setInterval(renderKeep, 500)];
  }

  addEventListener("hashchange", () => location.reload());
  document.addEventListener("visibilitychange", () => document.hidden || !snap || poll());
  init();
})();
