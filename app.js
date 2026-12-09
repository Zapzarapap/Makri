'use strict';

/* ---------- Grundlagen ---------- */
const KEY = 'makri.v1';
const NUT = ['kcal', 'protein', 'carbs', 'sugar', 'fat'];
const LABEL = { kcal: 'Kalorien', protein: 'Eiweiß', carbs: 'Kohlenhydrate', sugar: 'Zucker', fat: 'Fett' };
const UNIT_SUGGESTIONS = ['g', 'ml', 'Stück', 'EL', 'TL', 'Scheibe', 'Portion', 'Becher', 'Packung'];

const $ = s => document.querySelector(s);
const view = $('#view');

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const num = v => Number(String(v ?? '').replace(',', '.')) || 0;
const fmt = (v, d = 0) => Number(v || 0).toLocaleString('de-DE', { maximumFractionDigits: d });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const parseIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseIso(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const nowTime = () => new Date().toTimeString().slice(0, 5);
const deDate = s => parseIso(s).toLocaleDateString('de-DE');
const byName = (a, b) => a.name.localeCompare(b.name, 'de');

/* ---------- Speicher ---------- */
let db = load();

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && d.foods) return d;
  } catch (e) { /* leer */ }
  return { foods: [], dishes: [], days: {}, goals: [] };
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch (e) {
    alert('Speichern fehlgeschlagen (Speicher voll?). Bitte jetzt exportieren.');
  }
}

/* ---------- UI-Zustand ---------- */
let tab = 'today';
let cur = today();            // gewählter Tag
let picker = null;            // {kind:'food'|'dish', q, time}
let manageSec = 'food';       // food | dish | goal | data
let editFood = null;          // Lebensmittel im Bearbeitungsmodus
let draftDish = null;         // Gericht im Bearbeitungsmodus
let ingQuery = '';            // Suchbegriff für Zutaten im Gericht
let statState = { preset: 30, from: null, to: null };

/* ---------- Einheiten und Umrechnung ----------
   Ein Lebensmittel hat eine Bezugsmenge, z. B. 100 g, 1 Stück oder 1 EL.
   Optional: Gewicht einer Einheit (z. B. 1 Stück = 25 g, 1 EL = 13 g).
   Dann kann man auch in g oder ml eintragen. */
function unitsFor(f) {
  const u = [f.unit];
  if (f.weight && f.weightUnit && f.weightUnit !== f.unit) u.push(f.weightUnit);
  return u;
}

// Anteil der Bezugsmenge, der zu einer Eingabe gehört
function factorFor(f, amount, unit) {
  const per = f.refAmount || 1;
  if (f.weight && unit && unit !== f.unit && unit === f.weightUnit) {
    return amount / (f.weight * per);
  }
  return amount / per;
}

function nutrFor(f, amount, unit) {
  const k = factorFor(f, amount, unit);
  const o = {};
  NUT.forEach(n => o[n] = (f[n] || 0) * k);
  return o;
}

function foodById(id) { return db.foods.find(f => f.id === id); }

function unitOptionsHtml(f, selected) {
  return unitsFor(f).map(u => `<option value="${esc(u)}"${u === selected ? ' selected' : ''}>${esc(u)}</option>`).join('');
}

function foodInfo(f) {
  const w = f.weight ? ` (1 ${esc(f.unit)} ≈ ${fmt(f.weight, 1)} ${esc(f.weightUnit)})` : '';
  return `${fmt(f.refAmount, 2)} ${esc(f.unit)}${w}`;
}

/* ---------- Berechnungen ---------- */
function sumEntries(list) {
  const t = { kcal: 0, protein: 0, carbs: 0, sugar: 0, fat: 0 };
  list.forEach(e => NUT.forEach(k => t[k] += e[k] || 0));
  return t;
}

// Gültiges Ziel für ein Datum: das jüngste Ziel mit from <= Datum
function goalFor(date) {
  let g = null;
  for (const x of db.goals) if (x.from <= date && (!g || x.from > g.from)) g = x;
  return g;
}

function dishTotals(d) {
  const total = { kcal: 0, protein: 0, carbs: 0, sugar: 0, fat: 0 };
  let missing = 0;
  d.ingredients.forEach(i => {
    const f = foodById(i.foodId);
    if (!f) { missing++; return; }
    const n = nutrFor(f, i.amount, i.unit);
    NUT.forEach(k => total[k] += n[k]);
  });
  const perPortion = {};
  NUT.forEach(k => perPortion[k] = total[k] / (d.portions || 1));
  return { total, perPortion, missing };
}

/* Tageseinträge sind Snapshots: Nährwerte und Zutaten werden beim Eintragen eingefroren */
function makeFoodEntry(f, amount, unit, time) {
  return {
    id: uid(), time, kind: 'food', name: f.name, amount, unit,
    ...nutrFor(f, amount, unit),
    parts: [{ name: f.name, amount, unit }]
  };
}

function makeDishEntry(d, eaten, time) {
  const { total } = dishTotals(d);
  const s = eaten / (d.portions || 1);
  const e = {
    id: uid(), time, kind: 'dish', name: d.name, amount: eaten,
    unit: eaten === 1 ? 'Portion' : 'Portionen',
    parts: d.ingredients.map(i => {
      const f = foodById(i.foodId);
      return { name: f ? f.name : '(gelöscht)', amount: i.amount * s, unit: i.unit };
    })
  };
  NUT.forEach(k => e[k] = total[k] * s);
  return e;
}

function addEntry(entry) {
  (db.days[cur] ||= []).push(entry);
  save();
}

// Uhrzeit wird automatisch beim Hinzufügen gesetzt
function pickerTime() { return nowTime(); }

/* ---------- Ansicht: Eintragen ---------- */
function renderToday() {
  const day = db.days[cur] || [];
  const sorted = [...day].sort((a, b) => a.time.localeCompare(b.time));
  const tot = sumEntries(day);
  const goal = goalFor(cur);
  const isToday = cur === today();

  view.innerHTML = `
  <section class="card">
    <div class="datebar">
      <button class="btn sm" data-act="prev" aria-label="Tag zurück">◀</button>
      <input type="date" id="dateInput" value="${cur}">
      <button class="btn sm" data-act="next" aria-label="Tag vor">▶</button>
    </div>
    <div class="row between">
      <span class="badge ${day.length ? 'ok' : 'off'}">${day.length ? 'erfasst' : 'nicht erfasst'}</span>
      ${isToday ? '' : '<button class="btn sm ghost" data-act="today">heute</button>'}
    </div>
  </section>

  <section class="card">
    <h2>Fortschritt</h2>
    ${goal
      ? NUT.map(k => bar(k, tot[k], goal[k])).join('')
      : '<p class="muted">Noch keine Ziele. Lege sie unter Verwalten an.</p>'}
  </section>

  <section class="card">
    <div class="row">
      <button class="btn primary grow" data-act="pick" data-kind="food">+ Lebensmittel</button>
      <button class="btn primary grow" data-act="pick" data-kind="dish">+ Gericht</button>
    </div>
    ${picker ? pickerHtml() : ''}
  </section>

  <section class="card">
    <h2>Einträge</h2>
    ${sorted.length ? sorted.map(entryHtml).join('') : '<p class="muted">Noch nichts eingetragen.</p>'}
  </section>`;
}

function bar(k, val, goal) {
  const unit = k === 'kcal' ? ' kcal' : ' g';
  if (!goal) {
    return `<div class="bar"><div class="bar-l"><span>${LABEL[k]}</span><span>${fmt(val)}${unit} · kein Ziel</span></div></div>`;
  }
  const pct = Math.round(val / goal * 100);
  return `<div class="bar">
    <div class="bar-l"><span>${LABEL[k]}</span><span>${fmt(val)} / ${fmt(goal)}${unit} · ${pct}%</span></div>
    <div class="bar-t"><div class="bar-f${pct > 100 ? ' over' : ''}" style="width:${Math.min(pct, 100)}%"></div></div>
  </div>`;
}

function pickerHtml() {
  return `<div class="picker">
    <div class="row between">
      <b>${picker.kind === 'food' ? 'Lebensmittel' : 'Gericht'} wählen</b>
      <button class="btn sm ghost" data-act="closePick">Schließen</button>
    </div>
    <input type="search" id="pickQ" placeholder="suchen …" value="${esc(picker.q)}">
    <div id="pickList">${pickList()}</div>
  </div>`;
}

function pickList() {
  const q = (picker.q || '').toLowerCase();
  if (picker.kind === 'food') {
    const list = db.foods.filter(f => f.name.toLowerCase().includes(q)).sort(byName);
    if (!list.length) return '<p class="muted">Keine Lebensmittel. Lege sie unter Verwalten an.</p>';
    return list.map(f => `<div class="item">
      <div class="grow"><b>${esc(f.name)}</b><small>${foodInfo(f)} · ${fmt(f.kcal)} kcal</small></div>
      <input class="num" inputmode="decimal" id="amt-${f.id}" value="${f.refAmount}">
      <select class="unit" id="unit-${f.id}">${unitOptionsHtml(f, f.unit)}</select>
      <button class="btn sm primary" data-act="addFoodEntry" data-id="${f.id}">+</button>
    </div>`).join('');
  }
  const list = db.dishes.filter(d => d.name.toLowerCase().includes(q)).sort(byName);
  if (!list.length) return '<p class="muted">Keine Gerichte. Lege sie unter Verwalten an.</p>';
  return list.map(d => {
    const p = dishTotals(d).perPortion;
    return `<div class="item">
      <div class="grow"><b>${esc(d.name)}</b><small>1 Portion · ${fmt(p.kcal)} kcal · E ${fmt(p.protein, 1)} · KH ${fmt(p.carbs, 1)}</small></div>
      <button class="btn sm primary" data-act="addDishEntry" data-id="${d.id}">+ 1 Portion</button>
    </div>`;
  }).join('');
}

function entryHtml(e) {
  return `<div class="item">
    <div class="time">${esc(e.time)}</div>
    <div class="grow"><b>${esc(e.name)}</b>
      <small>${fmt(e.amount, 2)} ${esc(e.unit)} · ${fmt(e.kcal)} kcal · E ${fmt(e.protein, 1)} · KH ${fmt(e.carbs, 1)} · Zucker ${fmt(e.sugar, 1)} · F ${fmt(e.fat, 1)}</small>
    </div>
    <button class="btn sm danger" data-act="delEntry" data-id="${e.id}" aria-label="Eintrag löschen">✕</button>
  </div>`;
}

/* ---------- Ansicht: Verwalten ---------- */
const MANAGE_SECTIONS = [['food', 'Lebensmittel'], ['dish', 'Gerichte'], ['goal', 'Ziele'], ['data', 'Daten']];

function renderManage() {
  const seg = MANAGE_SECTIONS.map(([v, l]) =>
    `<button class="seg${manageSec === v ? ' on' : ''}" data-act="sec" data-v="${v}">${l}</button>`).join('');
  const body = {
    food: foodSection,
    dish: dishSection,
    goal: goalSection,
    data: dataSection
  }[manageSec]();
  view.innerHTML = `<nav class="segbar">${seg}</nav>${body}`;
}

function foodSection() {
  return `
  <section class="card">
    <h2>${editFood ? 'Lebensmittel bearbeiten' : 'Neues Lebensmittel'}</h2>
    ${foodForm()}
  </section>
  <section class="card">
    <h2>Alle Lebensmittel</h2>
    <input type="search" id="foodSearch" placeholder="suchen …">
    <div id="foodList">${foodList('')}</div>
  </section>`;
}

function dishSection() {
  return `
  <section class="card">
    <h2>${draftDish ? 'Gericht bearbeiten' : 'Neues Gericht'}</h2>
    ${dishForm()}
  </section>
  <section class="card">
    <h2>Alle Gerichte</h2>
    ${db.dishes.slice().sort(byName).map(dishRow).join('') || '<p class="muted">Noch keine Gerichte.</p>'}
  </section>`;
}

function goalSection() {
  return `
  <section class="card">
    <h2>Neues Ziel</h2>
    ${goalForm()}
  </section>
  <section class="card">
    <h2>Ziel-Verlauf</h2>
    ${goalsList()}
  </section>`;
}

function dataSection() {
  return `
  <section class="card">
    <h2>Tracking</h2>
    <p class="muted">Alle Tageseinträge, Ziele.</p>
    <div class="row">
      <button class="btn primary grow" data-act="exp" data-kind="tracking">Exportieren</button>
      <button class="btn grow" data-act="imp" data-kind="tracking">Importieren</button>
    </div>
  </section>
  <section class="card">
    <h2>Lebensmittel-Datenbank</h2>
    <p class="muted">Alle Lebensmittel und Gerichte.</p>
    <div class="row">
      <button class="btn primary grow" data-act="exp" data-kind="foods">Exportieren</button>
      <button class="btn grow" data-act="imp" data-kind="foods">Importieren</button>
    </div>
  </section>
  <input type="file" id="impTracking" accept="application/json,.json" class="vh">
  <input type="file" id="impFoods" accept="application/json,.json" class="vh">`;
}

function foodForm() {
  const f = editFood || { name: '', refAmount: 100, unit: 'g', weight: '', weightUnit: 'g', kcal: '', protein: '', carbs: '', sugar: '', fat: '' };
  const isMass = f.unit === 'g' || f.unit === 'ml';
  return `<form id="foodForm" class="form">
    <label>Name<input name="name" required value="${esc(f.name)}"></label>

    <div>
      <span class="lab">Bezugsmenge</span>
      <div class="row">
        <input name="refAmount" class="num" inputmode="decimal" value="${f.refAmount}" aria-label="Menge">
        <select id="foodUnit" name="unit" class="unit" aria-label="Einheit">${unitSelectOptions(f.unit)}</select>
      </div>
      <input id="unitCustom" name="unitCustom" class="custom-unit" placeholder="eigene Einheit, z. B. Löffel" value="${UNIT_SUGGESTIONS.includes(f.unit) ? '' : esc(f.unit)}" ${UNIT_SUGGESTIONS.includes(f.unit) ? 'hidden' : ''}>
      <p class="hint">Die Nährwerte unten gelten für diese Menge, z. B. 100 g oder 1 Stück.</p>
    </div>

    <div id="weightBox" ${isMass ? 'hidden' : ''}>
      <span class="lab">Gewicht pro Einheit <span class="muted">(optional)</span></span>
      <div class="row">
        <input name="weight" class="num" inputmode="decimal" value="${f.weight || ''}" aria-label="Gewicht pro Einheit">
        <select name="weightUnit" class="unit" aria-label="Gewichtseinheit">
          <option value="g"${f.weightUnit !== 'ml' ? ' selected' : ''}>g</option>
          <option value="ml"${f.weightUnit === 'ml' ? ' selected' : ''}>ml</option>
        </select>
      </div>
      <p class="hint">Nur für Stück, EL, TL & Co. Beispiel: 1 Stück = 25 g, 1 EL Olivenöl = 13 g. Dann kannst du auch in g oder ml eintragen.</p>
    </div>

    <div class="grid2">
      <label>kcal<input name="kcal" inputmode="decimal" value="${f.kcal}"></label>
      <label>Eiweiß (g)<input name="protein" inputmode="decimal" value="${f.protein}"></label>
      <label>Kohlenhydrate (g)<input name="carbs" inputmode="decimal" value="${f.carbs}"></label>
      <label>Zucker (g)<input name="sugar" inputmode="decimal" value="${f.sugar}"></label>
      <label>Fett (g)<input name="fat" inputmode="decimal" value="${f.fat}"></label>
    </div>

    <div class="row">
      <button class="btn primary grow" type="submit">${editFood ? 'Speichern' : 'Anlegen'}</button>
      ${editFood ? '<button class="btn ghost" type="button" data-act="cancelFood">Abbrechen</button>' : ''}
    </div>
  </form>`;
}

// Auswahl für die Einheit; "andere" öffnet ein Textfeld für eigene Einheiten
function unitSelectOptions(current) {
  const list = [...UNIT_SUGGESTIONS, 'andere'];
  const sel = UNIT_SUGGESTIONS.includes(current) ? current : 'andere';
  return list.map(u => `<option value="${esc(u)}"${u === sel ? ' selected' : ''}>${esc(u)}</option>`).join('');
}

// Eigenes Textfeld und Gewichtsfeld passend zur gewählten Einheit ein- oder ausblenden
function syncUnitUI() {
  const sel = $('#foodForm select[name=unit]');
  const custom = $('#unitCustom');
  if (!sel || !custom) return;
  const other = sel.value === 'andere';
  custom.hidden = !other;
  const u = (other ? custom.value : sel.value).trim();
  $('#weightBox').hidden = !u || u === 'g' || u === 'ml';
}

function foodList(q) {
  const s = q.toLowerCase();
  const list = db.foods.filter(f => f.name.toLowerCase().includes(s)).sort(byName);
  if (!list.length) return '<p class="muted">Keine Lebensmittel gefunden.</p>';
  return list.map(f => `<div class="item">
    <div class="grow"><b>${esc(f.name)}</b>
      <small>je ${foodInfo(f)}</small>
      <small>${fmt(f.kcal)} kcal · E ${fmt(f.protein, 1)} · KH ${fmt(f.carbs, 1)} · Zucker ${fmt(f.sugar, 1)} · F ${fmt(f.fat, 1)}</small>
    </div>
    <button class="btn sm" data-act="editFood" data-id="${f.id}">Bearbeiten</button>
    <button class="btn sm danger" data-act="delFood" data-id="${f.id}" aria-label="Löschen">✕</button>
  </div>`).join('');
}

function dishRow(d) {
  const t = dishTotals(d);
  const p = t.perPortion;
  return `<div class="item">
    <div class="grow"><b>${esc(d.name)}</b>
      <small>${fmt(d.portions, 2)} Portionen · pro Portion ${fmt(p.kcal)} kcal · E ${fmt(p.protein, 1)} · KH ${fmt(p.carbs, 1)} · Zucker ${fmt(p.sugar, 1)} · F ${fmt(p.fat, 1)}${t.missing ? ' · ⚠ Zutat fehlt' : ''}</small>
    </div>
    <button class="btn sm" data-act="editDish" data-id="${d.id}">Bearbeiten</button>
    <button class="btn sm danger" data-act="delDish" data-id="${d.id}" aria-label="Löschen">✕</button>
  </div>`;
}

// Suche nach Zutaten für das Gericht; Treffer zeigen Menge und Einheit zum direkten Hinzufügen
function ingList(q) {
  const s = (q || '').trim().toLowerCase();
  if (!s) return '<p class="muted">Tippe einen Namen, um eine Zutat zu suchen.</p>';
  const list = db.foods.filter(f => f.name.toLowerCase().includes(s)).sort(byName).slice(0, 8);
  if (!list.length) return '<p class="muted">Keine Zutat gefunden. Lege sie unter Lebensmittel an.</p>';
  return list.map(f => `<div class="item">
    <div class="grow"><b>${esc(f.name)}</b><small>je ${foodInfo(f)}</small></div>
    <input class="num" inputmode="decimal" id="ing-amt-${f.id}" value="${f.refAmount}" aria-label="Menge">
    <select class="unit" id="ing-unit-${f.id}" aria-label="Einheit">${unitOptionsHtml(f, f.unit)}</select>
    <button class="btn sm primary" type="button" data-act="addIng" data-id="${f.id}">+</button>
  </div>`).join('');
}

function dishForm() {
  const d = draftDish || { name: '', portions: 1, ingredients: [] };
  const t = dishTotals(d).perPortion;
  return `<form id="dishForm" class="form">
    <label>Name<input id="dName" required value="${esc(d.name)}" placeholder="z. B. Mozzarella-Salat"></label>
    <label>Portionen<input id="dPortions" class="num" inputmode="decimal" value="${d.portions}"></label>

    <div>
      <span class="lab">Zutaten</span>
      <ul class="ings">${d.ingredients.map((i, idx) => {
        const f = foodById(i.foodId);
        return `<li><span class="grow">${f ? esc(f.name) : '(gelöscht)'} · ${fmt(i.amount, 2)} ${esc(i.unit)}</span>
          <button class="btn sm danger" type="button" data-act="rmIng" data-idx="${idx}" aria-label="Zutat entfernen">✕</button></li>`;
      }).join('') || '<li class="muted">Noch keine Zutaten.</li>'}</ul>
      <input type="search" id="ingQ" placeholder="Zutat suchen …" value="${esc(ingQuery)}">
      <div id="ingList">${ingList(ingQuery)}</div>
    </div>

    <p class="hint">pro Portion: ${fmt(t.kcal)} kcal · E ${fmt(t.protein, 1)} · KH ${fmt(t.carbs, 1)} · Zucker ${fmt(t.sugar, 1)} · F ${fmt(t.fat, 1)}</p>
    <div class="row">
      <button class="btn primary grow" type="submit">${draftDish ? 'Speichern' : 'Gericht anlegen'}</button>
      ${draftDish ? '<button class="btn ghost" type="button" data-act="cancelDish">Abbrechen</button>' : ''}
    </div>
  </form>`;
}

function goalForm() {
  return `<form id="goalForm" class="form">
    <label>Gültig ab<input type="date" name="from" value="${today()}" required></label>
    <div class="grid2">
      <label>kcal<input name="kcal" inputmode="decimal"></label>
      <label>Eiweiß (g)<input name="protein" inputmode="decimal"></label>
      <label>Kohlenhydrate (g)<input name="carbs" inputmode="decimal"></label>
      <label>Zucker (g)<input name="sugar" inputmode="decimal"></label>
      <label>Fett (g)<input name="fat" inputmode="decimal"></label>
    </div>
    <p class="hint">Ein neues Ziel gilt ab dem gewählten Tag. Frühere Tage behalten ihr damaliges Ziel.</p>
    <div class="row"><button class="btn primary grow" type="submit">Ziel speichern</button></div>
  </form>`;
}

function goalsList() {
  if (!db.goals.length) return '<p class="muted">Noch keine Ziele.</p>';
  return db.goals.slice().sort((a, b) => b.from.localeCompare(a.from)).map(g => `<div class="item">
    <div class="grow"><b>ab ${deDate(g.from)}</b>
      <small>${fmt(g.kcal)} kcal · E ${fmt(g.protein)} g · KH ${fmt(g.carbs)} g · Zucker ${fmt(g.sugar)} g · F ${fmt(g.fat)} g</small>
    </div>
    <button class="btn sm danger" data-act="delGoal" data-from="${g.from}" aria-label="Ziel löschen">✕</button>
  </div>`).join('');
}

/* Gericht-Maske: Eingaben in den Entwurf übernehmen, bevor neu gerendert wird */
function syncDish() {
  if (!draftDish) draftDish = { id: uid(), name: '', portions: 1, ingredients: [] };
  const n = document.getElementById('dName');
  const p = document.getElementById('dPortions');
  if (n) draftDish.name = n.value.trim();
  if (p) draftDish.portions = num(p.value) || 1;
}

function saveFood(fd) {
  const sel = String(fd.get('unit') || 'g');
  const unit = (sel === 'andere' ? String(fd.get('unitCustom') || '') : sel).trim() || 'g';
  const isMass = unit === 'g' || unit === 'ml';
  const weight = num(fd.get('weight'));
  const food = {
    id: editFood ? editFood.id : uid(),
    name: String(fd.get('name') || '').trim(),
    refAmount: num(fd.get('refAmount')) || 1,
    unit,
    kcal: num(fd.get('kcal')),
    protein: num(fd.get('protein')),
    carbs: num(fd.get('carbs')),
    sugar: num(fd.get('sugar')),
    fat: num(fd.get('fat'))
  };
  if (!isMass && weight > 0) {
    food.weight = weight;
    food.weightUnit = fd.get('weightUnit') === 'ml' ? 'ml' : 'g';
  }
  if (!food.name) return;
  const i = db.foods.findIndex(f => f.id === food.id);
  if (i >= 0) db.foods[i] = food; else db.foods.push(food);
  editFood = null;
  save();
  render();
}

function saveDish() {
  syncDish();
  if (!draftDish.name) return;
  const d = {
    id: draftDish.id,
    name: draftDish.name,
    portions: draftDish.portions,
    ingredients: draftDish.ingredients
  };
  const i = db.dishes.findIndex(x => x.id === d.id);
  if (i >= 0) db.dishes[i] = d; else db.dishes.push(d);
  draftDish = null;
  ingQuery = '';
  save();
  render();
}

function saveGoal(fd) {
  const from = String(fd.get('from') || '');
  if (!from) return;
  const g = {
    from,
    kcal: num(fd.get('kcal')),
    protein: num(fd.get('protein')),
    carbs: num(fd.get('carbs')),
    sugar: num(fd.get('sugar')),
    fat: num(fd.get('fat'))
  };
  db.goals = db.goals.filter(x => x.from !== from);
  db.goals.push(g);
  save();
  render();
}

/* ---------- Ansicht: Statistik ---------- */
function renderStats() {
  const t = today();
  let from, to;
  if (statState.preset === 'custom') {
    from = statState.from || addDays(t, -29);
    to = statState.to || t;
  } else {
    to = t;
    from = addDays(t, -(statState.preset - 1));
  }
  if (from > to) [from, to] = [to, from];

  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);

  const sum = { kcal: 0, protein: 0, carbs: 0, sugar: 0, fat: 0 };
  const counts = new Map();
  let erf = 0, goalDays = 0, pctSum = 0, hit = 0, maxV = 1;

  const bars = days.map(d => {
    const list = db.days[d] || [];
    const g = goalFor(d);
    const tt = sumEntries(list);
    maxV = Math.max(maxV, tt.kcal, g?.kcal || 0);
    if (list.length) {
      erf++;
      NUT.forEach(k => sum[k] += tt[k]);
      if (g?.kcal) {
        const p = tt.kcal / g.kcal * 100;
        goalDays++;
        pctSum += p;
        if (Math.abs(p - 100) <= 10) hit++;
      }
      list.forEach(en => (en.parts || []).forEach(p => {
        const key = p.name + '|' + p.unit;
        const c = counts.get(key) || { name: p.name, unit: p.unit, n: 0, amount: 0 };
        c.n++;
        c.amount += p.amount || 0;
        counts.set(key, c);
      }));
    }
    return { d, kc: tt.kcal, has: list.length > 0 };
  });

  const top = [...counts.values()].sort((a, b) => b.n - a.n || b.amount - a.amount).slice(0, 5);
  const avg = k => erf ? sum[k] / erf : 0;

  const presets = [[7, '7 Tage'], [30, '30 Tage'], [90, '3 Monate'], [365, '1 Jahr'], ['custom', 'Eigen']];
  const seg = presets.map(([v, l]) =>
    `<button class="seg${statState.preset === v ? ' on' : ''}" data-act="preset" data-v="${v}">${l}</button>`).join('');

  view.innerHTML = `
  <nav class="segbar">${seg}</nav>

  <section class="card">
    ${statState.preset === 'custom' ? `<div class="grid2">
      <label>Von<input type="date" id="statFrom" value="${from}"></label>
      <label>Bis<input type="date" id="statTo" value="${to}"></label></div>` : ''}
    <p class="muted">${deDate(from)} – ${deDate(to)} · erfasst: ${erf} von ${days.length} Tagen</p>
  </section>

  ${erf ? `
  <section class="card">
    <h2>Ø pro erfasstem Tag</h2>
    <div class="stats">
      <div class="stat"><b>${fmt(avg('kcal'))}</b><span>kcal</span></div>
      <div class="stat"><b>${fmt(avg('protein'), 1)} g</b><span>Eiweiß</span></div>
      <div class="stat"><b>${fmt(avg('carbs'), 1)} g</b><span>Kohlenhydrate</span></div>
      <div class="stat"><b>${fmt(avg('sugar'), 1)} g</b><span>Zucker</span></div>
      <div class="stat"><b>${fmt(avg('fat'), 1)} g</b><span>Fett</span></div>
    </div>
    ${goalDays
      ? `<p class="muted">Ø ${fmt(pctSum / goalDays)} % des Kalorienziels · innerhalb ±10 % an ${hit} von ${goalDays} Tagen</p>`
      : '<p class="muted">Keine Ziele im Zeitraum.</p>'}
  </section>

  <section class="card">
    <h2>Kalorien pro Tag</h2>
    <div class="chart">${bars.map(b => b.has
      ? `<div title="${deDate(b.d)}: ${fmt(b.kc)} kcal" style="height:${Math.max(2, b.kc / maxV * 150)}px"></div>`
      : `<div class="none" title="${deDate(b.d)}: nicht erfasst"></div>`).join('')}</div>
    <div class="chart-x"><span>${deDate(from)}</span><span>${deDate(to)}</span></div>
  </section>

  <section class="card">
    <h2>Top 5 Lebensmittel</h2>
    ${top.length
      ? top.map((c, i) => `<div class="item">
          <span class="rank">${i + 1}.</span>
          <div class="grow"><b>${esc(c.name)}</b><small>${c.n}× erfasst · insgesamt ${fmt(c.amount, 1)} ${esc(c.unit)}</small></div>
        </div>`).join('')
      : '<p class="muted">Keine Einträge.</p>'}
  </section>`
  : '<section class="card"><p class="muted">Im gewählten Zeitraum wurde nichts erfasst.</p></section>'}`;
}

/* ---------- Export / Import ---------- */
function download(name, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportFile(kind) {
  const stamp = new Date().toISOString();
  if (kind === 'tracking') {
    download(`makri-tracking-${today()}.json`, { type: 'makri-tracking', version: 1, exported: stamp, days: db.days, goals: db.goals });
  } else {
    download(`makri-lebensmittel-${today()}.json`, { type: 'makri-foods', version: 1, exported: stamp, foods: db.foods, dishes: db.dishes });
  }
}

function upsert(list, items) {
  items.forEach(it => {
    const i = list.findIndex(x => x.id === it.id);
    if (i >= 0) list[i] = it; else list.push(it);
  });
}

async function importFile(input, kind) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); }
  catch (e) { alert('Die Datei ist kein gültiges JSON.'); return; }

  if (kind === 'tracking') {
    if (data.type !== 'makri-tracking') { alert('Das ist keine Makri-Tracking-Datei.'); return; }
    let n = 0;
    for (const [day, entries] of Object.entries(data.days || {})) {
      const existing = db.days[day] || [];
      upsert(existing, entries);
      db.days[day] = existing;
      n += entries.length;
    }
    (data.goals || []).forEach(g => {
      db.goals = db.goals.filter(x => x.from !== g.from);
      db.goals.push(g);
      n++;
    });
    save();
    alert(`${n} Einträge und Ziele importiert.`);
  } else {
    if (data.type !== 'makri-foods') { alert('Das ist keine Makri-Lebensmittel-Datei.'); return; }
    upsert(db.foods, data.foods || []);
    upsert(db.dishes, data.dishes || []);
    save();
    alert(`${(data.foods || []).length} Lebensmittel und ${(data.dishes || []).length} Gerichte importiert.`);
  }
  render();
}

/* ---------- Steuerung ---------- */
function render() {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  if (tab === 'today') renderToday();
  else if (tab === 'manage') renderManage();
  else renderStats();
}

document.querySelector('.tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  tab = b.dataset.tab;
  picker = null;
  render();
  window.scrollTo(0, 0);
});

view.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const { act, id, kind, idx, v, from } = b.dataset;

  switch (act) {
    case 'prev': cur = addDays(cur, -1); break;
    case 'next': cur = addDays(cur, 1); break;
    case 'today': cur = today(); break;
    case 'pick': picker = { kind, q: '' }; break;
    case 'closePick': picker = null; break;

    case 'addFoodEntry': {
      const f = foodById(id);
      if (!f) break;
      const amt = num($('#amt-' + id)?.value) || f.refAmount;
      const unit = $('#unit-' + id)?.value || f.unit;
      addEntry(makeFoodEntry(f, amt, unit, pickerTime()));
      break;
    }
    case 'addDishEntry': {
      const d = db.dishes.find(x => x.id === id);
      if (!d) break;
      addEntry(makeDishEntry(d, 1, pickerTime()));
      break;
    }
    case 'delEntry':
      if (confirm('Eintrag löschen?')) {
        const list = (db.days[cur] || []).filter(x => x.id !== id);
        if (list.length) db.days[cur] = list; else delete db.days[cur];
        save();
      }
      break;

    case 'preset': statState.preset = v === 'custom' ? 'custom' : Number(v); break;

    case 'sec': manageSec = v; editFood = null; draftDish = null; ingQuery = ''; break;

    case 'editFood': editFood = db.foods.find(f => f.id === id) || null; break;
    case 'cancelFood': editFood = null; break;
    case 'delFood': {
      const f = foodById(id);
      if (f && confirm(`„${f.name}“ löschen? Gerichte mit dieser Zutat werden unvollständig.`)) {
        db.foods = db.foods.filter(x => x.id !== id);
        save();
      }
      break;
    }

    case 'editDish': {
      const d = db.dishes.find(x => x.id === id);
      if (d) draftDish = JSON.parse(JSON.stringify(d));
      break;
    }
    case 'cancelDish': draftDish = null; ingQuery = ''; break;
    case 'delDish':
      if (confirm('Gericht löschen?')) {
        db.dishes = db.dishes.filter(x => x.id !== id);
        save();
      }
      break;
    case 'addIng': {
      const f = foodById(id);
      if (!f) break;
      const amt = num($('#ing-amt-' + id)?.value);
      const unit = $('#ing-unit-' + id)?.value || f.unit;
      if (!amt) break;
      syncDish();
      draftDish.ingredients.push({ foodId: id, amount: amt, unit });
      ingQuery = '';
      break;
    }
    case 'rmIng':
      syncDish();
      draftDish.ingredients.splice(Number(idx), 1);
      break;

    case 'delGoal':
      if (confirm('Ziel löschen?')) {
        db.goals = db.goals.filter(g => g.from !== from);
        save();
      }
      break;

    case 'exp': exportFile(kind); return;
    case 'imp': $(kind === 'tracking' ? '#impTracking' : '#impFoods').click(); return;
    default: return;
  }
  render();
});

view.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'pickQ' && picker) {
    picker.q = t.value;
    $('#pickList').innerHTML = pickList();
  }
  if (t.id === 'foodSearch') $('#foodList').innerHTML = foodList(t.value);
  if (t.id === 'ingQ') {
    ingQuery = t.value;
    $('#ingList').innerHTML = ingList(ingQuery);
  }
  if (t.id === 'unitCustom') syncUnitUI();
});

view.addEventListener('change', e => {
  const t = e.target;
  switch (t.id) {
    case 'dateInput': if (t.value) cur = t.value; break;
    case 'statFrom': statState.from = t.value; break;
    case 'statTo': statState.to = t.value; break;
    case 'foodUnit': syncUnitUI(); return;
    case 'impTracking': importFile(t, 'tracking'); return;
    case 'impFoods': importFile(t, 'foods'); return;
    default: return;
  }
  render();
});

view.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'foodForm') saveFood(new FormData(f));
  else if (f.id === 'dishForm') saveDish();
  else if (f.id === 'goalForm') saveGoal(new FormData(f));
});

render();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
