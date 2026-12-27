/**
 * 상영관 준비: 영상을 조각내고, 방을 만드는 SQL과 입장 링크를 만든다.
 * 결과물에는 입장 열쇠와 명단이 있으므로 반드시 저장소 밖 폴더에 쓴다.
 *
 *   node scripts/cinema-setup.mjs <출력폴더> <설정.json>
 * 설정: { title, duration, days, origin, roster:[{name,race,skin,hair,cloth}], videos:[{id,label,name,drive,file}] }
 */
import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";

const PART = 64 * 1024 * 1024;
const [out, configFile] = process.argv.slice(2);
if (!out || !configFile) throw new Error("usage: cinema-setup.mjs <out-dir> <config.json>");
const repo = path.resolve(import.meta.dirname, "..");
if (!path.relative(repo, path.resolve(out)).startsWith("..") && !path.isAbsolute(path.relative(repo, path.resolve(out)))) {
  throw new Error("출력 폴더는 저장소 밖이어야 합니다.");
}
const config = JSON.parse(readFileSync(configFile, "utf8"));
mkdirSync(out, { recursive: true });

const keysFile = path.join(out, "keys.json");
const key = () => randomBytes(16).toString("base64url");
const keys = existsSync(keysFile) ? JSON.parse(readFileSync(keysFile, "utf8")) : { room: key(), host: key() };
writeFileSync(keysFile, JSON.stringify(keys, null, 2));

const videos = [];
const uploads = [];
for (const v of config.videos) {
  const { size, mtimeMs } = statSync(v.file);
  const prefix = `${v.id}-${size}-${Math.floor(mtimeMs / 1000)}`;
  const dir = path.join(out, "parts", prefix);
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i * PART < size; i++) {
    const name = String(i).padStart(4, "0");
    const file = path.join(dir, name);
    const end = Math.min(size, (i + 1) * PART) - 1;
    if (!existsSync(file) || statSync(file).size !== end - i * PART + 1) {
      await pipeline(createReadStream(v.file, { start: i * PART, end }), createWriteStream(file));
    }
    uploads.push({ key: `${prefix}/${name}`, file });
  }
  videos.push({ id: v.id, label: v.label, name: v.name, drive: v.drive, size, part: PART, prefix });
}
writeFileSync(path.join(out, "uploads.json"), JSON.stringify(uploads, null, 2));

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const expires = Date.now() + config.days * 86400000;
writeFileSync(
  path.join(out, "room.sql"),
  `INSERT INTO cinema_rooms (id, host_key, title, roster_json, video_json, duration, expires_ms) VALUES (${q(keys.room)}, ${q(keys.host)}, ${q(config.title)}, ${q(JSON.stringify(config.roster))}, ${q(JSON.stringify(videos))}, ${Number(config.duration)}, ${expires})
ON CONFLICT(id) DO UPDATE SET title = excluded.title, roster_json = excluded.roster_json, video_json = excluded.video_json, duration = excluded.duration, expires_ms = excluded.expires_ms;\n`
);
writeFileSync(
  path.join(out, "링크.txt"),
  `공대원용: ${config.origin}/cinema/#${keys.room}\n진행자용(혼자만 보관): ${config.origin}/cinema/#${keys.room}.${keys.host}\n`
);
console.log(`조각 ${uploads.length}개, 방 SQL, 링크를 ${out} 에 만들었습니다.`);
