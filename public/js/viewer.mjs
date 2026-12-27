import * as pdfjs from "/vendor/pdf/pdf.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdf/pdf.worker.mjs";
const reader = document.querySelector("#reader"),
  base = reader.dataset.url,
  surface = reader.querySelector(".pagesurface"),
  canvas = reader.querySelector("canvas"),
  status = document.querySelector("#reader-status");
let pdf,
  page = 1,
  zoom = 1,
  job,
  version = 0,
  session,
  started = performance.now();
async function post(path, body) {
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  });
  if (!res.ok) throw Error("Link unavailable");
  return res.json();
}
function record() {
  if (session && !document.hidden) {
    const seconds = Math.min(15, (performance.now() - started) / 1000);
    post("/events", { id: session, page, seconds }).catch(() => {
      status.textContent = "Session tracking unavailable.";
    });
  }
  started = performance.now();
}
async function draw() {
  const token = ++version;
  if (job) {
    job.cancel();
    try {
      await job.promise;
    } catch (error) {
      if (error.name !== "RenderingCancelledException") throw error;
    }
  }
  const p = await pdf.getPage(page);
  if (token !== version) return;
  const width = Math.min(surface.clientWidth - 32, 680) * zoom,
    view = p.getViewport({ scale: width / p.getViewport({ scale: 1 }).width }),
    dpr = Math.min(2, devicePixelRatio);
  canvas.width = view.width * dpr;
  canvas.height = view.height * dpr;
  canvas.style.width = view.width + "px";
  job = p.render({
    canvasContext: canvas.getContext("2d"),
    viewport: view,
    transform: [dpr, 0, 0, dpr, 0, 0],
  });
  try {
    await job.promise;
  } catch (e) {
    if (e.name === "RenderingCancelledException") return;
    throw e;
  }
  document.querySelector("#page").textContent = page + " / " + pdf.numPages;
  document.querySelector("#prev").disabled = page === 1;
  document.querySelector("#next").disabled = page === pdf.numPages;
  status.textContent = "";
}
try {
  pdf = await pdfjs.getDocument({
    url: base + "/content",
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise;
  await draw();
  async function start() {
    if (reader.dataset.private === "true" || session || document.hidden) return;
    session = (await post("/sessions", {})).id;
    started = performance.now();
    record();
  }
  await start();
  document.querySelector("#next").onclick = () => {
    if (page < pdf.numPages) {
      record();
      page++;
      draw();
      record();
    }
  };
  document.querySelector("#prev").onclick = () => {
    if (page > 1) {
      record();
      page--;
      draw();
      record();
    }
  };
  document.querySelector("#in").onclick = () => {
    zoom = Math.min(2, zoom + 0.2);
    draw();
  };
  document.querySelector("#out").onclick = () => {
    zoom = Math.max(0.6, zoom - 0.2);
    draw();
  };
  document.querySelector("#full").onclick = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : reader.requestFullscreen();
  setInterval(record, 10000);
  addEventListener("pagehide", record);
  addEventListener("resize", draw);
  document.addEventListener("visibilitychange", () => {
    started = performance.now();
    if (!document.hidden) start();
  });
} catch {
  status.textContent =
    "This document could not be opened. Refresh the page to check link access.";
}
