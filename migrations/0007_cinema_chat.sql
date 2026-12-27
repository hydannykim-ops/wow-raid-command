-- 상영관 채팅. 방마다 최근 것만 남긴다.
CREATE TABLE IF NOT EXISTS cinema_chat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cinema_chat_room ON cinema_chat(room_id, id);
