function toast(message) {
  const el = document.querySelector("#toast");
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(el.timer);
  el.timer = setTimeout(() => (el.hidden = true), 4500);
}
function charts() {
  document.querySelectorAll("canvas[data-series]").forEach((canvas) => {
    if (!window.Chart || Chart.getChart(canvas)) return;
    const rows = JSON.parse(canvas.dataset.series);
    const sets = [
      ["Views", "views", "#4054dc"],
      ["Sessions", "sessions", "#a6addc"],
    ];
    new Chart(canvas, {
      type: "line",
      data: {
        labels: rows.map((r) => r.label),
        datasets: sets.map(([label, key, color], i) => ({
          label,
          data: rows.map((r) => r[key]),
          borderColor: color,
          backgroundColor: i ? "transparent" : "rgba(66,85,216,.065)",
          fill: !i,
          borderDash: i ? [4, 4] : [],
          borderWidth: 2.3,
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.28,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: !matchMedia("(prefers-reduced-motion: reduce)").matches,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { display: false } },
        scales: {
          y: {
            beginAtZero: true,
            border: { display: false },
            grid: { color: "#e9eaee" },
            ticks: { maxTicksLimit: 5, padding: 10 },
          },
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { maxTicksLimit: 7, maxRotation: 0, padding: 8 },
          },
        },
      },
    });
  });
}
document.addEventListener("DOMContentLoaded", () => {
  charts();
  const url = new URL(location.href);
  if (url.searchParams.has("notice")) {
    toast(url.searchParams.get("notice"));
    url.searchParams.delete("notice");
    history.replaceState(null, "", url);
  }
});
document.addEventListener("htmx:afterSwap", charts);
document.addEventListener("htmx:responseError", (event) => {
  let message = "The request could not be completed.";
  try {
    message = JSON.parse(event.detail.xhr.responseText).message || message;
  } catch {
    // Keep the fallback message when the server returns a non-JSON response.
  }
  const form = document.querySelector("dialog form");
  if (form) {
    let error = form.querySelector("[role=alert]");
    if (!error) {
      error = document.createElement("p");
      error.setAttribute("role", "alert");
      form.prepend(error);
    }
    error.textContent = message;
  } else toast(message);
});
document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy]");
  if (button) {
    try {
      await navigator.clipboard.writeText(
        new URL(button.dataset.copy, location.origin).href,
      );
      toast("Link copied");
    } catch {
      toast("Copy unavailable. Open the link and copy its address.");
    }
  }
});
