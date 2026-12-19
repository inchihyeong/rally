import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
const handlers = {},
  notifications = [],
  opened = [];
let saved;
let api = "/api/click";
const workerPath = new URL("../../frontend/public/sw.js", import.meta.url);
vm.runInNewContext(fs.readFileSync(workerPath, "utf8"), {
  self: {
    addEventListener: (name, fn) => (handlers[name] = fn),
    registration: {
      showNotification: (title, data) => notifications.push({ title, ...data }),
    },
  },
  clients: {
    matchAll: async () => [],
    openWindow: async (url) => opened.push(url),
  },
  caches: {
    open: async () => ({
      match: async () => ({
        json: async () => ({ key: "demo", api }),
      }),
    }),
  },
  fetch: async (_, req) => {
    saved = JSON.parse(req.body);
    return { ok: true, json: async () => true };
  },
});
const trigger = (type, p) => {
  let result;
  handlers[type]({ ...p, waitUntil: (r) => (result = r) });
  return result;
};
const data = {
  event: "eventId",
  club: "clubId",
  token: "ticket",
  title: "정기 운동",
};
await trigger("push", { data: { json: () => data } });
assert.equal(notifications[0].actions.length, 2);
assert.equal(notifications[0].icon, "/icons/192.png");
for (const action of ["yes", "late", ""]) {
  await trigger("notificationclick", {
    notification: { data, close() {} },
    action,
  });
  if (action)
    assert.deepEqual(saved, {
      ticket: "ticket",
      choice: action === "yes" ? "참석" : "늦게 참석",
    });
}
assert.deepEqual(opened, ["/?club=clubId&event=eventId"]);
api = "https://rally.invalid/rest/v1/rpc/rally_click";
for (const action of ["yes", "late"]) {
  await trigger("notificationclick", {
    notification: { data, close() {} },
    action,
  });
  assert.deepEqual(saved, {
    p_token: "ticket",
    p_answer: action === "yes" ? "attending" : "late",
  });
}
saved = null;
await trigger("notificationclick", {
  notification: { data: { preview: true }, close() {} },
  action: "yes",
});
assert.equal(saved, null);
assert.match(notifications.at(-1).title, /미리보기/);
console.log(
  "PASS worker actions, isolated preview and deep link (mock browser)",
);
