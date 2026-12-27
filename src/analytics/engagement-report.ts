export interface Visit {
  verifiedEmail?: boolean;
  pageCount?: number;
  id: string;
  link: string;
  doc: string;
  email: string;
  time: number;
  pages: Record<number, number>;
  downloads: number;
}
export interface Download {
  doc: string;
  link: string;
  time: number;
}
const days = 86400000;
export function engagementReport<
  T extends { id: string; pages?: number | null },
>(
  documents: T[],
  sessions: Visit[],
  downloads: Download[],
  range: number,
  doc?: string,
  link?: string,
) {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const start = midnight.getTime() - (range - 1) * days;
  const visits = sessions
    .filter(
      (v) =>
        v.time >= start &&
        (!doc || v.doc === doc) &&
        (!link || v.link === link),
    )
    .sort((a, b) => b.time - a.time);
  const series = Array.from({ length: range }, (_, i) => ({
    label: new Date(start + i * days).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    }),
    views: 0,
    sessions: 0,
  }));
  let seconds = 0,
    completionSum = 0,
    views = 0;
  const counts = new Map<string, number>();
  const pageTime = Array<number>(
    doc ? (documents.find((d) => d.id === doc)?.pages ?? 3) : 0,
  ).fill(0);

  for (const v of visits) {
    const pages = Object.entries(v.pages);
    completionSum +=
      pages.length /
      (v.pageCount ?? documents.find((d) => d.id === v.doc)?.pages ?? 3);
    views += pages.length;
    for (const [p, t] of pages) {
      seconds += t;
      while (pageTime.length < +p) pageTime.push(0);
      pageTime[+p - 1] = (pageTime[+p - 1] ?? 0) + t;
    }
    const bucket = series[Math.floor((v.time - start) / days)];
    if (bucket) {
      bucket.sessions++;
      bucket.views += pages.length;
    }
    counts.set(v.doc, (counts.get(v.doc) || 0) + pages.length);
  }
  return {
    downloads: downloads.filter(
      (d) =>
        d.time >= start &&
        (!doc || d.doc === doc) &&
        (!link || d.link === link),
    ).length,
    visits,
    series,
    views,
    pageTime,
    average: Math.round(seconds / (visits.length || 1)),
    completion: Math.round((100 * completionSum) / (visits.length || 1)),
    ranked: documents
      .map((doc) => ({ doc, views: counts.get(doc.id) || 0 }))
      .sort((a, b) => b.views - a.views),
  };
}
