-- 상영관: 방(영상·재생 상태)과 좌석. 방은 scripts/cinema-setup.mjs 가 만든 SQL로만 생긴다.
CREATE TABLE IF NOT EXISTS cinema_rooms (
  id TEXT PRIMARY KEY,
  host_key TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  roster_json TEXT NOT NULL DEFAULT '[]',
  video_json TEXT NOT NULL DEFAULT '[]',
  duration REAL NOT NULL DEFAULT 0,
  playing INTEGER NOT NULL DEFAULT 0,
  pos REAL NOT NULL DEFAULT 0,
  started_ms INTEGER NOT NULL DEFAULT 0,
  expires_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cinema_members (
  room_id TEXT NOT NULL,
  seat INTEGER NOT NULL,
  token TEXT NOT NULL,
  name TEXT NOT NULL,
  look_json TEXT NOT NULL DEFAULT '{}',
  ready INTEGER NOT NULL DEFAULT 0,
  emote TEXT NOT NULL DEFAULT '',
  emote_ms INTEGER NOT NULL DEFAULT 0,
  seen_ms INTEGER NOT NULL,
  PRIMARY KEY (room_id, seat),
  UNIQUE (room_id, name),
  UNIQUE (room_id, token)
);
