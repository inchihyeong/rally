self.addEventListener("install", (e) => e.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  const data = e.data.json();
  e.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.event,
      data,
      icon: "/icons/192.png",
      actions: [
        { action: "yes", title: "참석" },
        { action: "late", title: "늦게 참석" },
      ],
    }),
  );
});
self.addEventListener("notificationclick", (e) => {
  const d = e.notification.data;
  e.notification.close();
  e.waitUntil(
    (async () => {
      if (d.preview) {
        if (!["yes", "late"].includes(e.action))
          return clients.openWindow("/preview");
        const option = e.action === "yes" ? "참석" : "늦게 참석";
        return self.registration.showNotification(
          "[미리보기] " + option + "으로 투표했어요",
          {
            body: "실제 투표에는 반영되지 않았습니다.",
            icon: "/icons/192.png",
            data: { preview: true },
            tag: "rally-preview",
          },
        );
      }
      const url = "/?club=" + d.club + "&event=" + d.event;
      if (!["yes", "late"].includes(e.action)) return clients.openWindow(url);
      const choice = e.action === "yes" ? "참석" : "늦게 참석";
      let ok = false;
      try {
        const cfg = await (await caches.open("rally-config")).match("/config");
        if (!cfg) throw Error();
        const { api, key } = await cfg.json();
        const res = await fetch(api, {
          method: "POST",
          headers: {
            apikey: key,
            ...(key.startsWith("eyJ")
              ? { Authorization: "Bearer " + key }
              : {}),
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            api === "/api/click"
              ? { ticket: d.token, choice }
              : {
                  p_token: d.token,
                  p_answer: e.action === "yes" ? "attending" : "late",
                },
          ),
        });
        ok = res.ok && (await res.json()) === true;
      } catch {}
      for (const w of await clients.matchAll({ type: "window" }))
        w.postMessage("refresh");
      await self.registration.showNotification(
        ok ? choice + "으로 투표했어요" : "투표 결과를 확인해 주세요",
        {
          body: ok ? d.title : "알림을 눌러 현재 응답을 확인하세요.",
          tag: d.event,
          data: { event: d.event, club: d.club },
          icon: "/icons/192.png",
        },
      );
    })(),
  );
});
