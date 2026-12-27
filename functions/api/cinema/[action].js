import { json } from "../../_lib/http.js";
import { beat, chatSince, control, dropOldChat, getRoom, join, leave, roomVideos, say, snapshot } from "../../_lib/cinema.js";

const NO_STORE = { "cache-control": "no-store" };

export async function onRequestPost({ env, request, params }) {
  const body = await request.json().catch(() => ({}));
  const room = await getRoom(env.DB, body?.k);
  if (!room) return json({ error: "not_found" }, 404, NO_STORE);

  if (params.action === "enter") {
    await dropOldChat(env.DB, room).run();
    const { body: snap } = await snapshot(env.DB, room, body.t);
    return json(
      {
        ...snap,
        host: !!body.h && body.h === room.host_key,
        roster: JSON.parse(room.roster_json),
        videos: roomVideos(room).map(({ id, label, size, name }) => ({ id, label, size, name })),
      },
      200,
      NO_STORE
    );
  }
  if (params.action === "state") {
    const { body: snap, mine } = await snapshot(env.DB, room, body.t);
    const [chat] = await Promise.all([chatSince(env.DB, room, body.since), mine && beat(env.DB, room, mine, body)]);
    return json({ ...snap, chat }, 200, NO_STORE);
  }
  if (params.action === "chat") {
    const { body: snap, mine } = await snapshot(env.DB, room, body.t);
    if (!mine) return json({ error: "not_seated" }, 403, NO_STORE);
    const result = await say(env.DB, room, mine, body.text);
    if (result.error) return json({ error: result.error }, result.status, NO_STORE);
    return json({ ...snap, chat: await chatSince(env.DB, room, body.since) }, 200, NO_STORE);
  }
  if (params.action === "join") {
    const result = await join(env.DB, room, body);
    if (result.error) return json({ error: result.error }, result.status, NO_STORE);
    const { body: snap } = await snapshot(env.DB, room, result.token);
    return json({ ...snap, t: result.token }, 200, NO_STORE);
  }
  if (params.action === "leave") {
    await leave(env.DB, room, body.t);
    return json({ ok: true }, 200, NO_STORE);
  }
  if (params.action === "control") {
    if (!body.h || body.h !== room.host_key) return json({ error: "forbidden" }, 403, NO_STORE);
    if (!["play", "pause", "seek", "restart"].includes(body.op)) return json({ error: "bad_op" }, 400, NO_STORE);
    const next = await control(env.DB, room, body.op, body.pos);
    const { body: snap } = await snapshot(env.DB, next, body.t);
    return json(snap, 200, NO_STORE);
  }
  return json({ error: "not_found" }, 404, NO_STORE);
}
