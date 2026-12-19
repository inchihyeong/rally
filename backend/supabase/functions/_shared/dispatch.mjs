export async function dispatch(push, rpc, canSend) {
  const jobs = await rpc("rally_claim", {}),
    sent = [],
    expired = [];
  for (let i = 0; i < jobs.length; i += 10)
    await Promise.all(
      jobs.slice(i, i + 10).map(async ({ sub, ttl, ...data }) => {
        try {
          if (canSend && !(await canSend(data.token))) return;
          await push.sendNotification(sub, JSON.stringify(data), {
            TTL: ttl,
            urgency: "high",
            timeout: 8000,
          });
          sent.push(data.token);
        } catch (e) {
          if ([404, 410].includes(e.statusCode)) expired.push(data.token);
          else console.error("Push failed", e.statusCode);
        }
      }),
    );
  await rpc("rally_ack", { sent, expired });
  return { claimed: jobs.length, sent: sent.length, expired: expired.length };
}
