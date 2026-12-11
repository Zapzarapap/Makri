'use strict';

/* ---------- Grundlagen ---------- */
const KEY = 'makri.v1';
const NUT = ['kcal', 'protein', 'carbs', 'sugar', 'fat'];
const LABEL = { kcal: 'Kalorien', protein: 'Eiweiß', carbs: 'Kohlenhydrate', sugar: 'Zucker', fat: 'Fett' };
const UNIT_LIST = ['g', 'ml', 'Stück', 'EL', 'TL'];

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
// Importierte Datensätze brauchen eine Id und einen Namen
const valid = x => x && typeof x.id === 'string' && typeof x.name === 'string';

/* ---------- Speicher ---------- */
let db = load();
applySeed();

// Standard-Lebensmittel einmalig übernehmen; vom Nutzer gelöschte kommen nicht zurück
function applySeed() {
  const seed = window.MAKRI_SEED;
  if (!seed || (db.seedVersion || 0) >= seed.version) return;
  db.seedRemoved = db.seedRemoved || [];
  seed.foods.forEach(f => {
    if (db.seedRemoved.includes(f.id)) return;
    const i = db.foods.findIndex(x => x.id === f.id);
    if (i < 0) db.foods.push({ ...f });
    else if (!db.foods[i].userEdited) db.foods[i] = { ...f }; // Standardwerte aktualisieren, solange nicht selbst bearbeitet
  });
  db.seedVersion = seed.version;
  save();
}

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
let picker = null;            // {kind:'food'|'dish', q}
let entryEdit = null;         // ID des Eintrags im Bearbeitungsmodus
let manageSec = 'food';       // food | dish | goal | data
let editFood = null;          // Lebensmittel im Bearbeitungsmodus
let unitFix = null;           // {food, rows}: Gerichte, die nach einer Einheitenänderung angepasst werden müssen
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

// Gewicht in g (bzw. ml, wird wie g gezählt), sofern bekannt
function gramsFor(f, amount, unit) {
  if (!f) return null;
  if (unit === 'g' || unit === 'ml') return amount;
  if (f.weight && unit === f.unit) return amount * f.weight;
  if (f.weight && unit === f.weightUnit) return amount;
  return null;
}

function foodById(id) { return db.foods.find(f => f.id === id); }

// Einheiten-Auswahl für ein Lebensmittel; eine bereits gespeicherte Einheit bleibt sichtbar
function unitOptionsHtml(f, selected) {
  return unitsFor(f).map(u => `<option value="${esc(u)}"${u === selected ? ' selected' : ''}>${esc(u)}</option>`).join('');
}

function unitSelectOptions(current) {
  const list = current && !UNIT_LIST.includes(current) ? [...UNIT_LIST, current] : UNIT_LIST;
  return list.map(u => `<option value="${esc(u)}"${u === current ? ' selected' : ''}>${esc(u)}</option>`).join('');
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
    id: uid(), time, kind: 'food', foodId: f.id, name: f.name, amount, unit,
    ...nutrFor(f, amount, unit),
    parts: [{ name: f.name, amount, unit, foodId: f.id, grams: gramsFor(f, amount, unit) }]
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
      const g = gramsFor(f, i.amount, i.unit);
      return {
        name: f ? f.name : '(gelöscht)', amount: i.amount * s, unit: i.unit,
        foodId: i.foodId, grams: g == null ? null : g * s
      };
    })
  };
  NUT.forEach(k => e[k] = total[k] * s);
  return e;
}

function addEntry(entry) {
  (db.days[cur] ||= []).push(entry);
  save();
}

/* Einträge bearbeiten. Nährwerte werden über das Verhältnis zur bisherigen Menge umgerechnet,
   bei Lebensmitteln über die Umrechnung der Einheit. */
function saveEntryEdit(form) {
  const list = db.days[cur] || [];
  const e = list.find(x => x.id === form.dataset.id);
  if (!e) return;
  const fd = new FormData(form);
  const time = String(fd.get('time') || e.time);
  const newAmt = num(fd.get('amount'));
  if (!newAmt) { alert('Die Menge muss größer als 0 sein.'); return; }

  const f = e.kind === 'food' && e.foodId ? foodById(e.foodId) : null;
  let newUnit = e.unit;
  if (e.kind === 'food' && f) {
    const wanted = String(fd.get('unit') || e.unit);
    if (unitsFor(f).includes(wanted)) newUnit = wanted;
  }

  let ratio;
  if (f) {
    ratio = factorFor(f, newAmt, newUnit) / factorFor(f, e.amount, e.unit);
  } else {
    ratio = newAmt / e.amount;
  }
  NUT.forEach(k => e[k] = (e[k] || 0) * ratio);

  if (f) {
    e.parts = [{ name: f.name, amount: newAmt, unit: newUnit, foodId: f.id, grams: gramsFor(f, newAmt, newUnit) }];
  } else {
    const r2 = newAmt / e.amount;
    e.parts = (e.parts || []).map(p => ({ ...p, amount: (p.amount || 0) * r2, grams: p.grams == null ? null : p.grams * r2 }));
  }
  e.amount = newAmt;
  e.unit = newUnit;
  e.time = time;
  entryEdit = null;
  save();
}

// Lebensmittel, deren Einheit sich geändert hat, und die Gerichte, die sie nutzen
function conflictsFor(food) {
  const allowed = unitsFor(food);
  const out = [];
  db.dishes.forEach(d => d.ingredients.forEach((i, idx) => {
    if (i.foodId === food.id && !allowed.includes(i.unit)) {
      out.push({ dishId: d.id, dishName: d.name, idx, amount: i.amount, unit: i.unit });
    }
  }));
  return out;
}

function upsertFood(food) {
  const i = db.foods.findIndex(f => f.id === food.id);
  if (i >= 0) db.foods[i] = food; else db.foods.push(food);
}

function pickerTime() { return nowTime(); }

/* ---------- Ansicht: Eintragen ---------- */
let flashId = null;   // zuletzt eingetragener Eintrag, wird kurz hervorgehoben
let lastAdd = { key: '', at: 0 }; // Schutz gegen Doppeltipp: derselbe Eintrag innerhalb 800 ms wird ignoriert

function pickerTime() { return nowTime(); }

function dayLabel(d) {
  return new Date(d + 'T12:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
}

function renderToday() {
  const day = db.days[cur] || [];
  const sorted = [...day].sort((a, b) => a.time.localeCompare(b.time));
  const tot = sumEntries(day);
  const goal = goalFor(cur);
  const isToday = cur === today();
  const shown = ['kcal', 'protein', 'carbs', 'sugar', 'fat'];
  const n = day.length;

  view.innerHTML = `
  <section class="card">
    <div class="day-nav">
      <button class="btn sm" data-act="prev" aria-label="Tag zurück">◀</button>
      <div class="day-title">
        <b>${isToday ? 'Heute' : esc(dayLabel(cur))}</b>
        <input type="date" id="dateInput" value="${cur}" aria-label="Datum wählen">
      </div>
      <button class="btn sm" data-act="next" aria-label="Tag vor">▶</button>
    </div>
    <div class="row between">
      <span class="badge ${n ? 'ok' : 'off'}">${n ? `${n} ${n === 1 ? 'Eintrag' : 'Einträge'}` : 'nicht erfasst'}</span>
      ${isToday ? '' : '<button class="btn sm ghost" data-act="today">zurück zu heute</button>'}
    </div>
  </section>

  <section class="card">
    <div class="add-tabs">
      <button class="btn${picker && picker.kind === 'food' ? ' primary' : ''}" data-act="pick" data-kind="food">+ Lebensmittel</button>
      <button class="btn${picker && picker.kind === 'dish' ? ' primary' : ''}" data-act="pick" data-kind="dish">+ Gericht</button>
    </div>
    ${picker ? pickerHtml() : ''}
  </section>

  <section class="card">
    <h2>Tagesstand</h2>
    ${shown.map(k => bar(k, tot[k], goal ? goal[k] : null)).join('')}
    ${goal ? '' : '<p class="muted">Noch keine Ziele. Lege sie unter Verwalten an.</p>'}
  </section>

  <section class="card">
    <h2>Einträge</h2>
    ${sorted.length
      ? sorted.map(e => e.id === entryEdit ? entryEditHtml(e) : entryHtml(e, e.id === flashId)).join('')
      : '<p class="muted">Noch nichts eingetragen. Wähle oben ein Lebensmittel oder Gericht.</p>'}
  </section>`;
}

// Farben: Kalorien und Eiweiß werden grün, sobald das Ziel erreicht ist; Fett und Zucker sind immer orange
function barTone(k, pct) {
  if (k === 'fat' || k === 'sugar') return 'warn';
  return pct >= 100 ? 'ok' : '';
}
function bar(k, val, goal) {
  const unit = k === 'kcal' ? ' kcal' : ' g';
  if (!goal) {
    return `<div class="bar"><div class="bar-l"><span>${LABEL[k]}</span><span>${fmt(val)}${unit} · kein Ziel</span></div></div>`;
  }
  const pct = Math.round(val / goal * 100);
  return `<div class="bar">
    <div class="bar-l"><span>${LABEL[k]}</span><span>${fmt(val)} / ${fmt(goal)}${unit} · ${pct}%</span></div>
    <div class="bar-t"><div class="bar-f ${barTone(k, pct)}" style="width:${Math.min(pct, 100)}%"></div></div>
  </div>`;
}

function pickerHtml() {
  return `<div class="picker">
    <div class="picker-head">
      <b>${picker.kind === 'food' ? 'Lebensmittel' : 'Gerichte'} auswählen</b>
      <button class="btn sm ghost" data-act="closePick">Schließen</button>
    </div>
    <input type="search" id="pickQ" placeholder="Name eingeben …" value="${esc(picker.q)}">
    <div id="pickList" class="scrollbox">${pickList()}</div>
  </div>`;
}

function pickList() {
  const q = (picker.q || '').toLowerCase();
  if (picker.kind === 'food') {
    const list = db.foods.filter(f => f.name.toLowerCase().includes(q)).sort(byName);
    if (!list.length) return '<p class="muted">Keine Lebensmittel gefunden. Lege sie unter Verwalten an.</p>';
    return list.map(f => `<div class="pick-item">
      <div class="pick-info"><b>${esc(f.name)}</b><small>je ${foodInfo(f)} · ${fmt(f.kcal)} kcal</small></div>
      <div class="pick-controls">
        <label>Menge<input class="num" inputmode="decimal" id="amt-${esc(f.id)}" value="${esc(f.refAmount)}"></label>
        <label>Einheit<select class="unit" id="unit-${esc(f.id)}">${unitOptionsHtml(f, f.unit)}</select></label>
        <button class="btn primary add" data-act="addFoodEntry" data-id="${esc(f.id)}">+ Hinzufügen</button>
      </div>
    </div>`).join('');
  }
  const list = db.dishes.filter(d => d.name.toLowerCase().includes(q)).sort(byName);
  if (!list.length) return '<p class="muted">Keine Gerichte gefunden. Lege sie unter Verwalten an.</p>';
  return list.map(d => {
    const p = dishTotals(d).perPortion;
    return `<div class="pick-item">
      <div class="pick-info"><b>${esc(d.name)}</b><small>1 Portion · ${fmt(p.kcal)} kcal · E ${fmt(p.protein, 1)} · KH ${fmt(p.carbs, 1)}</small></div>
      <button class="btn primary add" data-act="addDishEntry" data-id="${esc(d.id)}">+ 1 Portion hinzufügen</button>
    </div>`;
  }).join('');
}

function entryHtml(e, isNew) {
  return `<div class="entry${isNew ? ' is-new' : ''}">
    <div class="entry-time">${esc(e.time)}</div>
    <div class="entry-info">
      <b>${esc(e.name)}</b>
      <small><span class="entry-kcal">${fmt(e.kcal)} kcal</span> · ${fmt(e.amount, 2)} ${esc(e.unit)}</small>
      <small>E ${fmt(e.protein, 1)} · KH ${fmt(e.carbs, 1)} · Zucker ${fmt(e.sugar, 1)} · F ${fmt(e.fat, 1)}</small>
    </div>
    <div class="item-actions">
      <button class="icon-btn" data-act="editEntry" data-id="${esc(e.id)}" aria-label="Eintrag bearbeiten">✎</button>
      <button class="icon-btn danger-txt" data-act="delEntry" data-id="${esc(e.id)}" aria-label="Eintrag löschen">✕</button>
    </div>
  </div>`;
}

function entryEditHtml(e) {
  const f = e.kind === 'food' && e.foodId ? foodById(e.foodId) : null;
  const unitHtml = f ? unitOptionsHtml(f, e.unit) : `<option>${esc(e.unit)}</option>`;
  return `<form class="entry-edit" id="entryEditForm" data-id="${esc(e.id)}">
    <div class="ee-grid">
      <label>Uhrzeit<input type="time" name="time" value="${esc(e.time)}"></label>
      <label>Menge<input name="amount" class="num" inputmode="decimal" value="${esc(e.amount)}"></label>
      <label class="span2">Einheit<select name="unit" class="unit"${f ? '' : ' disabled'}>${unitHtml}</select></label>
    </div>
    <div class="ee-actions">
      <button class="btn primary" type="submit">Speichern</button>
      <button class="btn ghost" type="button" data-act="cancelEntry">Abbrechen</button>
    </div>
  </form>`;
}

/* Eintrag hinzufügen mit Rückmeldung; Doppeltipp wird ignoriert */
function addBlocked(key) {
  const now = Date.now();
  if (lastAdd.key === key && now - lastAdd.at < 800) return true;
  lastAdd = { key, at: now };
  return false;
}
function commitEntry(entry) {
  const day = cur;
  addEntry(entry);
  flashId = entry.id;
  setTimeout(() => { flashId = null; }, 1500);
  notify(`✓ ${entry.name}: ${fmt(entry.kcal)} kcal`, { label: 'Rückgängig', onClick: () => undoEntry(entry.id, day) });
}
function undoEntry(id, day) {
  const list = (db.days[day] || []).filter(x => x.id !== id);
  if (list.length) db.days[day] = list; else delete db.days[day];
  save();
  render();
  notify('Eintrag entfernt');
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
  ${unitFix ? fixPanelHtml() : ''}
  <section class="card">
    <h2>${editFood ? 'Lebensmittel bearbeiten' : 'Neues Lebensmittel'}</h2>
    ${foodForm()}
  </section>
  <section class="card">
    <h2>Alle Lebensmittel</h2>
    <input type="search" id="foodSearch" placeholder="suchen …">
    <div id="foodList" class="scrollbox">${foodList('')}</div>
  </section>`;
}

// Hinweis, wenn eine Einheitenänderung Gerichte betrifft
function fixPanelHtml() {
  const { food, rows } = unitFix;
  return `<section class="card warn">
    <h2>Gerichte anpassen</h2>
    <p class="muted">Für „${esc(food.name)}“ gibt es die bisherige Einheit nicht mehr. Wähle für jede betroffene Zutat eine passende Einheit und Menge.</p>
    ${rows.map((r, n) => `<div class="pick-item">
      <div class="pick-info"><b>${esc(r.dishName)}</b><small>${esc(food.name)} · bisher ${fmt(r.amount, 2)} ${esc(r.unit)}</small></div>
      <div class="pick-controls">
        <label>Menge<input class="num" inputmode="decimal" id="fix-amt-${n}" value="${esc(r.amount)}"></label>
        <label>Einheit<select class="unit" id="fix-unit-${n}">${unitOptionsHtml(food, food.unit)}</select></label>
      </div>
    </div>`).join('')}
    <div class="row">
      <button class="btn primary grow" data-act="applyFix">Übernehmen und speichern</button>
      <button class="btn ghost" data-act="cancelFix">Abbrechen</button>
    </div>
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
        <input name="refAmount" class="num" inputmode="decimal" value="${esc(f.refAmount)}" aria-label="Menge">
        <select id="foodUnit" name="unit" class="unit" aria-label="Einheit">${unitSelectOptions(f.unit)}</select>
      </div>
      <p class="hint">Die Nährwerte unten gelten für diese Menge, z. B. 100 g oder 1 Stück.</p>
    </div>

    <div id="weightBox" ${isMass ? 'hidden' : ''}>
      <span class="lab">Gewicht pro Einheit <span class="muted">(optional)</span></span>
      <div class="row">
        <input name="weight" class="num" inputmode="decimal" value="${esc(f.weight || '')}" aria-label="Gewicht pro Einheit">
        <select name="weightUnit" class="unit" aria-label="Gewichtseinheit">
          <option value="g"${f.weightUnit !== 'ml' ? ' selected' : ''}>g</option>
          <option value="ml"${f.weightUnit === 'ml' ? ' selected' : ''}>ml</option>
        </select>
      </div>
      <p class="hint">Nur für Stück, EL, TL & Co. Beispiel: 1 Stück = 25 g, 1 EL Olivenöl = 13 g. Dann kannst du auch in g oder ml eintragen.</p>
    </div>

    <div class="grid2">
      <label>kcal<input name="kcal" inputmode="decimal" value="${esc(f.kcal)}"></label>
      <label>Eiweiß (g)<input name="protein" inputmode="decimal" value="${esc(f.protein)}"></label>
      <label>Kohlenhydrate (g)<input name="carbs" inputmode="decimal" value="${esc(f.carbs)}"></label>
      <label>Zucker (g)<input name="sugar" inputmode="decimal" value="${esc(f.sugar)}"></label>
      <label>Fett (g)<input name="fat" inputmode="decimal" value="${esc(f.fat)}"></label>
    </div>

    <div class="row">
      <button class="btn primary grow" type="submit">${editFood ? 'Speichern' : 'Anlegen'}</button>
      ${editFood ? '<button class="btn ghost" type="button" data-act="cancelFood">Abbrechen</button>' : ''}
    </div>
  </form>`;
}

function foodList(q) {
  const s = q.toLowerCase();
  const list = db.foods.filter(f => f.name.toLowerCase().includes(s)).sort(byName);
  if (!list.length) return '<p class="muted">Keine Lebensmittel gefunden.</p>';
  return list.map(f => `<div class="item">
    <div class="grow"><b>${esc(f.name)}</b>
      <small>je ${foodInfo(f)}${f.builtin ? ' · Standard' : ''}</small>
      <small>${fmt(f.kcal)} kcal · E ${fmt(f.protein, 1)} · KH ${fmt(f.carbs, 1)} · Zucker ${fmt(f.sugar, 1)} · F ${fmt(f.fat, 1)}</small>
    </div>
    <div class="item-actions">
      <button class="icon-btn" data-act="editFood" data-id="${esc(f.id)}" aria-label="Bearbeiten">✎</button>
      <button class="icon-btn danger-txt" data-act="delFood" data-id="${esc(f.id)}" aria-label="Löschen">✕</button>
    </div>
  </div>`).join('');
}

function dishRow(d) {
  const t = dishTotals(d);
  const p = t.perPortion;
  return `<div class="item">
    <div class="grow"><b>${esc(d.name)}</b>
      <small>${fmt(d.portions, 2)} Portionen · pro Portion ${fmt(p.kcal)} kcal · E ${fmt(p.protein, 1)} · KH ${fmt(p.carbs, 1)} · Zucker ${fmt(p.sugar, 1)} · F ${fmt(p.fat, 1)}${t.missing ? ' · ⚠ Zutat fehlt' : ''}</small>
    </div>
    <div class="item-actions">
      <button class="icon-btn" data-act="editDish" data-id="${esc(d.id)}" aria-label="Bearbeiten">✎</button>
      <button class="icon-btn danger-txt" data-act="delDish" data-id="${esc(d.id)}" aria-label="Löschen">✕</button>
    </div>
  </div>`;
}

// Suche nach Zutaten für das Gericht; Treffer zeigen Menge und Einheit zum direkten Hinzufügen
function ingList(q) {
  const s = (q || '').trim().toLowerCase();
  if (!s) return '<p class="muted">Tippe einen Namen, um eine Zutat zu suchen.</p>';
  const list = db.foods.filter(f => f.name.toLowerCase().includes(s)).sort(byName).slice(0, 8);
  if (!list.length) return '<p class="muted">Keine Zutat gefunden. Lege sie unter Lebensmittel an.</p>';
  return list.map(f => `<div class="pick-item">
    <div class="pick-info"><b>${esc(f.name)}</b><small>je ${foodInfo(f)}</small></div>
    <div class="pick-controls">
      <label>Menge<input class="num" inputmode="decimal" id="ing-amt-${esc(f.id)}" value="${esc(f.refAmount)}"></label>
      <label>Einheit<select class="unit" id="ing-unit-${esc(f.id)}">${unitOptionsHtml(f, f.unit)}</select></label>
      <button class="btn primary add" type="button" data-act="addIng" data-id="${esc(f.id)}">+ Zutat hinzufügen</button>
    </div>
  </div>`).join('');
}

function dishForm() {
  const d = draftDish || { name: '', portions: 1, ingredients: [] };
  const t = dishTotals(d).perPortion;
  return `<form id="dishForm" class="form">
    <label>Name<input id="dName" required value="${esc(d.name)}" placeholder="z. B. Mozzarella-Salat"></label>
    <label>Portionen<input id="dPortions" class="num" inputmode="decimal" value="${esc(d.portions)}"></label>

    <div>
      <span class="lab">Zutaten</span>
      <ul class="ings">${d.ingredients.map((i, idx) => {
        const f = foodById(i.foodId);
        return `<li><span class="grow">${f ? esc(f.name) : '(gelöscht)'} · ${fmt(i.amount, 2)} ${esc(i.unit)}</span>
          <button class="icon-btn danger-txt" type="button" data-act="rmIng" data-idx="${idx}" aria-label="Zutat entfernen">✕</button></li>`;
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
    <div class="item-actions">
      <button class="icon-btn danger-txt" data-act="delGoal" data-from="${esc(g.from)}" aria-label="Ziel löschen">✕</button>
    </div>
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
  const unit = String(fd.get('unit') || 'g');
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
  if (editFood && String(editFood.id).startsWith('std-')) food.userEdited = true;
  if (editFood && editFood.builtin) food.builtin = true;

  // Ändert sich die Einheit so, dass Gerichte nicht mehr passen, erst anpassen lassen
  const conflicts = editFood ? conflictsFor(food) : [];
  if (conflicts.length) {
    unitFix = { food, rows: conflicts };
    render();
    return;
  }
  upsertFood(food);
  editFood = null;
  save();
  render();
}

function applyFix() {
  if (!unitFix) return;
  const { food, rows } = unitFix;
  const updates = [];
  for (let n = 0; n < rows.length; n++) {
    const amt = num($('#fix-amt-' + n)?.value);
    const unit = $('#fix-unit-' + n)?.value;
    if (!amt || !unit) { alert('Bitte für jede Zutat eine Menge über 0 eingeben.'); return; }
    updates.push({ r: rows[n], amt, unit });
  }
  updates.forEach(({ r, amt, unit }) => {
    const d = db.dishes.find(x => x.id === r.dishId);
    if (d) d.ingredients[r.idx] = { foodId: food.id, amount: amt, unit };
  });
  upsertFood(food);
  unitFix = null;
  editFood = null;
  save();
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
  // Zusammenführung nach Lebensmittel-ID (Name als Rückfall für ältere Einträge)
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
        const key = p.foodId || ('name:' + p.name);
        const c = counts.get(key) || { name: p.name, n: 0, grams: 0, units: new Map() };
        c.n++;
        if (p.grams != null) {
          c.grams += p.grams;
        } else {
          const u = p.unit || '';
          c.units.set(u, (c.units.get(u) || 0) + (p.amount || 0));
        }
        counts.set(key, c);
      }));
    }
    return { d, kc: tt.kcal, has: list.length > 0 };
  });

  const top = [...counts.values()].sort((a, b) => b.n - a.n || b.grams - a.grams).slice(0, 5);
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
      ? top.map((c, i) => {
          const parts = [];
          if (c.grams > 0) parts.push(`≈ ${fmt(c.grams)} g`);
          [...c.units].forEach(([u, a]) => parts.push(`${fmt(a, 1)} ${esc(u)}`));
          return `<div class="item">
            <span class="rank">${i + 1}.</span>
            <div class="grow"><b>${esc(c.name)}</b><small>${c.n}× erfasst · insgesamt ${parts.join(' + ') || '–'}</small></div>
          </div>`;
        }).join('')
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
      upsert(existing, entries.filter(valid));
      db.days[day] = existing;
      n += entries.length;
    }
    (data.goals || []).forEach(g => {
      if (!g || typeof g.from !== 'string') return;
      db.goals = db.goals.filter(x => x.from !== g.from);
      db.goals.push(g);
      n++;
    });
    save();
    alert(`${n} Einträge und Ziele importiert.`);
  } else {
    if (data.type !== 'makri-foods') { alert('Das ist keine Makri-Lebensmittel-Datei.'); return; }
    upsert(db.foods, (data.foods || []).filter(valid));
    upsert(db.dishes, (data.dishes || []).filter(valid));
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
  entryEdit = null;
  render();
  window.scrollTo(0, 0);
});

view.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const { act, id, kind, idx, v, from } = b.dataset;

  switch (act) {
    case 'prev': cur = addDays(cur, -1); entryEdit = null; break;
    case 'next': cur = addDays(cur, 1); entryEdit = null; break;
    case 'today': cur = today(); entryEdit = null; break;
    case 'pick': picker = picker && picker.kind === kind ? null : { kind, q: '' }; break;
    case 'closePick': picker = null; break;

    case 'addFoodEntry': {
      if (addBlocked('f:' + id)) break;
      const f = foodById(id);
      if (!f) break;
      const amt = num($('#amt-' + id)?.value) || f.refAmount;
      const unit = $('#unit-' + id)?.value || f.unit;
      commitEntry(makeFoodEntry(f, amt, unit, pickerTime()));
      break;
    }
    case 'addDishEntry': {
      if (addBlocked('d:' + id)) break;
      const d = db.dishes.find(x => x.id === id);
      if (!d) break;
      commitEntry(makeDishEntry(d, 1, pickerTime()));
      break;
    }
    case 'editEntry': entryEdit = id; break;
    case 'cancelEntry': entryEdit = null; break;
    case 'delEntry':
      if (confirm('Eintrag löschen?')) {
        const list = (db.days[cur] || []).filter(x => x.id !== id);
        if (list.length) db.days[cur] = list; else delete db.days[cur];
        save();
      }
      break;

    case 'preset': statState.preset = v === 'custom' ? 'custom' : Number(v); break;

    case 'sec': manageSec = v; editFood = null; unitFix = null; draftDish = null; ingQuery = ''; break;

    case 'editFood': editFood = db.foods.find(f => f.id === id) || null; unitFix = null; break;
    case 'cancelFood': editFood = null; unitFix = null; break;
    case 'applyFix': applyFix(); break;
    case 'cancelFix': unitFix = null; break;
    case 'delFood': {
      const f = foodById(id);
      if (f && confirm(`„${f.name}“ löschen? Gerichte mit dieser Zutat werden unvollständig.`)) {
        if (f.builtin) (db.seedRemoved ||= []).push(id);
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
});

view.addEventListener('focusin', e => {
  if (e.target.matches('input[type="search"]')) {
    setTimeout(() => e.target.scrollIntoView({ block: 'start', behavior: 'smooth' }), 300);
  }
});

view.addEventListener('change', e => {
  const t = e.target;
  switch (t.id) {
    case 'dateInput': if (t.value) cur = t.value; entryEdit = null; break;
    case 'statFrom': statState.from = t.value; break;
    case 'statTo': statState.to = t.value; break;
    case 'foodUnit': syncUnitUI(); return;
    case 'impTracking': importFile(t, 'tracking'); return;
    case 'impFoods': importFile(t, 'foods'); return;
    default: return;
  }
  render();
});

// Gewichtsfeld nur bei Einheiten zeigen, die kein eigenes Gewicht haben (Stück, EL, …)
function syncUnitUI() {
  const sel = $('#foodUnit');
  if (!sel) return;
  $('#weightBox').hidden = sel.value === 'g' || sel.value === 'ml';
}

view.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'foodForm') saveFood(new FormData(f));
  else if (f.id === 'dishForm') saveDish();
  else if (f.id === 'goalForm') saveGoal(new FormData(f));
  else if (f.id === 'entryEditForm') { saveEntryEdit(f); render(); }
});


/* ---------- Updates (Service Worker, siehe sw.js) ---------- */
let reloading = false;
let wantReload = false; // nur neu laden, wenn der Wechsel angefordert wurde (Start oder „Neu laden“)
function activateUpdate(w) {
  if (!w) return;
  wantReload = true;
  try { sessionStorage.setItem('makri-update-at', String(Date.now())); } catch (e) { /* egal */ }
  w.postMessage({ type: 'SKIP_WAITING' });
}
let toastT = null;
// Gemeinsame Meldung unten: optional mit Knopf; ohne sticky verschwindet sie nach kurzer Zeit
function notify(msg, action) {
  const t = $('#toast');
  clearTimeout(toastT);
  t.innerHTML = '';
  t.append(document.createTextNode(msg));
  if (action) {
    const b = document.createElement('button');
    b.className = 'btn sm primary';
    b.textContent = action.label;
    b.addEventListener('click', () => { t.hidden = true; clearTimeout(toastT); action.onClick(); });
    t.append(' ', b);
  }
  t.hidden = false;
  if (!action || !action.sticky) toastT = setTimeout(() => { t.hidden = true; }, action ? 5000 : 2200);
}
function offerUpdate(w) {
  notify('Neue Version verfügbar', { label: 'Neu laden', onClick: () => activateUpdate(w), sticky: true });
}
function watchUpdates(reg) {
  const track = w => w && w.addEventListener('statechange', () => {
    if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w);
  });
  if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
  track(reg.installing);
  reg.addEventListener('updatefound', () => track(reg.installing));
  // iOS hält die App lange im Speicher: beim Zurückkehren nach Updates sehen (höchstens alle 10 min)
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - last < 600000) return;
    last = Date.now();
    reg.update().catch(() => {});
  });
}
/**
 * Service Worker registrieren. Wartet beim Start schon eine neue Version, wird sie
 * gleich aktiviert und die Seite neu geladen (Kaltstart, noch nichts angezeigt) –
 * so läuft schon der erste Neustart nach einem Update mit der neuen Version.
 * → true, wenn neu geladen wird (dann nicht weiter starten).
 */
async function registerSW() {
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return false;
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; } // erster Besuch: kein Update
    if (reloading) return;
    if (!wantReload) { notify('Neue Version aktiv', { label: 'Neu laden', onClick: () => location.reload(), sticky: true }); return; }
    reloading = true;
    location.reload();
  });
  if (!navigator.serviceWorker.controller) {
    // Erster Besuch (bzw. ohne aktiven SW): nicht auf die Registrierung warten
    navigator.serviceWorker.register('sw.js').then(watchUpdates).catch(() => {});
    return false;
  }
  let reg;
  try { reg = await navigator.serviceWorker.register('sw.js'); } catch (e) { return false; }
  let recent = 0;
  try { recent = Date.now() - Number(sessionStorage.getItem('makri-update-at') || 0); } catch (e) { /* egal */ }
  if (reg.waiting && navigator.serviceWorker.controller && recent > 15000) {
    // Nachricht wiederholen, bis der SW übernimmt (sie kann beim Kaltstart verloren gehen);
    // reagiert er nicht, nach 2,5 s normal weiter starten.
    const w = reg.waiting;
    const switched = await new Promise(res => {
      const iv = setInterval(() => (reg.waiting === w ? w.postMessage({ type: 'SKIP_WAITING' }) : null), 400);
      const t = setTimeout(() => { clearInterval(iv); wantReload = false; res(false); }, 2500);
      navigator.serviceWorker.addEventListener('controllerchange', () => { clearInterval(iv); clearTimeout(t); res(true); }, { once: true });
      activateUpdate(w);
    });
    if (switched) return true;
  }
  watchUpdates(reg);
  return false;
}

/* ---------- Start ---------- */
(async () => {
  if (await registerSW()) return; // lädt gerade mit neuer Version neu
  render();
})();

