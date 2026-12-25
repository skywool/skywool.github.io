// Tab «Соцсети» (Alina's brief): mart.social_daily / social_reach / social_posts.
// Definitions live in sql/mart/039_social.sql. Rules that must not be broken here:
//   * reach is taken only for a whole period as the platform counts it, never summed over days or posts;
//   * what a platform does not give is «нет данных» (a dash in dense columns), not 0.

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NO_DATA = '<span class="no-data">нет данных</span>';
const val = (v) => (v == null ? NO_DATA : nf.format(v));
// in dense tables: a dash, explained under the table title
const cell = (v) => (v == null ? '<span class="no-data">—</span>' : nf.format(v));
const signed = (v) => (v == null ? NO_DATA : `${v > 0 ? "+" : v < 0 ? "−" : ""}${nf.format(Math.abs(v))}`);
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const before = (s) => new Date(Date.parse(s) - 864e5).toISOString().slice(0, 10);

const PLATFORMS = [["vk", "ВК"], ["max", "MAX"], ["telegram", "Telegram"], ["instagram", "Instagram"], ["youtube", "YouTube"], ["tiktok", "TikTok"]];
const KINDS = { post: "пост", reel: "рилс", story: "сторис", video: "видео", short: "шортс" };
const VIDEO_KINDS = ["reel", "video", "short"];
// platforms whose activity comes by day; for the others we have counters of posts only
const DAILY_ACTIVITY = ["instagram", "youtube", "telegram"];
const TOP = 20;

let D = null, H = null, P = null;
let platform = "all", showAll = false;

// The platform's own reach of a period. The load runs once a day, so the period
// on the page may end a day later than the last loaded one: take the nearest.
function reachOf(p, [from, to]) {
  let best = null, bestGap = 9;
  for (const r of D.social_reach || []) {
    if (r.platform !== p) continue;
    const a = days(r.date_from, from), b = days(r.date_to, to);
    const near = (a === 0 && Math.abs(b) <= 1) || (a === b && Math.abs(a) <= 1);
    if (near && Math.abs(b) < bestGap) { best = r; bestGap = Math.abs(b); }
  }
  return best;
}

const sum = (rows, key) => {
  const have = rows.filter((r) => r[key] != null);
  return have.length ? have.reduce((s, r) => s + r[key], 0) : null;
};

function stats(p, [from, to]) {
  const all = (D.social_daily || []).filter((r) => r.platform === p);
  const rows = all.filter((r) => r.date >= from && r.date <= to);
  const posts = (D.social_posts || []).filter((r) => r.platform === p);
  const inside = posts.filter((r) => r.date >= from && r.date <= to);
  // a period before the first loaded post is unknown, not empty
  const first = (list) => list.reduce((m, r) => (r.date < m ? r.date : m), "9999");
  const count = (kinds) => {
    const known = posts.filter((r) => kinds.includes(r.kind));
    return known.length && first(known) <= to ? inside.filter((r) => kinds.includes(r.kind)).length : null;
  };
  const source = DAILY_ACTIVITY.includes(p) ? rows : inside;
  // daily history may start later than the period (Telegram gives about 3 months)
  const known = all.find((r) => r.views != null);
  const partFrom = DAILY_ACTIVITY.includes(p) && known && known.date > from && known.date <= to ? known.date : null;
  const followed = all.filter((r) => r.followers != null);
  const end = followed.filter((r) => r.date <= to && r.date >= from).at(-1);
  const start = followed.filter((r) => r.date <= before(from)).at(-1);
  const movesFrom = all.find((x) => x.follows != null);
  const r = reachOf(p, [from, to]);
  return {
    reach: r ? r.reach : null, reachRow: r, partFrom,
    views: sum(source, "views"), likes: sum(source, "likes"), comments: sum(source, "comments"),
    saves: sum(source, "saves"), shares: sum(source, "shares"),
    posts: count(["post"]), videos: count(VIDEO_KINDS), stories: count(["story"]),
    storiesFrom: first(posts.filter((x) => x.kind === "story")),
    followers: end ? end.followers : null, followersCalc: !!end?.followers_calc,
    // exact follows minus unfollows where the platform gives them (YouTube rounds the count itself)
    growth: movesFrom && movesFrom.date <= from ? sum(rows, "follows") - sum(rows, "unfollows")
      : end && start ? end.followers - start.followers : null,
    // a platform never seen in the links has no tag yet: unknown, not 0
    visits: to >= H.metrikaStart && all.some((x) => x.site_visits > 0) ? rows.reduce((s, x) => s + x.site_visits, 0) : null,
    // the whole range is covered by the visit counter
    visitsFull: from >= H.metrikaStart,
  };
}

const pct = (cur, prev) => (cur == null || !prev ? null : Math.round((cur - prev) / prev * 100));
const pctText = (v) => (v == null ? "" : v === 0 ? "≈ 0%" : `${v > 0 ? "▲" : "▼"} ${nf.format(Math.abs(v))}%`);

// Sum over the platforms that have the metric in the current period; the change
// is counted only over those that have both periods, otherwise it lies.
function totals(cur, prev, key) {
  const have = PLATFORMS.filter(([p]) => cur[p][key] != null);
  // a period known only in part is not compared (reach and growth have their own rules)
  const whole = (s) => (key === "visits" ? s.visitsFull : !s.partFrom || key === "reach" || key === "growth");
  const both = have.filter(([p]) => prev[p][key] != null && whole(cur[p]) && whole(prev[p]));
  const add = (src, list) => list.reduce((s, [p]) => s + src[p][key], 0);
  return {
    value: have.length ? add(cur, have) : null, names: have.map(([, n]) => n),
    change: both.length && both.length === have.length ? pct(add(cur, both), add(prev, both)) : null,
  };
}

function renderTiles(cur, prev) {
  const prevText = H.rangeText(P.prev[0], P.prev[1]);
  const tile = (id, key, fmt = val) => {
    const t = totals(cur, prev, key);
    $(id).innerHTML = fmt(t.value);
    $(`${id}-note`).textContent = t.names.length
      ? [t.change == null || key === "growth" ? "" : `${pctText(t.change)} к ${prevText}`, t.names.join(", ")].filter(Boolean).join(" · ") : "";
    return t;
  };
  $("soc-label").textContent = P.label;
  tile("soc-views", "views");
  $("soc-views-note").textContent = (({ change }) => (change == null ? "нет сравнения" : `${pctText(change)} к ${prevText}`))(totals(cur, prev, "views"));
  $("soc-views-list").innerHTML = PLATFORMS.map(([p, n]) => `<li><span>${n}</span><span>${cell(cur[p].views)}</span></li>`).join("");
  // «суммарный» only when there is something to sum
  const r = tile("soc-reach", "reach");
  $("soc-reach-label").textContent = r.names.length === 1 ? `Охват ${r.names[0]}` : "Суммарный охват площадок";
  $("soc-reach-note").textContent = r.names.length
    ? [r.change == null ? "нет сравнения" : `${pctText(r.change)} к ${prevText}`, r.names.length > 1 ? r.names.join(", ") : "по остальным площадкам охвата нет"].join(" · ")
    : "Охват есть за календарные месяцы, текущий месяц и 30 дней";
  tile("soc-growth", "growth", signed); tile("soc-visits", "visits"); tile("soc-likes", "likes"); tile("soc-comments", "comments");
}

function renderPlatforms(cur, prev) {
  const row = ([p, name]) => {
    const c = cur[p], b = prev[p];
    const cut = c.reachRow && c.reachRow.covered_to < c.reachRow.date_to;
    const d = pct(c.reach, b.reach);
    const empty = [c.reach, c.views, c.followers, c.posts].every((v) => v == null);
    const stories = c.stories == null ? cell(null) : c.storiesFrom > P.cur[0]
      ? `${cell(c.stories)}<div class="muted small">с ${H.dayShort(c.storiesFrom)}</div>` : cell(c.stories);
    return `<tr${empty ? ' class="muted-row"' : ""}>
      <td>${name}${empty ? '<div class="muted small">не подключен</div>' : ""}</td>
      <td class="grp-start">${val(c.reach)}${cut ? '<div class="muted small">за 30 дней</div>' : ""}</td>
      <td>${d == null ? "—" : pctText(d)}</td>
      <td>${cell(c.views)}${c.partFrom ? `<div class="muted small">с ${H.dayShort(c.partFrom)}</div>` : ""}</td>
      <td class="grp-start">${cell(c.posts)}</td><td>${cell(c.videos)}</td><td>${stories}</td>
      <td class="grp-start">${cell(c.followers)}${c.followersCalc ? "*" : ""}</td><td>${(c.growth == null ? cell(null) : signed(c.growth))}</td>
      <td class="grp-start">${cell(c.likes)}</td><td>${cell(c.comments)}</td><td>${cell(c.saves)}</td><td>${cell(c.shares)}</td>
      <td class="grp-start">${cell(c.visits)}${c.visits != null && !c.visitsFull ? `<div class="muted small">с ${H.dayShort(H.metrikaStart)}</div>` : ""}</td><td>${cell(null)}</td></tr>`;
  };
  $("soc-table").tBodies[0].innerHTML = PLATFORMS.map(row).join("");
}

function renderPosts() {
  const names = Object.fromEntries(PLATFORMS);
  const list = (D.social_posts || []).filter((r) => r.date >= P.cur[0] && r.date <= P.cur[1] && (platform === "all" || r.platform === platform))
    .sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  const shown = showAll ? list : list.slice(0, TOP);
  const link = (r) => (/^https:\/\//.test(r.permalink || "") ? `<a href="${esc(r.permalink)}" target="_blank" rel="noopener">${esc(r.title || "без текста")}</a>` : esc(r.title || "без текста"));
  $("soc-posts").tBodies[0].innerHTML = shown.map((r) => `<tr>
    <td data-sort="${r.date}">${H.dayShort(r.date)}</td><td class="name-col">${link(r)}<div class="muted small">${names[r.platform]} · ${KINDS[r.kind] || esc(r.kind)}</div></td>
    <td>${cell(r.views)}</td><td>${cell(r.reach)}</td><td>${cell(r.likes)}</td><td>${cell(r.comments)}</td><td>${cell(r.saves)}</td><td>${cell(r.shares)}</td></tr>`).join("")
    || '<tr><td colspan="8" class="empty">За этот период публикаций нет</td></tr>';
  $("soc-posts-toggle").hidden = list.length <= TOP;
  $("soc-posts-toggle").textContent = showAll ? `Первые ${TOP}` : `Показать все: ${nf.format(list.length)}`;
}

function renderMonths() {
  const months = new Map();
  for (const r of D.social_reach || []) {
    const full = r.date_from.endsWith("-01") && before(nextMonth(r.date_from)) === r.date_to;
    const current = r.date_from === `${H.lastDate().slice(0, 7)}-01`;
    if (!full && !current) continue;
    const m = months.get(r.date_from) || new Map();
    const old = m.get(r.platform);
    if (!old || old.date_to < r.date_to) m.set(r.platform, r);
    months.set(r.date_from, m);
  }
  const names = Object.fromEntries(PLATFORMS);
  const have = new Set([...months.values()].flatMap((m) => [...m.keys()]));
  $("soc-chart-title").textContent = have.size === 1 ? `Охват ${names[[...have][0]]} по месяцам` : "Суммарный охват по месяцам";
  H.chart.update([...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, m]) => {
    const rows = [...m.values()];
    return {
      label: H.monthLabel(month), title: H.monthTitle(month), value: rows.reduce((s, r) => s + r.reach, 0),
      partial: rows.some((r) => r.date_to < before(nextMonth(month))),
      rows: [...rows.map((r) => [names[r.platform], nf.format(r.reach)]), ["Площадок с охватом", `${rows.length} из ${PLATFORMS.length}`]],
    };
  }));
}
function nextMonth(s) {
  const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7));
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/** Called by the page on every change of the period. */
export function renderSocial(period) {
  if (!D) return;
  P = period;
  const pick = (range) => Object.fromEntries(PLATFORMS.map(([p]) => [p, stats(p, range)]));
  const cur = pick(P.cur), prev = pick(P.prev);
  renderTiles(cur, prev);
  renderPlatforms(cur, prev);
  renderPosts();
}

/** helpers: chart, lastDate, rangeText, dayShort, monthLabel, monthTitle, metrikaStart */
export function initSocial(data, helpers) {
  D = data; H = helpers;
  renderMonths();
  const have = new Set((D.social_posts || []).map((r) => r.platform));
  $("soc-filter").innerHTML = [["all", "Все"], ...PLATFORMS.filter(([p]) => have.has(p))]
    .map(([p, n]) => `<button type="button" role="radio" data-soc="${p}" aria-checked="${p === platform}">${n}</button>`).join("");
  $("soc-filter").addEventListener("click", (e) => {
    const b = e.target.closest("[data-soc]");
    if (!b) return;
    platform = b.dataset.soc; showAll = false;
    $("soc-filter").querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    renderPosts();
  });
  $("soc-posts-toggle").addEventListener("click", () => { showAll = !showAll; renderPosts(); });
}
