import { getRoom, roomVideos } from "../../_lib/cinema.js";

/** "bytes=a-b" 해석. 범위가 없으면 전체, 잘못되면 null. */
function parseRange(header, size) {
  if (!header) return { start: 0, end: size - 1, partial: false };
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start <= end && start < size ? { start, end, partial: true } : null;
}

// 영상은 R2에 같은 크기의 조각으로 들어 있다. 요청 범위에 걸친 조각만 이어서 흘려보낸다.
async function pump(bucket, video, start, end, writable) {
  try {
    for (let at = start; at <= end; ) {
      const part = Math.floor(at / video.part);
      const offset = at - part * video.part;
      const length = Math.min(video.part - offset, end - at + 1);
      const object = await bucket.get(`${video.prefix}/${String(part).padStart(4, "0")}`, { range: { offset, length } });
      if (!object) throw new Error(`missing part ${part}`);
      await object.body.pipeTo(writable, { preventClose: true, preventAbort: true });
      at += length;
    }
    await writable.close();
  } catch (err) {
    // 시청자가 탐색하거나 나가면 여기로 온다.
    await writable.abort(err).catch(() => {});
  }
}

export async function onRequestGet({ env, request, waitUntil }) {
  const url = new URL(request.url);
  const room = await getRoom(env.DB, url.searchParams.get("k"));
  const video = room && roomVideos(room).find((v) => v.id === url.searchParams.get("q"));
  if (!video) return new Response("not found", { status: 404 });
  if (!env.CINEMA) return new Response("video storage is not connected", { status: 503 });

  const range = parseRange(request.headers.get("range"), video.size);
  if (!range) return new Response(null, { status: 416, headers: { "content-range": `bytes */${video.size}` } });

  const length = range.end - range.start + 1;
  const { readable, writable } = new FixedLengthStream(length);
  waitUntil(pump(env.CINEMA, video, range.start, range.end, writable));

  const headers = {
    "content-type": "video/mp4",
    "content-length": String(length),
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=86400",
    etag: `"${video.prefix}"`,
  };
  // &save=1 이 붙은 주소는 재생하지 않고 파일로 내려받게 한다.
  if (url.searchParams.has("save")) {
    const name = encodeURIComponent(video.name || `${video.id}.mp4`);
    headers["content-disposition"] = `attachment; filename="video.mp4"; filename*=UTF-8''${name}`;
  }
  if (range.partial) headers["content-range"] = `bytes ${range.start}-${range.end}/${video.size}`;
  return new Response(readable, { status: range.partial ? 206 : 200, headers });
}
