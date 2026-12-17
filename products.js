// Tabs «Товары» and «Закупки» (Tatiana's products and purchases BI).
// Shows ready mart rows: mart.prod_articles / prod_items / prod_margin / purchase_batches.
// Only sums, shares and sorting happen here; definitions live in sql/mart/034_products.sql.

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const fmt = (v) => (n(v) === null ? "—" : nf.format(n(v)));
const kgText = (v) => (n(v) === null ? "—" : n(v) < 10 && n(v) > 0 ? nf1.format(n(v)) : nf.format(n(v)));
const pct = (v) => (n(v) === null ? "—" : `${nf.format(n(v) * 100)}%`);
function money(v) {
  v = n(v) || 0;
  if (Math.abs(v) >= 1e6) return `${nf1.format(v / 1e6)} млн`;
  if (Math.abs(v) >= 1e3) return `${nf.format(v / 1e3)} тыс`;
  return nf.format(v);
}
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const day = (s) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(2, 4)}` : "—");

const PERIODS = { 30: "30 дней", 90: "90 дней", 365: "год" };
const METRICS = { orders: "заказам", kg: "кг", rev: "выручке" };
const SHOW = 60; // articles shown before «Показать все»

let D = null;
const st = { period: 30, brand: "all", metric: "orders", q: "", open: new Set(), all: false, sort: "rev" };
const pst = { status: "all", supplier: "", open: new Set() };

// ------------------------------------------------------------- helpers
const val = (row, m, p = st.period) => n(row[`${m}_${p}`]) || 0;

function itemsByArticle() {
  const map = new Map();
  for (const it of D.prod_items || []) {
    if (!map.has(it.article_key)) map.set(it.article_key, []);
    map.get(it.article_key).push(it);
  }
  return map;
}

// Leader of SKY WOOL by the chosen metric over the chosen period
function leader(metric = st.metric, period = st.period) {
  let best = null;
  for (const a of D.prod_articles || []) {
    if (a.brand !== "SKY WOOL") continue;
    if (!best || val(a, metric, period) > val(best, metric, period)) best = a;
  }
  return best && val(best, metric, period) > 0 ? best : null;
}

// ABC by revenue within what is shown: A = first 80% of revenue, B = next 15%, C = the rest
function abc(rows) {
  const sorted = [...rows].sort((a, b) => val(b, "rev") - val(a, "rev"));
  const total = sorted.reduce((s, r) => s + val(r, "rev"), 0);
  const out = new Map();
  let cum = 0;
  for (const r of sorted) {
    const before = cum;
    cum += val(r, "rev");
    out.set(r.article_key, val(r, "rev") <= 0 || !total ? "C" : before / total < 0.8 ? "A" : before / total < 0.95 ? "B" : "C");
  }
  return out;
}

// Margin: the last month in mart.prod_margin that is over (finance users only get rows)
function marginInfo() {
  const rows = D.prod_margin || [];
  if (!rows.length) return null;
  const thisMonth = new Date().toISOString().slice(0, 7);
  const months = [...new Set(rows.map((r) => r.month.slice(0, 7)))].sort();
  const m = months.filter((x) => x < thisMonth).at(-1) || months.at(-1);
  const by = new Map(rows.filter((r) => r.month.startsWith(m)).map((r) => [r.article_key, r]));
  return { month: m, by };
}
const marginOf = (r) => (r && n(r.revenue) > 0 ? (n(r.revenue) - n(r.cost)) / n(r.revenue) : null);

// Tatiana's cost per kg (purchases sheet, column P) of the latest batch that has it, per article
function costInfo() {
  const by = new Map();
  const key = (b) => `${b.order_date || "0000"}|${b.order_no}`;
  for (const b of D.purchase_batches || []) {
    if (b.cost_rub_kg == null) continue;
    const cur = by.get(b.article_key);
    if (!cur || key(b) > key(cur)) by.set(b.article_key, b);
  }
  return by;
}

function reorderSet() {
  return new Set((D.purchase_batches || []).filter((b) => b.reorder).map((b) => b.article_key));
}

function seg(attr, options, current) {
  return Object.entries(options).map(([k, label]) =>
    `<button type="button" role="radio" ${attr}="${k}" aria-checked="${String(k) === String(current)}">${label}</button>`).join("");
}

// --------------------------------------------------------------- «Товары»
const colorNames = (list, max = 4) => {
  const names = list.map((c) => c.color || "без цвета");
  return esc(names.slice(0, max).join(", ")) + (names.length > max ? ` <span class="muted">и еще ${names.length - max}</span>` : "");
};
const emptyRow = (cols, text) => `<tbody><tr><td colspan="${cols}" class="muted">${text}</td></tr></tbody>`;

function renderTiles(sky) {
  const sum = (f) => sky.reduce((s, a) => s + (n(f(a)) || 0), 0);
  $("prod-tiles").innerHTML = [
    ["Продано SKY WOOL", `${kgText(sum((a) => a[`kg_${st.period}`]))} кг`, `за ${PERIODS[st.period]}`],
    ["Выручка SKY WOOL", `${money(sum((a) => a[`rev_${st.period}`]))} ₽`, `за ${PERIODS[st.period]}`],
    ["Остаток SKY WOOL", `${kgText(sum((a) => a.stock_kg))} кг`, "сейчас, все склады"],
    ["Лежит без продаж", `${kgText(sum((a) => a.dead_kg))} кг`, `${nf.format(sum((a) => a.dead_colors))} цветов SKY WOOL, 90+ дней`],
  ].map(([label, value, note]) => `<div class="tile card"><div class="label">${label}</div><div class="value">${value}</div><div class="delta muted small">${note}</div></div>`).join("");
}

// SKY WOOL articles that will run out before a new batch could come
function renderReorder(items) {
  const batches = D.purchase_batches || [];
  const lastBatch = new Map();
  for (const b of batches) {
    const cur = lastBatch.get(b.article_key);
    if (!cur || `${b.order_date || ""}${b.order_no}` > `${cur.order_date || ""}${cur.order_no}`) lastBatch.set(b.article_key, b);
  }
  const keys = new Set(batches.filter((b) => b.reorder).map((b) => b.article_key));
  const rows = (D.prod_articles || []).filter((a) => keys.has(a.article_key)).sort((a, b) => (n(a.days_cover) ?? 1e9) - (n(b.days_cover) ?? 1e9));
  if (!rows.length) { $("prod-reorder").innerHTML = emptyRow(5, "Сейчас дозаказывать нечего"); return; }
  $("prod-reorder").innerHTML = `<thead><tr><th>Артикул</th><th>Хватит, дн</th><th>Остаток, кг</th><th>Продано за 90 дн, кг</th><th>Последний заказ</th></tr></thead><tbody>` +
    rows.map((a) => {
      const colors = items.get(a.article_key) || [];
      const out = colors.filter((c) => n(c.stock_qty) <= 0 && n(c.qty_90) > 0).sort((x, y) => n(y.qty_90) - n(x.qty_90));
      const top = colors.filter((c) => n(c.qty_90) > 0 && n(c.stock_qty) > 0).sort((x, y) => n(x.days_cover) - n(y.days_cover)).slice(0, 4);
      const lb = lastBatch.get(a.article_key);
      return `<tr><td><b class="strong">${esc(a.article)}</b>
          ${out.length ? `<div class="hint">Нет в наличии: ${colorNames(out)}</div>` : ""}
          ${top.length ? `<div class="hint">Кончаются первыми: ${colorNames(top)}</div>` : ""}</td>
        <td><b class="strong">${fmt(a.days_cover)}</b></td><td>${kgText(a.stock_kg)}</td><td>${kgText(a.kg_90)}</td>
        <td>${lb ? `${esc(lb.order_no)} · ${day(lb.order_date)}` : "—"}</td></tr>`;
    }).join("") + "</tbody>";
}

function renderHits(sky, reorder) {
  $("prod-metric").innerHTML = seg("data-prod-metric", METRICS, st.metric);
  $("prod-hits-sub").textContent = `Топ-10 по ${METRICS[st.metric]} за ${PERIODS[st.period]}`;
  const rows = [...sky].sort((a, b) => val(b, st.metric) - val(a, st.metric)).filter((a) => val(a, st.metric) > 0).slice(0, 10);
  if (!rows.length) { $("prod-hits").innerHTML = emptyRow(6, "Нет продаж за период"); return; }
  $("prod-hits").innerHTML = `<thead><tr><th>Артикул</th><th>Заказов</th><th>Кг</th><th>Выручка, ₽</th><th>Остаток, кг</th><th>Хватит, дн</th></tr></thead><tbody>` +
    rows.map((a, i) => `<tr><td><span class="rank">${i + 1}</span>${esc(a.article)}${i === 0 ? '<span class="ptag lead">лидер</span>' : ""}${reorder.has(a.article_key) ? '<span class="ptag">дозаказать</span>' : ""}</td>
      <td>${fmt(val(a, "orders"))}</td><td>${kgText(a[`kg_${st.period}`])}</td><td>${money(val(a, "rev"))}</td>
      <td>${kgText(a.stock_kg)}</td><td>${fmt(a.days_cover)}</td></tr>`).join("") + "</tbody>";
}

function renderDead() {
  const rows = (D.prod_articles || []).filter((a) => n(a.dead_kg) > 0).sort((a, b) => n(b.dead_kg) - n(a.dead_kg)).slice(0, 10);
  if (!rows.length) { $("prod-dead").innerHTML = emptyRow(4, "Залежавшегося товара нет"); return; }
  $("prod-dead").innerHTML = `<thead><tr><th>Артикул</th><th>Лежит, кг</th><th>Цветов</th><th>Последняя продажа</th></tr></thead><tbody>` +
    rows.map((a) => `<tr><td>${esc(a.article)}<span class="ptag muted-tag">${a.brand === "SKY WOOL" ? "SKY WOOL" : "стоковая"}</span></td>
      <td>${kgText(a.dead_kg)}</td><td>${fmt(a.dead_colors)} из ${fmt(a.colors_in_stock)}</td><td>${day(a.last_sale)}</td></tr>`).join("") + "</tbody>";
}

export function renderProducts() {
  if (!D) return;
  $("prod-period").innerHTML = seg("data-prod-period", PERIODS, st.period);
  $("prod-brand").innerHTML = seg("data-prod-brand", { all: "Все", "SKY WOOL": "SKY WOOL", "Стоковая": "Стоковая" }, st.brand);

  const items = itemsByArticle();
  const reorder = reorderSet();
  const sky = (D.prod_articles || []).filter((a) => a.brand === "SKY WOOL");
  renderTiles(sky);
  renderReorder(items);
  renderHits(sky, reorder);
  renderDead();
  renderMatrix(items, reorder);
}

// full matrix: article -> colors, for details
function renderMatrix(items, reorder) {
  const margin = marginInfo();
  const L = leader();
  const q = st.q.trim().toLowerCase();
  const inBrand = (D.prod_articles || []).filter((a) => st.brand === "all" || a.brand === st.brand);
  const classes = abc(inBrand);
  const rows = inBrand
    .filter((a) => !q || a.article.toLowerCase().includes(q) || (items.get(a.article_key) || []).some((i) => (i.color || "").toLowerCase().includes(q)))
    .sort((a, b) => (st.sort === "stock" ? (n(b.stock_kg) || 0) - (n(a.stock_kg) || 0) : val(b, st.sort) - val(a, st.sort)) || a.article.localeCompare(b.article, "ru"));

  const showMargin = !!margin;
  const costs = costInfo();
  // margin by Tatiana's cost for the chosen period: 1 − cost per kg × kg sold / revenue
  const costMargin = (a, c) => {
    const kg = n(a[`kg_${st.period}`]), rev = val(a, "rev");
    return c && kg > 0 && rev > 0 ? 1 - (n(c.cost_rub_kg) * kg) / rev : null;
  };
  const shown = st.all || q ? rows : rows.slice(0, SHOW);
  const head = `<thead><tr><th>Артикул</th><th>Цветов</th>
    <th>Заказов</th><th>Кг</th><th>Выручка, ₽</th><th>Остаток, кг</th><th title="Остаток / средние продажи в день за 90 дней">Хватит, дн</th><th>ABC</th>
    <th title="Себестоимость 1 кг последней партии по расчету Тани (таблица закупок)">Себес, ₽/кг</th>
    <th title="1 − себес последней партии × проданные кг / выручка за выбранный период">Маржа по себесу</th>
    ${showMargin ? `<th title="Маржа по отчету «Прибыльность» МоегоСклада">Маржа МС, ${MONTHS[Number(margin.month.slice(5, 7)) - 1].slice(0, 3)}</th>` : ""}</tr></thead>`;
  const body = shown.map((a) => {
    const open = st.open.has(a.article_key);
    const c = costs.get(a.article_key);
    const tags = [
      L && a.article_key === L.article_key ? '<span class="ptag lead">лидер</span>' : "",
      reorder.has(a.article_key) ? '<span class="ptag">дозаказать</span>' : "",
      n(a.dead_colors) > 0 && n(a.dead_colors) === n(a.colors_in_stock) ? '<span class="ptag muted-tag">не продается</span>' : "",
    ].join("");
    const about = [a.composition, a.meters_100g ? `${fmt(a.meters_100g)} м/100 г` : ""].filter(Boolean).join(" · ");
    let html = `<tr class="clickable prod-row" data-article="${esc(a.article_key)}" aria-expanded="${open}">
      <td class="wrap"><span class="chev" aria-hidden="true">${open ? "▾" : "▸"}</span> ${esc(a.article)}${tags}${about ? `<div class="muted small">${esc(about)}</div>` : ""}</td>
      <td>${fmt(a.colors)}</td>
      <td>${fmt(val(a, "orders"))}</td><td>${kgText(a[`kg_${st.period}`])}</td><td>${money(val(a, "rev"))}</td>
      <td>${kgText(a.stock_kg)}</td><td>${fmt(a.days_cover)}</td><td>${classes.get(a.article_key) || ""}</td>
      <td title="${c ? `${esc(c.order_no)}${c.delivery_no ? `, поставка ${esc(c.delivery_no)}` : ""}` : ""}">${c ? nf.format(Math.round(n(c.cost_rub_kg))) : "—"}</td>
      <td>${pct(costMargin(a, c))}</td>
      ${showMargin ? `<td>${pct(marginOf(margin.by.get(a.article_key)))}</td>` : ""}</tr>`;
    if (open) {
      const colors = [...(items.get(a.article_key) || [])].sort((x, y) => val(y, "rev") - val(x, "rev") || n(y.stock_qty) - n(x.stock_qty));
      html += colors.map((c) => {
        const note = n(c.stock_qty) <= 0 ? " · нет в наличии" : c.is_dead ? " · не продается" : "";
        return `<tr class="sub-row"><td>${esc(c.color || "без цвета")}<span class="muted">${note}</span></td><td></td>
          <td>${fmt(val(c, "orders"))}</td><td>${kgText(c[`kg_${st.period}`])}</td><td>${money(val(c, "rev"))}</td>
          <td title="${fmt(c.stock_qty)} ${esc(c.uom || "")}">${kgText(c.stock_kg)}</td><td>${fmt(c.days_cover)}</td><td></td><td></td><td></td>${showMargin ? "<td></td>" : ""}</tr>`;
      }).join("");
    }
    return html;
  }).join("");
  $("prod-table").innerHTML = head + `<tbody>${body || `<tr><td colspan="11" class="muted">Ничего не нашлось</td></tr>`}</tbody>`;
  $("prod-count").textContent = `${nf.format(rows.length)} артикулов${shown.length < rows.length ? `, показаны первые ${shown.length}` : ""}. Щелчок по артикулу раскрывает цвета`;
  $("prod-all").hidden = !!q || rows.length <= SHOW;
  $("prod-all").textContent = st.all ? `Показать первые ${SHOW}` : "Показать все";
}

// -------------------------------------------------------------- «Закупки»
const OPEN = new Set(["заказан", "оплачен", "в пути"]);

export function renderPurchases() {
  if (!D) return;
  const batches = D.purchase_batches || [];
  const arts = new Map((D.prod_articles || []).map((a) => [a.article_key, a]));
  const L = leader("orders", 30);
  const today = new Date().toISOString().slice(0, 10);
  const thisMonth = today.slice(0, 7);

  // filters
  const suppliers = [...new Set(batches.map((b) => b.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ru"));
  $("pur-status").innerHTML = seg("data-pur-status", { all: "Все", open: "Ждем приход", came: "Пришли" }, pst.status);
  $("pur-supplier").innerHTML = `<option value="">Все поставщики</option>` +
    suppliers.map((s) => `<option value="${esc(s)}"${s === pst.supplier ? " selected" : ""}>${esc(s)}</option>`).join("");

  // tiles over all batches
  const open = batches.filter((b) => b.is_open);
  const leads = batches.map((b) => n(b.lead_days)).filter((x) => x !== null).sort((a, b) => a - b);
  const median = leads.length ? leads[Math.floor(leads.length / 2)] : null;
  const reorderArts = new Set(batches.filter((b) => b.reorder).map((b) => b.article_key));
  $("pur-tiles").innerHTML = [
    ["Заказано и ждем", `${kgText(open.reduce((s, b) => s + (n(b.kg) || 0), 0))} кг`, `${nf.format(new Set(open.map((b) => b.order_no)).size)} заказов, ${nf.format(open.length)} артикулов`],
    ["Ждем в этом месяце", `${nf.format(open.filter((b) => (b.expected_date || "").startsWith(thisMonth)).length)}`, open.some((b) => !b.expected_date) ? `у ${nf.format(open.filter((b) => !b.expected_date).length)} нет даты прихода` : "артикулов"],
    ["Пора дозаказать", `${nf.format(reorderArts.size)}`, "артикулов: остатка не хватит до новой партии"],
    ["Срок поставки", median === null ? "—" : `${median} дн`, "медиана: от заказа до первого прихода"],
  ].map(([label, value, note]) => `<div class="tile card"><div class="label">${label}</div><div class="value">${value}</div><div class="delta muted small">${note}</div></div>`).join("");

  // group by article, newest batch first
  const key = (b) => `${b.order_date || "0000"}|${b.order_no}`;
  const groups = new Map();
  for (const b of batches) {
    if (!groups.has(b.article_key)) groups.set(b.article_key, []);
    groups.get(b.article_key).push(b);
  }
  let list = [...groups.values()].map((g) => g.sort((a, b) => key(b).localeCompare(key(a))));
  list = list.filter((g) => {
    const last = g[0];
    if (pst.supplier && !g.some((b) => b.supplier === pst.supplier)) return false;
    if (pst.status === "open") return g.some((b) => b.is_open);
    if (pst.status === "came") return !last.is_open;
    return true;
  });
  // open orders first, then by the latest order
  list.sort((a, b) => Number(b[0].is_open) - Number(a[0].is_open) || key(b[0]).localeCompare(key(a[0])) || a[0].article.localeCompare(b[0].article, "ru"));

  // 7 columns: supplier sits under the article, the expected date under the status,
  // the received kg under the ordered kg, the delivery number under the order
  const head = `<thead><tr><th>Артикул</th><th>Партия</th><th>Кг</th><th>Статус</th>
    <th title="Цена в валюте × средний курс оплаты + логистика на кг, из таблицы закупок">Себес, ₽/кг</th>
    <th title="Оценка: из остатка вычитаем более новые партии">Продано</th><th>Остаток, кг</th></tr></thead>`;
  // carrier's delivery number under the order; «без номера (Китай 13.05)» is shortened, full text on hover
  const delivery = (b) => {
    const d = b.delivery_no || "";
    if (!d) return "";
    const short = d.startsWith("без номера") ? "без номера" : d;
    return `<div class="muted small" title="Поставка: ${esc(d)}">поставка ${esc(short)}</div>`;
  };
  const received = (b) => {
    if (b.received_kg == null) return "";
    const src = b.received_src === "moysklad" ? `оприходования МоегоСклада ${day(b.first_arrival)}–${day(b.last_arrival)}` : "из таблицы закупок";
    return `<div class="muted small" title="${src}">пришло ${kgText(b.received_kg)}${b.received_src === "moysklad" ? " (МС)" : ""}</div>`;
  };
  const batchCells = (b) => `<td>${esc(b.order_no)} · ${day(b.order_date)}${delivery(b)}</td>
      <td>${kgText(b.kg)} <span class="muted small">/ ${fmt(b.colors)} цв.</span>${received(b)}</td>
      <td>${esc(b.status || "—")}${b.is_open ? `<div class="muted small">ждем ${b.expected_date ? day(b.expected_date) : "— дата не указана"}</div>` : ""}</td>
      <td>${b.cost_rub_kg == null ? "—" : nf.format(Math.round(n(b.cost_rub_kg)))}</td>
      <td>${pct(b.sold_pct)}</td>`;
  const body = list.map((g) => {
    const last = g[0];
    const a = arts.get(last.article_key);
    const isOpen = pst.open.has(last.article_key);
    const tags = [
      L && L.article_key === last.article_key ? '<span class="ptag lead">лидер</span>' : "",
      last.reorder ? '<span class="ptag">дозаказать</span>' : "",
      // a new article is not in MoySklad until it arrives: flag only batches that already came
      !last.in_ms && !last.is_open ? '<span class="ptag muted-tag">нет в МоемСкладе</span>' : "",
    ].join("");
    const sub = [last.supplier, g.length > 1 ? `${g.length} ${g.length < 5 ? "партии" : "партий"}` : ""].filter(Boolean).join(" · ");
    let html = `<tr class="${g.length > 1 ? "clickable " : ""}pur-row" data-article="${esc(last.article_key)}" aria-expanded="${isOpen}">
      <td class="wrap">${g.length > 1 ? `<span class="chev" aria-hidden="true">${isOpen ? "▾" : "▸"}</span> ` : '<span class="chev-pad"></span>'}${esc(last.article)}${tags}${sub ? `<div class="muted small">${esc(sub)}</div>` : ""}</td>
      ${batchCells(last)}<td>${kgText(a?.stock_kg)}</td></tr>`;
    if (isOpen) {
      html += g.slice(1).map((b) => `<tr class="sub-row"><td class="muted small">${esc(b.supplier || "")}</td>${batchCells(b)}<td></td></tr>`).join("");
    }
    return html;
  }).join("");
  $("pur-table").innerHTML = head + `<tbody>${body || `<tr><td colspan="7" class="muted">Ничего не нашлось</td></tr>`}</tbody>`;
  $("pur-count").textContent = `${nf.format(list.length)} артикулов, ${nf.format(list.reduce((s, g) => s + g.length, 0))} партий`;
}

// ----------------------------------------------------------------- init
export function initProducts(data) {
  D = data;
  if (!D?.prod_articles) return;
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-prod-period],[data-prod-brand],[data-prod-metric],[data-pur-status],.prod-row,.pur-row.clickable,#prod-all,[data-prod-sort]");
    if (!t) return;
    if (t.dataset.prodPeriod) st.period = Number(t.dataset.prodPeriod);
    else if (t.dataset.prodBrand) { st.brand = t.dataset.prodBrand; st.open.clear(); }
    else if (t.dataset.prodMetric) st.metric = t.dataset.prodMetric;
    else if (t.dataset.prodSort) st.sort = t.dataset.prodSort;
    else if (t.id === "prod-all") st.all = !st.all;
    else if (t.dataset.purStatus) { pst.status = t.dataset.purStatus; return renderPurchases(); }
    else if (t.classList.contains("pur-row")) {
      const k = t.dataset.article;
      pst.open.has(k) ? pst.open.delete(k) : pst.open.add(k);
      return renderPurchases();
    } else if (t.classList.contains("prod-row")) {
      const k = t.dataset.article;
      st.open.has(k) ? st.open.delete(k) : st.open.add(k);
    }
    renderProducts();
  });
  $("prod-search").addEventListener("input", (e) => { st.q = e.target.value; renderProducts(); });
  $("prod-sort").addEventListener("change", (e) => { st.sort = e.target.value; renderProducts(); });
  $("pur-supplier").addEventListener("change", (e) => { pst.supplier = e.target.value; renderPurchases(); });
  renderProducts();
  renderPurchases();
}
