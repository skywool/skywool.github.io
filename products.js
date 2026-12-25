// Tab «Товары»: sub-tabs «Товары», «Закупки», «Конкуренты» (Tatiana's assortment BI, version 2).
// Shows ready mart rows: mart.prod_articles / prod_items / purchase_batches / composition_clusters /
// competitor_offers. Only sums, filters and sorting happen here; definitions live in
// sql/mart/034_products.sql and sql/mart/036_assortment.sql.

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const fmt = (v) => (n(v) === null ? "—" : nf.format(n(v)));
const kgText = (v) => (n(v) === null ? "—" : n(v) < 10 && n(v) > 0 ? nf1.format(n(v)) : nf.format(n(v)));
const rub = (v) => (n(v) === null ? "—" : nf.format(Math.round(n(v))));
function money(v) {
  v = n(v) || 0;
  if (Math.abs(v) >= 1e6) return `${nf1.format(v / 1e6)} млн`;
  if (Math.abs(v) >= 1e3) return `${nf.format(v / 1e3)} тыс`;
  return nf.format(v);
}
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const MONTHS_FROM = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const day = (s) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(2, 4)}` : "—");
const today = () => new Date().toISOString().slice(0, 10);
const plural = (k, one, few, many) => {
  const a = Math.abs(k) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
};

// «за 3 дня»; 0 days: half the start batch was sold (preorders) on the arrival day
const halfText = (d) => (n(d) === 0 ? "в день прихода" : `${fmt(d)} ${plural(n(d), "день", "дня", "дней")}`);

const PERIODS = { 30: "30 дней", 90: "90 дней", 365: "год" };
const LOW_KG = 100;        // «осталось меньше 100 кг»
const REPEAT_MIN_KG = 30;  // a start batch smaller than this says nothing about demand
const REPEAT_TOP = 15;

let D = null;
const st = { mode: "new", brand: "SKY WOOL", period: 90, q: "", open: new Set() };
const pst = { status: "all", q: "", open: null };
const cst = { shop: "all" };

// ------------------------------------------------------------- helpers
function seg(attr, options, current) {
  return Object.entries(options).map(([k, label]) =>
    `<button type="button" role="radio" ${attr}="${esc(k)}" aria-checked="${String(k) === String(current)}">${esc(label)}</button>`).join("");
}
const emptyRow = (cols, text) => `<tbody><tr><td colspan="${cols}" class="muted">${text}</td></tr></tbody>`;

function itemsByArticle() {
  const map = new Map();
  for (const it of D.prod_items || []) {
    if (!map.has(it.article_key)) map.set(it.article_key, []);
    map.get(it.article_key).push(it);
  }
  return map;
}

// open (ordered, not arrived) kg and the nearest expected arrival per article
function openByArticle() {
  const map = new Map();
  for (const b of D.purchase_batches || []) {
    if (!b.is_open) continue;
    const cur = map.get(b.article_key) || { kg: 0, eta: null, src: null };
    cur.kg += n(b.kg) || 0;
    if (b.eta && (!cur.eta || b.eta < cur.eta)) { cur.eta = b.eta; cur.src = b.eta_src; }
    map.set(b.article_key, cur);
  }
  return map;
}
const etaText = (eta, src) => (!eta || eta < today() ? "срок уточняется" : `${src === "sheet" ? "" : "примерно "}${day(eta)}`);

// free stock on «Основной склад», Wildberries in grey under it
const stockCell = (a) => `<td>${kgText(a.stock_kg)}${n(a.stock_wb_kg) > 0 ? `<div class="muted small" title="Остаток на складе Wildberries, на сайте его нет">WB ${kgText(a.stock_wb_kg)}</div>` : ""}</td>`;
const waitCell = (o) => `<td>${o ? `${kgText(o.kg)} кг<div class="muted small">${etaText(o.eta, o.src)}</div>` : "—"}</td>`;

function articleCell(a, rank, tags) {
  const about = [a.composition, a.meters_100g ? `${fmt(a.meters_100g)} м/100 г` : ""].filter(Boolean).join(" · ");
  const open = st.open.has(a.article_key);
  return `<td class="wrap">${rank}<span class="chev" aria-hidden="true">${open ? "▾" : "▸"}</span> ${esc(a.article)}${tags}${about ? `<div class="muted small">${esc(about)}</div>` : ""}</td>`;
}

// color rows under an opened article
function colorRows(a, items, cols) {
  if (!st.open.has(a.article_key)) return "";
  const k = (c) => n(c[`kg_${st.period}`]) || 0;
  const list = [...(items.get(a.article_key) || [])].filter((c) => n(c.stock_kg) > 0 || k(c) > 0)
    .sort((x, y) => k(y) - k(x) || (n(y.stock_kg) || 0) - (n(x.stock_kg) || 0));
  if (!list.length) return `<tr class="sub-row"><td colspan="${cols}">Нет цветов в наличии и продаж за ${PERIODS[st.period]}</td></tr>`;
  return `<tr class="sub-row sub-head"><td>Цвет</td><td>Остаток, кг</td><td>Продано за ${PERIODS[st.period]}, кг</td>${"<td></td>".repeat(cols - 3)}</tr>` +
    list.map((c) => `<tr class="sub-row"><td>${esc(c.color || "без цвета")}${n(c.stock_kg) <= 0 ? '<span class="muted"> · нет в наличии</span>' : ""}</td>
      <td>${kgText(c.stock_kg)}${n(c.stock_wb_kg) > 0 ? ` <span class="muted small">WB ${kgText(c.stock_wb_kg)}</span>` : ""}</td>
      <td>${kgText(c[`kg_${st.period}`])}</td>${"<td></td>".repeat(cols - 3)}</tr>`).join("");
}

function matches(a, items) {
  const q = st.q.trim().toLowerCase();
  if (!q) return true;
  return [a.article, a.composition, a.cluster].some((x) => (x || "").toLowerCase().includes(q)) ||
    (items.get(a.article_key) || []).some((i) => (i.color || "").toLowerCase().includes(q));
}

// ------------------------------------------------------------ the 5 lists
function lists() {
  const arts = (D.prod_articles || []).filter((a) => a.brand === st.brand);
  const kgP = (a) => n(a[`kg_${st.period}`]) || 0;
  return {
    new: arts.filter((a) => a.is_new && n(a.stock_kg) > 0)
      .sort((a, b) => (b.first_arrival || "").localeCompare(a.first_arrival || "")),
    low: arts.filter((a) => n(a.stock_kg) > 0 && n(a.stock_kg) < LOW_KG && n(a.kg_90) > 0)
      .sort((a, b) => (n(a.days_cover) ?? 1e9) - (n(b.days_cover) ?? 1e9)),
    hits: arts.filter((a) => kgP(a) > 0).sort((a, b) => kgP(b) - kgP(a)).slice(0, 15),
    repeat: arts.filter((a) => a.days_to_half !== null && n(a.start_kg) >= REPEAT_MIN_KG)
      .sort((a, b) => n(a.days_to_half) - n(b.days_to_half) || (n(b.sold_since_start_kg) || 0) - (n(a.sold_since_start_kg) || 0)).slice(0, REPEAT_TOP),
  };
}

function renderModes(L) {
  const sum = (list, f) => list.reduce((s, a) => s + (n(f(a)) || 0), 0);
  const cl = D.composition_clusters || [];
  const gaps = cl.filter((c) => c.is_gap).length;
  const top = L.hits[0], rep = L.repeat[0];
  const cards = [
    ["new", "Новинки в продаже", `${L.new.length}`, `${plural(L.new.length, "артикул", "артикула", "артикулов")}, ${kgText(sum(L.new, (a) => a.stock_kg))} кг на складе`],
    ["low", `Осталось < ${LOW_KG} кг`, `${L.low.length}`, plural(L.low.length, "артикул еще продается", "артикула еще продаются", "артикулов еще продаются")],
    ["hits", "Хиты", top ? esc(top.article) : "—", top ? `${kgText(top[`kg_${st.period}`])} кг за ${PERIODS[st.period]}` : `нет продаж за ${PERIODS[st.period]}`],
    ["repeat", "Точно повторить", rep ? esc(rep.article) : "—", rep ? `половина партии ушла ${n(rep.days_to_half) === 0 ? "" : "за "}${halfText(rep.days_to_half)}` : "нет данных"],
    ["clusters", "Кластеры составов", `${cl.filter((c) => n(c.articles_in_stock) > 0).length} из ${cl.length}`, gaps ? `${gaps} ${plural(gaps, "состав есть", "состава есть", "составов есть")} только у конкурентов` : "составов в наличии"],
  ];
  $("prod-modes").innerHTML = cards.map(([k, label, value, note]) =>
    `<button type="button" class="mode card" data-prod-mode="${k}" aria-pressed="${st.mode === k}">
      <span class="label">${label}</span><span class="value">${value}</span><span class="muted small">${note}</span></button>`).join("");
}

const HEADS = {
  new: { title: "Новинки в продаже", sub: "Первый приход за последние 90 дней и есть свободный остаток. Сначала самые свежие" },
  low: { title: `Осталось меньше ${LOW_KG} кг`, sub: "Свободный остаток меньше 100 кг, а продажи за 90 дней были. Сначала то, что кончится раньше" },
  hits: { title: "Хиты", sub: "Больше всего проданных кг за период, топ-15" },
  repeat: { title: "Точно повторить", sub: "Быстрее всех продали половину стартовой партии. Старт: первый приход за последний год и все, что пришло за 30 дней после него" },
  clusters: { title: "Кластеры составов", sub: "Наш ассортимент SKY WOOL по составам из справочника «Составы». Остаток и продажи по нашим артикулам" },
};

function renderList(L, items, open) {
  const h = HEADS[st.mode];
  $("prod-list-title").textContent = h.title;
  $("prod-list-sub").textContent = h.sub + (st.mode === "clusters" && st.brand !== "SKY WOOL" ? ". Только SKY WOOL" : "");
  $("prod-period").style.display = st.mode === "hits" ? "" : "none"; // .seg display beats [hidden]
  $("prod-period").innerHTML = seg("data-prod-period", PERIODS, st.period);
  const t = $("prod-table");
  if (st.mode === "clusters") return renderClusters(t);

  const rows = L[st.mode].filter((a) => matches(a, items));
  const cfg = {
    new: {
      head: ["Артикул", "Первый приход", "Остаток, кг", "Продано с прихода, кг", "Продано, % старта"],
      cells: (a) => `<td>${day(a.first_arrival)}</td>${stockCell(a)}<td>${kgText(a.sold_since_start_kg)}</td>
        <td>${n(a.start_kg) > 0 ? `${nf.format(Math.min(999, ((n(a.sold_since_start_kg) || 0) / n(a.start_kg)) * 100))}%` : "—"}</td>`,
    },
    low: {
      head: ["Артикул", "Остаток, кг", "Продано за 90 дн, кг", "Хватит, дн", "Ждем приход"],
      cells: (a) => `${stockCell(a)}<td>${kgText(a.kg_90)}</td><td><b class="strong">${fmt(a.days_cover)}</b></td>${waitCell(open.get(a.article_key))}`,
    },
    hits: {
      head: ["Артикул", `Продано за ${PERIODS[st.period]}, кг`, "Заказов", "Выручка, ₽", "Остаток, кг", "Ждем приход"],
      cells: (a) => `<td><b class="strong">${kgText(a[`kg_${st.period}`])}</b></td><td>${fmt(a[`orders_${st.period}`])}</td>
        <td>${money(a[`rev_${st.period}`])}</td>${stockCell(a)}${waitCell(open.get(a.article_key))}`,
    },
    repeat: {
      head: ["Артикул", "Старт", "Пришло на старте, кг", "Половина ушла за", "Продано с начала, кг", "Остаток, кг", "Ждем приход"],
      cells: (a) => `<td>${day(a.wave_start)}</td><td>${kgText(a.start_kg)}</td>
        <td><b class="strong">${halfText(a.days_to_half)}</b></td>
        <td>${kgText(a.sold_since_start_kg)}</td>${stockCell(a)}${waitCell(open.get(a.article_key))}`,
    },
  }[st.mode];
  const cols = cfg.head.length;
  const head = `<thead><tr>${cfg.head.map((x) => `<th>${x}</th>`).join("")}</tr></thead>`;
  if (!rows.length) { t.innerHTML = head + emptyRow(cols, st.q ? "Ничего не нашлось" : "Сейчас здесь пусто"); return; }
  t.innerHTML = head + "<tbody>" + rows.map((a, i) => {
    const tags = [
      st.mode !== "new" && a.is_new ? '<span class="ptag">новинка</span>' : "",
      st.mode !== "low" && n(a.stock_kg) > 0 && n(a.stock_kg) < LOW_KG ? `<span class="ptag lead">меньше ${LOW_KG} кг</span>` : "",
      n(a.stock_kg) <= 0 ? '<span class="ptag muted-tag">нет в наличии</span>' : "",
    ].join("");
    const rank = st.mode === "hits" || st.mode === "repeat" ? `<span class="rank">${i + 1}</span>` : "";
    return `<tr class="clickable prod-row" data-article="${esc(a.article_key)}" aria-expanded="${st.open.has(a.article_key)}">
      ${articleCell(a, rank, tags)}${cfg.cells(a)}</tr>` + colorRows(a, items, cols);
  }).join("") + "</tbody>";
}

function renderClusters(t) {
  const q = st.q.trim().toLowerCase();
  const rows = (D.composition_clusters || []).filter((c) => !q || [c.cluster, c.articles, c.season].some((x) => (x || "").toLowerCase().includes(q)));
  const head = `<thead><tr><th>Состав</th><th>Сезон</th><th>Наши артикулы в наличии</th><th>Остаток, кг</th><th>Продано за год, кг</th><th>У конкурентов</th></tr></thead>`;
  if (!rows.length) { t.innerHTML = head + emptyRow(6, "Ничего не нашлось"); return; }
  t.innerHTML = head + "<tbody>" + rows.map((c) => {
    const tag = c.is_gap ? '<span class="ptag lead">есть только у конкурентов</span>'
      : n(c.articles_in_stock) === 0 ? '<span class="ptag muted-tag">нет в ассортименте</span>' : "";
    return `<tr><td class="wrap"><b class="strong">${esc(c.cluster)}</b>${tag}</td><td>${esc(c.season || "—")}</td>
      <td class="wrap">${c.articles ? esc(c.articles) : '<span class="muted">—</span>'}</td>
      <td>${kgText(c.stock_kg)}</td><td>${kgText(c.kg_365)}</td>
      <td>${n(c.competitor_offers) > 0 ? `<a href="#products/competitors" class="link">${fmt(c.competitor_offers)} ${plural(n(c.competitor_offers), "предложение", "предложения", "предложений")}</a><div class="muted small">${esc(c.competitor_shops || "")}</div>` : "—"}</td></tr>`;
  }).join("") + "</tbody>";
}

export function renderProducts() {
  if (!D) return;
  $("prod-brand").innerHTML = seg("data-prod-brand", { "SKY WOOL": "SKY WOOL", "Стоковая": "Стоковая" }, st.brand);
  const L = lists();
  renderModes(L);
  renderList(L, itemsByArticle(), openByArticle());
}

// -------------------------------------------------------------- «Закупки»
// Status of one order line: exact when the goods came (MoySklad arrivals or the sheet),
// otherwise the expected date from the sheet, or an estimate by the supplier's usual lead time.
function lineStatus(b) {
  const got = n(b.received_kg), kg = n(b.kg);
  if (!b.is_open) {
    if (got !== null && kg && got < kg * 0.9) return { key: "came", text: "Получен частично", sub: `${kgText(got)} из ${kgText(kg)} кг` };
    return { key: "came", text: "Получен", sub: b.last_arrival ? day(b.last_arrival) : "" };
  }
  const label = b.status ? b.status[0].toUpperCase() + b.status.slice(1) : "Заказан";
  if (b.eta && b.eta >= today()) return { key: "way", text: label, sub: b.eta_src === "sheet" ? `приход ${day(b.eta)}` : `примерно ${day(b.eta)}` };
  return { key: "unknown", text: "Срок уточняется", sub: b.eta ? `ждали к ${day(b.eta)}` : "нет даты заказа" };
}

function deliveries() {
  const groups = new Map();
  for (const b of D.purchase_batches || []) {
    const k = b.delivery_no || "без номера";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(b);
  }
  return [...groups.entries()].map(([no, lines]) => {
    const keys = lines.map((b) => lineStatus(b).key);
    const open = lines.filter((b) => b.is_open);
    const etas = open.map((b) => b.eta).filter(Boolean).sort();
    const key = keys.includes("unknown") ? "unknown" : keys.includes("way") ? "way" : "came";
    const priced = lines.filter((b) => n(b.cost_rub_kg) !== null && n(b.kg) > 0);
    const kgPriced = priced.reduce((s, b) => s + n(b.kg), 0);
    return {
      no, lines, key,
      eta: etas.at(-1) || null,
      estimated: open.some((b) => b.eta_src === "estimate"),
      orderDate: lines.map((b) => b.order_date).filter(Boolean).sort()[0] || null,
      kg: lines.reduce((s, b) => s + (n(b.kg) || 0), 0),
      got: lines.reduce((s, b) => s + (n(b.received_kg) || 0), 0),
      cost: kgPriced ? priced.reduce((s, b) => s + n(b.cost_rub_kg) * n(b.kg), 0) / kgPriced : null,
      costPartial: priced.some(noLogistics),
    };
  }).sort((a, b) => (a.key === "came") - (b.key === "came") || (a.key === "came"
    ? (b.orderDate || "").localeCompare(a.orderDate || "") : (a.eta || "9").localeCompare(b.eta || "9")));
}

// Cost per kg; «*» means logistics is not in it yet (explained above the table)
const noLogistics = (b) => n(b.cost_rub_kg) !== null && !n(b.logistics_rub_kg);
const costText = (value, partial) => (value === null ? "—" : `${rub(value)}${partial ? '<span title="Без учета логистики">*</span>' : ""}`);

const STATUS = { came: ["Получена", "muted-tag"], way: ["В пути", ""], unknown: ["Срок уточняется", "lead"] };

function renderDeliveries() {
  const all = deliveries();
  if (pst.open === null) pst.open = new Set(all.filter((g) => g.key !== "came").map((g) => g.no));
  const q = pst.q.trim().toLowerCase();
  const list = all.filter((g) => (pst.status === "all" || (pst.status === "open" ? g.key !== "came" : g.key === "came")) &&
    (!q || g.no.toLowerCase().includes(q) || g.lines.some((b) => (b.article || "").toLowerCase().includes(q))));

  const way = all.filter((g) => g.key !== "came");
  const came = all.filter((g) => g.key === "came");
  const next = way.filter((g) => g.eta && g.eta >= today()).sort((a, b) => a.eta.localeCompare(b.eta))[0];
  $("pur-status").innerHTML = seg("data-pur-status", { all: "Все", open: "В пути", came: "Получены" }, pst.status);
  $("pur-tiles").innerHTML = [
    ["Поставок в пути", `${way.length}`, `ждем ${kgText(way.reduce((s, g) => s + g.kg - g.got, 0))} кг`],
    ["Ближайший приход", next ? day(next.eta) : "—", next ? `${esc(next.no)}${next.estimated ? ", примерно" : ""}` : "нет даты"],
    ["Получено с начала года", `${kgText(all.reduce((s, g) => s + g.got, 0))} кг`, `${came.length} ${plural(came.length, "поставка", "поставки", "поставок")}`],
  ].map(([label, value, note]) => `<div class="tile card"><div class="label">${label}</div><div class="value">${value}</div><div class="delta muted small">${note}</div></div>`).join("");

  const head = `<thead><tr><th>Поставка / артикул</th><th>Статус</th><th>Заказано, кг</th><th>Принято, кг</th>
    <th title="Цена товара в юанях за кг, из таблицы закупок">Товар, ¥/кг</th>
    <th title="Себестоимость минус логистика">Товар, ₽/кг</th><th>Логистика, ₽/кг</th>
    <th title="Цена в юанях × курс оплаты + логистика на кг. Со звездочкой: пока без логистики">Себес, ₽/кг</th></tr></thead>`;
  const body = list.map((g) => {
    const isOpen = pst.open.has(g.no);
    const [label, cls] = STATUS[g.key];
    const when = g.key === "came" ? "" : g.eta && g.eta >= today() ? `${g.estimated ? "примерно " : "приход "}${day(g.eta)}` : "";
    let html = `<tr class="clickable pur-row" data-delivery="${esc(g.no)}" aria-expanded="${isOpen}">
      <td class="wrap"><span class="chev" aria-hidden="true">${isOpen ? "▾" : "▸"}</span> <b class="strong">${esc(g.no)}</b>
        <div class="muted small">${g.lines.length} ${plural(g.lines.length, "позиция", "позиции", "позиций")}${g.orderDate ? ` · заказ ${day(g.orderDate)}` : ""}</div></td>
      <td><span class="ptag first ${cls}">${label}</span>${when ? `<div class="muted small">${when}</div>` : ""}</td>
      <td>${kgText(g.kg)}</td><td>${g.got ? kgText(g.got) : "—"}</td><td></td><td></td><td></td>
      <td title="Средняя по позициям, взвешенная по кг">${costText(g.cost, g.costPartial)}</td></tr>`;
    if (isOpen) {
      html += g.lines.slice().sort((a, b) => (a.article || "").localeCompare(b.article || "", "ru")).map((b) => {
        const ls = lineStatus(b);
        const goods = n(b.cost_rub_kg) !== null ? n(b.cost_rub_kg) - (n(b.logistics_rub_kg) || 0) : null;
        return `<tr class="sub-row"><td class="wrap">${esc(b.article)}<div class="muted small">${esc([b.supplier, b.order_date ? `заказ ${day(b.order_date)}` : ""].filter(Boolean).join(" · "))}</div></td>
          <td>${esc(ls.text)}${ls.sub ? `<div class="muted small">${esc(ls.sub)}</div>` : ""}</td>
          <td>${kgText(b.kg)}</td><td>${b.received_kg == null ? "—" : kgText(b.received_kg)}</td>
          <td>${b.price_cny_kg == null ? "—" : nf1.format(n(b.price_cny_kg))}</td><td>${rub(goods)}</td>
          <td>${rub(b.logistics_rub_kg)}</td><td>${costText(n(b.cost_rub_kg), noLogistics(b))}</td></tr>`;
      }).join("");
    }
    return html;
  }).join("");
  $("pur-table").innerHTML = head + `<tbody>${body || '<tr><td colspan="8" class="muted">Ничего не нашлось</td></tr>'}</tbody>`;
  $("pur-count").textContent = `${list.length} ${plural(list.length, "поставка", "поставки", "поставок")}, ${list.reduce((s, g) => s + g.lines.length, 0)} позиций. Щелчок по поставке раскрывает позиции`;
}

// What to buy for the season: last season's sales against stock and kg on the way
function renderSeason() {
  const m = new Date().getMonth() + 1;
  const ahead = (months) => {
    if (!months?.length) return null;
    for (let i = 0; i < 12; i++) if (months.includes(((m - 1 + i) % 12) + 1)) return i;
    return null;
  };
  const rows = (D.composition_clusters || []).map((c) => {
    const have = (n(c.stock_kg) || 0) + (n(c.open_kg) || 0);
    return { ...c, wait: ahead(c.buy_months), need: n(c.season_kg) !== null ? n(c.season_kg) - have : null };
  }).sort((a, b) => (a.wait ?? 99) - (b.wait ?? 99) || (b.need ?? -1e9) - (a.need ?? -1e9));
  const when = (c) => {
    if (c.wait === null) return '<span class="muted">круглый год</span>';
    if (c.wait === 0) return '<span class="ptag first lead">сейчас</span>';
    return `с ${MONTHS_FROM[(m - 1 + c.wait) % 12]}`;
  };
  const months = (list) => (list?.length ? list.map((x) => MONTHS[x - 1].slice(0, 3)).join(", ") : "—");
  $("pur-season").innerHTML = `<thead><tr><th>Состав</th><th>Когда закупать</th><th>Сезон продаж</th>
    <th title="Продажи наших артикулов этого состава в месяцы сезона за последний год">Продано в прошлый сезон, кг</th>
    <th>Остаток, кг</th><th>В пути, кг</th><th title="Продажи прошлого сезона минус остаток и то, что в пути">Не хватит к сезону, кг</th><th>У конкурентов</th></tr></thead><tbody>` +
    rows.map((c) => `<tr><td class="wrap"><b class="strong">${esc(c.cluster)}</b><div class="muted small">${esc(c.season || "")}${c.articles ? ` · ${esc(c.articles)}` : ""}</div></td>
      <td>${when(c)}</td><td>${months(c.sale_months)}</td><td>${kgText(c.season_kg)}</td><td>${kgText(c.stock_kg)}</td><td>${kgText(c.open_kg)}</td>
      <td>${c.need === null ? "—" : c.need > 0 ? `<b class="strong">${kgText(c.need)}</b>` : '<span class="muted">хватает</span>'}</td>
      <td>${n(c.competitor_offers) > 0 ? `<a href="#products/competitors" class="link">${fmt(c.competitor_offers)}</a>${c.is_gap ? '<span class="ptag lead">нет у нас</span>' : ""}` : "—"}</td></tr>`).join("") + "</tbody>";
}

// Cost calculator from the mockup: (goods + delivery + customs + carrier services) / kg
function renderCalc() {
  const v = (id) => Number(String($(id).value).replace(/\s/g, "").replace(",", ".")) || 0;
  const kg = v("calc-kg");
  const total = v("calc-goods") + v("calc-delivery") + v("calc-customs") + v("calc-dial");
  $("calc-result").innerHTML = kg > 0 && total > 0
    ? `<span class="value">${rub(total / kg)} ₽/кг</span><span class="muted small">итого ${money(total)} ₽ на ${kgText(kg)} кг</span>`
    : '<span class="muted small">Введите вес и суммы, чтобы увидеть себестоимость 1 кг</span>';
}

export function renderPurchases() {
  if (!D) return;
  renderDeliveries();
  renderSeason();
}

// ------------------------------------------------------------ «Конкуренты»
function renderCompetitors() {
  const offers = D.competitor_offers || [];
  // ours per cluster: average selling price per 100 g over the year, stock, articles in stock
  const ours = new Map();
  for (const a of D.prod_articles || []) {
    if (a.brand !== "SKY WOOL" || !a.cluster) continue;
    const o = ours.get(a.cluster) || { kg: 0, rev: 0, stock: 0, names: [] };
    o.kg += n(a.kg_365) || 0; o.rev += n(a.rev_365) || 0; o.stock += n(a.stock_kg) || 0;
    if (n(a.stock_kg) > 0) o.names.push(a.article);
    ours.set(a.cluster, o);
  }
  const link = (u) => (/^https?:\/\//i.test(u || "") ? ` · <a href="${esc(u)}" target="_blank" rel="noopener noreferrer" class="link">открыть</a>` : "");
  const shops = [...new Set(offers.map((o) => o.shop))].sort((a, b) => a.localeCompare(b, "ru"));

  const signals = offers.filter((o) => o.signal);
  $("comp-signals").innerHTML = signals.length ? `<thead><tr><th>Пряжа конкурента</th><th>Сигнал интереса</th><th>Состав</th><th>Цена, ₽/100 г</th>
      <th title="Средняя цена продажи наших артикулов этого состава за год">Наша цена, ₽/100 г</th><th>У нас в наличии</th></tr></thead><tbody>` +
    signals.map((o) => {
      const u = ours.get(o.cluster);
      const our = u && u.kg > 0 ? u.rev / u.kg / 10 : null;
      return `<tr><td class="wrap"><b class="strong">${esc(o.yarn)}</b><div class="muted small">${esc(o.shop)}${o.seen_on ? ` · ${day(o.seen_on)}` : ""}${link(o.link)}</div></td>
        <td class="wrap">${esc(o.signal)}</td>
        <td class="wrap">${esc(o.composition || "—")}${o.cluster ? `<div class="muted small">${esc(o.cluster)}</div>` : ""}</td>
        <td>${rub(o.price_100g)}</td><td>${rub(our)}</td>
        <td class="wrap">${u && u.names.length ? `${esc(u.names.slice(0, 4).join(", "))}${u.names.length > 4 ? ` и еще ${u.names.length - 4}` : ""}<div class="muted small">${kgText(u.stock)} кг</div>` : '<span class="ptag first lead">нет у нас</span>'}</td></tr>`;
    }).join("") + "</tbody>" : emptyRow(6, "Сигналов пока нет: они появятся, когда в листе «Конкуренты» заполнят колонку «Сигнал интереса»");

  $("comp-shop").innerHTML = seg("data-comp-shop", Object.fromEntries([["all", "Все магазины"], ...shops.map((s) => [s, s])]), cst.shop);
  const list = offers.filter((o) => cst.shop === "all" || o.shop === cst.shop);
  $("comp-table").innerHTML = `<thead><tr><th>Пряжа</th><th>Состав</th><th>Метраж, м/100 г</th><th>Цена, ₽/100 г</th><th>Предложение</th><th>Комментарий</th></tr></thead><tbody>` +
    (list.map((o) => `<tr><td class="wrap"><b class="strong">${esc(o.yarn)}</b><div class="muted small">${esc(o.shop)}${o.seen_on ? ` · ${day(o.seen_on)}` : ""}${link(o.link)}</div></td>
      <td class="wrap">${esc(o.composition || "—")}${o.cluster ? `<div class="muted small">${esc(o.cluster)}</div>` : ""}</td>
      <td>${fmt(o.meters_100g)}</td><td>${rub(o.price_100g)}</td><td class="wrap">${esc(o.offer || "—")}</td><td class="wrap muted small">${esc(o.comment || "")}</td></tr>`).join("") ||
      '<tr><td colspan="6" class="muted">Нет предложений</td></tr>') + "</tbody>";
  $("comp-count").textContent = `${list.length} ${plural(list.length, "предложение", "предложения", "предложений")} из листа «Конкуренты» таблицы закупок`;
}

// ----------------------------------------------------------------- init
export function initProducts(data) {
  D = data;
  if (!D?.prod_articles) return;
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-prod-mode],[data-prod-period],[data-prod-brand],[data-pur-status],[data-comp-shop],.prod-row,.pur-row");
    if (!t) return;
    if (t.dataset.prodMode) { st.mode = t.dataset.prodMode; st.open.clear(); }
    else if (t.dataset.prodPeriod) st.period = Number(t.dataset.prodPeriod);
    else if (t.dataset.prodBrand) { st.brand = t.dataset.prodBrand; st.open.clear(); }
    else if (t.dataset.purStatus) { pst.status = t.dataset.purStatus; return renderDeliveries(); }
    else if (t.dataset.compShop) { cst.shop = t.dataset.compShop; return renderCompetitors(); }
    else if (t.classList.contains("pur-row")) {
      const k = t.dataset.delivery;
      pst.open.has(k) ? pst.open.delete(k) : pst.open.add(k);
      return renderDeliveries();
    } else if (t.classList.contains("prod-row")) {
      const k = t.dataset.article;
      st.open.has(k) ? st.open.delete(k) : st.open.add(k);
    }
    renderProducts();
  });
  $("prod-search").addEventListener("input", (e) => { st.q = e.target.value; renderProducts(); });
  $("pur-search").addEventListener("input", (e) => { pst.q = e.target.value; renderDeliveries(); });
  for (const id of ["calc-kg", "calc-goods", "calc-delivery", "calc-customs", "calc-dial"]) $(id).addEventListener("input", renderCalc);
  renderProducts();
  renderPurchases();
  renderCalc();
  renderCompetitors();
}
