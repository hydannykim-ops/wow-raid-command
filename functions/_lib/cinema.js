export const SEATS = 20;
const STALE_MS = 90000;
const BEAT_MS = 10000;
const LEAD_MS = 5000;
const EMOTES = ["clap", "cheer", "laugh", "cry", "heart"];
const RACES = ["orc", "troll", "tauren", "undead", "belf", "goblin", "human", "dwarf", "gnome", "nelf", "draenei", "worgen", "drakthyr"];
const COLOR = /^#[0-9a-f]{6}$/i;

const parse = (raw, fallback) => {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
};

export async function getRoom(db, key) {
  if (typeof key !== "string" || key.length < 16 || key.length > 64) return null;
  const room = await db.prepare("SELECT * FROM cinema_rooms WHERE id = ?").bind(key).first();
  return room && room.expires_ms > Date.now() ? room : null;
}

export const roomVideos = (room) => parse(room.video_json, []);

/** 상영이 끝난 뒤 보여 줄 소장용 링크. 구글 드라이브 주소만 내보낸다. */
const keepLinks = (room) =>
  roomVideos(room)
    .filter((v) => /^https:\/\/drive\.google\.com\//.test(v.drive || ""))
    .map(({ label, size, drive }) => ({ label, size, url: drive }));

export function positionOf(room, now) {
  const p = room.playing ? room.pos + Math.max(0, now - room.started_ms) / 1000 : room.pos;
  return Math.min(Math.max(0, p), room.duration);
}

export async function snapshot(db, room, token) {
  const now = Date.now();
  const { results } = await db
    .prepare("SELECT * FROM cinema_members WHERE room_id = ? AND seen_ms > ? ORDER BY seat")
    .bind(room.id, now - STALE_MS)
    .all();
  const mine = token ? results.find((m) => m.token === token) : null;
  return {
    mine,
    body: {
      now: Date.now(),
      room: { title: room.title, duration: room.duration, playing: !!room.playing, pos: room.pos, started: room.started_ms, keep: keepLinks(room) },
      me: mine ? mine.seat : null,
      members: results.map((m) => ({
        seat: m.seat,
        name: m.name,
        look: parse(m.look_json, {}),
        ready: !!m.ready,
        emote: m.emote,
        emoteAt: m.emote_ms,
      })),
    },
  };
}

export async function beat(db, room, mine, { ready, emote }) {
  const now = Date.now();
  const r = ready ? 1 : 0;
  const e = EMOTES.includes(emote) && now - mine.emote_ms > 700 ? emote : "";
  if (!e && r === mine.ready && now - mine.seen_ms < BEAT_MS) return;
  await db.batch([
    db
      .prepare("UPDATE cinema_members SET seen_ms = ?, ready = ?, emote = ?, emote_ms = ? WHERE room_id = ? AND token = ?")
      .bind(now, r, e || mine.emote, e ? now : mine.emote_ms, room.id, mine.token),
    dropOldChat(db, room, now),
  ]);
}

function cleanLook(look) {
  const l = look && typeof look === "object" ? look : {};
  const color = (v, d) => (COLOR.test(v || "") ? v : d);
  return {
    race: RACES.includes(l.race) ? l.race : "human",
    skin: color(l.skin, "#d9a57e"),
    hair: color(l.hair, "#3a2a20"),
    cloth: color(l.cloth, "#8d3030"),
    beard: l.beard === true,
  };
}

export async function join(db, room, body) {
  const seat = Number(body.seat);
  const name = String(body.name || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 12);
  if (!Number.isInteger(seat) || seat < 0 || seat >= SEATS) return { error: "seat", status: 400 };
  if (!name) return { error: "name", status: 400 };
  const token = /^[0-9a-f-]{36}$/.test(body.t || "") ? body.t : crypto.randomUUID();
  const now = Date.now();
  // batch 는 한 트랜잭션이라, 자리가 이미 찼으면 원래 자리도 그대로 남는다.
  try {
    await db.batch([
      db.prepare("DELETE FROM cinema_members WHERE room_id = ? AND (token = ? OR seen_ms <= ?)").bind(room.id, token, now - STALE_MS),
      db
        .prepare("INSERT INTO cinema_members (room_id, seat, token, name, look_json, seen_ms) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(room.id, seat, token, name, JSON.stringify(cleanLook(body.look)), now),
    ]);
  } catch (err) {
    if (!/UNIQUE/i.test(String(err?.message))) throw err;
    return { error: /\.name/.test(err.message) ? "name_taken" : "seat_taken", status: 409 };
  }
  return { token };
}

export async function leave(db, room, token) {
  await db.prepare("DELETE FROM cinema_members WHERE room_id = ? AND token = ?").bind(room.id, String(token || "")).run();
}

export async function control(db, room, op, pos) {
  const now = Date.now();
  let at = positionOf(room, now);
  if (op === "seek") at = Math.min(Math.max(0, Number(pos) || 0), room.duration);
  if (op === "restart" || (op === "play" && at >= room.duration - 0.5)) at = 0;
  const playing = op === "play" || (op === "seek" && room.playing) ? 1 : 0;
  // 시작을 몇 초 뒤로 예약해 모두가 신호를 받은 다음 같은 순간에 출발하게 한다.
  const started = playing ? now + LEAD_MS : 0;
  await db
    .prepare("UPDATE cinema_rooms SET playing = ?, pos = ?, started_ms = ? WHERE id = ?")
    .bind(playing, at, started, room.id)
    .run();
  return { ...room, playing, pos: at, started_ms: started };
}

const CHAT_CHARS = 20;
// 채팅은 기록하지 않는다. 모두의 화면에 전해질 동안만 두었다가 지운다.
const CHAT_LIVE_MS = 90000;
const CHAT_GAP_MS = 800;

export const dropOldChat = (db, room, now = Date.now()) =>
  db.prepare("DELETE FROM cinema_chat WHERE room_id = ? AND at_ms <= ?").bind(room.id, now - CHAT_LIVE_MS);

export async function chatSince(db, room, since) {
  const { results } = await db
    .prepare("SELECT id, name, text, at_ms AS at FROM cinema_chat WHERE room_id = ? AND id > ? AND at_ms > ? ORDER BY id DESC LIMIT 50")
    .bind(room.id, Math.max(0, Math.floor(Number(since)) || 0), Date.now() - CHAT_LIVE_MS)
    .all();
  return results.reverse();
}

export async function say(db, room, mine, raw) {
  const text = [...String(raw || "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim()].slice(0, CHAT_CHARS).join("");
  if (!text) return { error: "empty", status: 400 };
  const now = Date.now();
  const last = await db
    .prepare("SELECT at_ms FROM cinema_chat WHERE room_id = ? AND name = ? ORDER BY id DESC LIMIT 1")
    .bind(room.id, mine.name)
    .first();
  if (last && now - last.at_ms < CHAT_GAP_MS) return { error: "too_fast", status: 429 };
  await db.batch([
    db.prepare("INSERT INTO cinema_chat (room_id, name, text, at_ms) VALUES (?, ?, ?, ?)").bind(room.id, mine.name, text, now),
    dropOldChat(db, room, now),
  ]);
  return {};
}
