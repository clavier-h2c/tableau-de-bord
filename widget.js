const SB = 'https://qwkceoalkemjiuzdddxu.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF3a2Nlb2Fsa2Vtaml1emRkZHh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNDgxMDIsImV4cCI6MjExMTcyNDEwMn0._kUDPKO8gzrtPn5bbcnZbHjmu5HVPYNQqWD1THUqIdI';
const APP = 'https://clavier-h2c.github.io/tableau-de-bord/#k=' + KEY;

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), 'td-widget-cache.json');
let cache = { seq: 0, rows: {} };
try { if (fm.fileExists(cachePath)) cache = JSON.parse(fm.readString(cachePath)); } catch (e) { cache = { seq: 0, rows: {} }; }

let ok = true;
try {
  let since = Math.max(0, (cache.seq || 0) - 50), guard = 0;
  for (;;) {
    const r = new Request(SB + '/rest/v1/rpc/td_pull');
    r.method = 'POST';
    r.headers = { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' };
    r.body = JSON.stringify({ p_key: KEY, p_since: since });
    r.timeoutInterval = 20;
    const out = await r.loadJSON();
    for (const x of (out.rows || [])) {
      const k = x.c + '/' + x.i;
      if (x.x) delete cache.rows[k];
      else if (x.c === 'cards' || x.c === 'plan') cache.rows[k] = { c: x.c, i: String(x.i), d: x.d };
    }
    since = out.seq; cache.seq = out.seq;
    if (!out.more || ++guard > 40) break;
  }
  fm.writeString(cachePath, JSON.stringify(cache));
} catch (e) { ok = false; }

const pad = n => String(n).padStart(2, '0');
const now = new Date();
const today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
const hm = pad(now.getHours()) + ':' + pad(now.getMinutes());
const rows = Object.values(cache.rows);
const cards = {};
rows.filter(r => r.c === 'cards').forEach(r => { cards[r.i] = r.d; });
const plans = rows.filter(r => r.c === 'plan' && r.i.charAt(0) !== '_').map(r => r.d);
const agRow = rows.find(r => r.c === 'plan' && r.i === '_agenda');
const days = (agRow && agRow.d && agRow.d.days) || {};
let evs = days[today];
evs = Array.isArray(evs) ? evs : (evs ? [evs] : []);
evs = evs.filter(e => e && e.s).sort((a, b) => (a.s < b.s ? -1 : 1));
const nextEv = evs.find(e => e.s > hm) || evs.find(e => (e.e || e.s) > hm);
const inProgress = !!(nextEv && nextEv.s <= hm);
const tasks = plans
  .filter(p => p.level === 'day')
  .map(p => { const c = cards[String(p.id)]; return { t: p.title || (c && c.title) || '(sans titre)', o: p.order || 99, e: +p.est || 30, arch: !!(c && (c.arch || c.mergedInto)) }; })
  .filter(x => !x.arch)
  .sort((a, b) => a.o - b.o);
const urgent = Object.values(cards).filter(c => c && c.col === 'urgent' && !c.arch && !c.mergedInto).length;

const toMin = s => { const a = String(s).split(':'); return (+a[0]) * 60 + (+a[1] || 0); };
const nowM = now.getHours() * 60 + now.getMinutes();
const hhmm = m => pad(Math.floor(((m % 1440) + 1440) % 1440 / 60)) + ':' + pad(((m % 60) + 60) % 60);
const fmtMin = m => (m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + pad(m % 60));

// Avance / retard sur la journée
const setRow = rows.find(r => r.c === 'plan' && r.i === '_settings');
const dh = (setRow && setRow.d && setRow.d.dayHours && setRow.d.dayHours[today]) || {};
const wins = dh.on === false ? [] : [dh.m || ['08:00', '12:00'], dh.a || ['13:00', '18:00']]
  .map(x => [Math.max(toMin(x[0]), nowM), toMin(x[1])]).filter(x => x[1] > x[0]);
const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
let avail = 0;
wins.forEach(x => { avail += x[1] - x[0]; evs.forEach(e => { avail -= overlap(x[0], x[1], toMin(e.s), toMin(e.e || e.s)); }); });
avail = Math.max(0, avail);
const planned = tasks.reduce((s, x) => s + x.e, 0);
const slack = avail - planned;
let pace, paceColor;
if (!tasks.length) { pace = '🟢 Aucune tâche prévue'; paceColor = '#a5d6a7'; }
else if (slack >= 30) { pace = '🟢 En avance : ' + fmtMin(slack) + ' de marge'; paceColor = '#a5d6a7'; }
else if (slack >= 0) { pace = '🟡 Dans les temps (marge ' + fmtMin(slack) + ')'; paceColor = '#ffe082'; }
else { pace = '🔴 En retard : ' + fmtMin(-slack) + ' de trop'; paceColor = '#ff8a80'; }

// Heure de départ au plus tard, selon la position actuelle (OpenStreetMap + OSRM, sans trafic : marge de 20 % + 5 min)
const gPath = fm.joinPath(fm.documentsDirectory(), 'td-widget-geo.json');
let gc = {};
try { if (fm.fileExists(gPath)) gc = JSON.parse(fm.readString(gPath)); } catch (e) { gc = {}; }
// Adresse postale seule : on retire le nom du lieu devant l'adresse (« Cybax, 49 Rue… » devient « 49 Rue… »), sinon Maps cherche l'entreprise
function postal(addr) {
  const parts = String(addr).split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length > 1 && !/\d/.test(parts[0]) && /\d/.test(parts.slice(1).join(','))) return parts.slice(1).join(', ');
  return String(addr).trim();
}
async function geocode(addr) {
  const k = addr.trim().toLowerCase();
  if (gc[k]) return gc[k];
  const tries = [postal(addr)];
  if (tries[0] !== addr.trim()) tries.push(addr);
  const lastSeg = String(addr).split(',').pop().trim();
  if (lastSeg && tries.indexOf(lastSeg) < 0) tries.push(lastSeg);
  for (const q of tries) {
    try {
      const r = new Request('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=fr&q=' + encodeURIComponent(q));
      r.headers = { 'User-Agent': 'tableau-de-bord-h2c/1.0 (usage personnel)' };
      r.timeoutInterval = 15;
      const res = await r.loadJSON();
      if (res && res.length) { gc[k] = { lat: +res[0].lat, lon: +res[0].lon, approx: q === lastSeg && tries.length > 1 }; fm.writeString(gPath, JSON.stringify(gc)); return gc[k]; }
    } catch (e) {}
  }
  return null;
}
async function routeMin(a, b) {
  try {
    const r = new Request('https://router.project-osrm.org/route/v1/driving/' + a.lon + ',' + a.lat + ';' + b.lon + ',' + b.lat + '?overview=false');
    r.timeoutInterval = 15;
    const o = await r.loadJSON();
    if (o && o.code === 'Ok') return Math.round(o.routes[0].duration / 60);
  } catch (e) {}
  return null;
}
let leave = null, leaveColor = '#ffffff';
if (nextEv && nextEv.loc) {
  if (inProgress) { leave = '⏱ Rendez-vous en cours'; leaveColor = '#9fc3e8'; }
  else {
    let pos = null;
    try { Location.setAccuracyToHundredMeters(); const l = await Location.current(); pos = { lat: l.latitude, lon: l.longitude }; } catch (e) {}
    if (!pos) { leave = '🚗 Position indisponible (autorisez la localisation pour Scriptable)'; leaveColor = '#ffb74d'; }
    else {
      const dest = await geocode(nextEv.loc);
      const min = dest ? await routeMin(pos, dest) : null;
      if (min == null) { leave = '🚗 Trajet non calculé (adresse ou réseau)'; leaveColor = '#ffb74d'; }
      else {
        const ap = dest && dest.approx ? '≈ ' : '';
        const margin = Math.ceil(min * 1.2 + 5);
        const leaveM = toMin(nextEv.s) - margin;
        const late = nowM + margin - toMin(nextEv.s);
        if (late > 0) { leave = '🚨 Partez maintenant : ≈ ' + late + ' min de retard (' + min + ' min de route)'; leaveColor = '#ff8a80'; }
        else if (leaveM - nowM <= 10) { leave = '🚗 Partez maintenant, départ avant ' + hhmm(leaveM) + ' (' + min + ' min de route)'; leaveColor = '#ffe082'; }
        else { leave = '🚗 Partir avant ' + hhmm(leaveM) + ' (' + ap + min + ' min de route' + (ap ? ', adresse approx.' : '') + ')'; leaveColor = '#a5d6a7'; }
      }
    }
  }
}

const APPNEW = 'https://clavier-h2c.github.io/tableau-de-bord/?new=cmd#k=' + KEY;
const fam = config.widgetFamily || 'medium';
const w = new ListWidget();
w.backgroundColor = new Color('#12263a');
w.url = APP;
w.refreshAfterDate = new Date(Date.now() + 15 * 60000);
w.setPadding(10, 12, 8, 12);

function T(parent, text, size, color, bold, lines, url) {
  const t = parent.addText(text);
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = new Color(color); t.lineLimit = lines;
  if (url) t.url = url;
  return t;
}
const dt = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const dtx = dt.charAt(0).toUpperCase() + dt.slice(1) + (urgent > 0 ? '  ·  🔴 ' + urgent + ' urgent' + (urgent > 1 ? 's' : '') : '');
T(w, dtx, 11, '#9fc3e8', true, 1);
w.addSpacer(5);

let A = w, B = w;
if (fam === 'medium') {
  const body = w.addStack();
  body.layoutHorizontally(); body.topAlignContent();
  A = body.addStack(); A.layoutVertically(); A.size = new Size(185, 0);
  body.addSpacer(10);
  B = body.addStack(); B.layoutVertically();
}
const big = fam === 'small' ? 12 : 15;
// Au moins 2 rendez-vous : celui en cours ou à venir, puis le suivant (3 en grand widget, 1 en petit)
const remaining = evs.filter(e => (e.e || e.s) > hm);
const nShow = fam === 'small' ? 1 : (fam === 'large' ? 3 : 2);
const shown = remaining.slice(0, nShow);
if (nextEv && shown.indexOf(nextEv) < 0 && shown.length) shown[shown.length - 1] = nextEv;
if (!shown.length) T(A, '🗓 Plus de rendez-vous aujourd\'hui', big, '#ffffff', true, 2);
shown.forEach((e, idx) => {
  if (idx > 0) A.addSpacer(5);
  const cur = e.s <= hm;
  T(A, (cur ? '▶ ' : '🗓 ') + e.s + (e.e ? '-' + e.e : '') + '  ' + e.t, idx === 0 ? big : 13, idx === 0 ? '#ffffff' : '#dbe8f5', true, idx === 0 ? 2 : 1);
  if (e === nextEv) {
    if (e.loc && fam !== 'small') {
      A.addSpacer(3);
      T(A, '📍 ' + e.loc, fam === 'large' ? 15 : 13, '#7fc4ff', true, fam === 'medium' ? 2 : 3, 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(postal(e.loc)));
    }
    if (leave) { A.addSpacer(3); T(A, leave, fam === 'small' ? 11 : 13, leaveColor, true, fam === 'medium' ? 2 : 3); }
  }
});
A.addSpacer(4);
T(A, pace, 11, paceColor, true, 1);
if (fam !== 'medium') w.addSpacer(8); else B.addSpacer(0);

const max = fam === 'small' ? 1 : (fam === 'medium' ? 3 : 8);
if (!tasks.length) T(B, 'Rien de prévu dans le Workflow du jour', 12, '#c8d6e5', false, 2);
else {
  tasks.slice(0, max).forEach(x => { T(B, '• ' + x.t, fam === 'small' ? 11 : 12, '#ffffff', false, fam === 'large' ? 2 : 3); B.addSpacer(3); });
  if (tasks.length > max) T(B, '+ ' + (tasks.length - max) + ' autre' + (tasks.length - max > 1 ? 's' : ''), 11, '#9fc3e8', false, 1);
}
w.addSpacer();
if (fam !== 'small') { T(w, '🎤 Dire une tâche à Claude', 12, '#7fc4ff', true, 1, APPNEW); w.addSpacer(2); }
T(w, ok ? ('Mis à jour ' + hm) : 'Hors ligne · données de la dernière synchro', 9, ok ? '#6f8aa6' : '#ffb74d', false, 1);

if (config.runsInWidget) Script.setWidget(w);
else await w.presentMedium();
Script.complete();
