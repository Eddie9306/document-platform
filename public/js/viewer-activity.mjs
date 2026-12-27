// All offsets use one monotonic clock per viewer tab. Retries reuse the same IDs.
export function trackViewer(base, downloadLink) {
  const requestId = crypto.randomUUID();
  const pending = [];
  let session,
    opening = false,
    sending = false;
  let renderedPage = null,
    since = null,
    origin = 0,
    lastInput = performance.now();

  async function post(path, body) {
    const response = await fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    });
    if (!response.ok) throw Error("Tracking unavailable");
    return response.json();
  }
  function add(page, start, end) {
    if (pending.length >= 96) return;
    pending.push({
      eventId: crypto.randomUUID(),
      page,
      startMs: Math.round(start - origin),
      endMs: Math.round(end - origin),
    });
  }
  function closeInterval(now) {
    if (since !== null && renderedPage !== null) {
      const end = Math.min(now, lastInput + 60000);
      if (end > since) add(renderedPage, Math.max(since, end - 15000), end);
    }
    since = null;
  }
  function resume(now) {
    if (
      session &&
      renderedPage !== null &&
      !document.hidden &&
      document.hasFocus() &&
      now < lastInput + 60000
    )
      since = now;
  }
  async function flush() {
    if (!session || !pending.length || sending) return;
    sending = true;
    const batch = pending.slice(0, 24);
    try {
      await post("/events", { id: session, events: batch });
      pending.splice(0, batch.length);
    } catch {
      // Keep unacknowledged intervals for the next heartbeat.
      return;
    } finally {
      sending = false;
    }
    if (pending.length) void flush();
  }
  async function open() {
    if (
      session ||
      opening ||
      document.hidden ||
      !document.hasFocus() ||
      renderedPage === null
    )
      return;
    opening = true;
    try {
      session = (await post("/sessions", { requestId })).id;
      origin = performance.now();
      if (downloadLink)
        downloadLink.search = new URLSearchParams({ session }).toString();
      if (renderedPage !== null && !document.hidden && document.hasFocus()) {
        add(renderedPage, origin, origin);
        resume(origin);
        void flush();
      }
    } catch {
      // Rendering remains available; retry the same logical open on the next tick.
    } finally {
      opening = false;
    }
  }
  function heartbeat() {
    const now = performance.now();
    closeInterval(now);
    resume(now);
    void open();
    void flush();
  }
  function interaction() {
    const now = performance.now();
    if (now - lastInput >= 60000) closeInterval(now);
    lastInput = now;
    if (since === null) resume(now);
  }
  for (const event of [
    "pointerdown",
    "pointermove",
    "keydown",
    "wheel",
    "touchstart",
  ])
    document.addEventListener(event, interaction, { passive: true });
  document.addEventListener("visibilitychange", heartbeat);
  window.addEventListener("blur", () => {
    closeInterval(performance.now());
    void flush();
  });
  window.addEventListener("focus", () => {
    interaction();
    heartbeat();
  });
  window.addEventListener("pagehide", () => {
    closeInterval(performance.now());
    void flush();
  });
  setInterval(heartbeat, 10000);
  return (page) => {
    if (renderedPage === page) return;
    const now = performance.now();
    closeInterval(now);
    renderedPage = page;
    resume(now);
    if (session && since !== null) add(page, now, now);
    void open();
    void flush();
  };
}
