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
const nextEv = evs.find(e => (e.e || e.s) > hm);
const tasks = plans
  .filter(p => p.level === 'day')
  .map(p => { const c = cards[String(p.id)]; return { t: p.title || (c && c.title) || '(sans titre)', o: p.order || 99, arch: !!(c && c.arch) }; })
  .filter(x => !x.arch)
  .sort((a, b) => a.o - b.o);
const urgent = Object.values(cards).filter(c => c && c.col === 'urgent' && !c.arch).length;

const fam = config.widgetFamily || 'medium';
const max = fam === 'small' ? 2 : (fam === 'medium' ? 3 : 8);
const w = new ListWidget();
w.backgroundColor = new Color('#12263a');
w.url = APP;
w.refreshAfterDate = new Date(Date.now() + 15 * 60000);
w.setPadding(12, 14, 10, 14);

const dt = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const head = w.addText((fam === 'small' ? '' : 'Aujourd\'hui · ') + dt.charAt(0).toUpperCase() + dt.slice(1));
head.font = Font.boldSystemFont(fam === 'small' ? 12 : 13); head.textColor = new Color('#9fc3e8'); head.lineLimit = 1;
w.addSpacer(4);

const ev = w.addText(nextEv ? ('🗓 ' + nextEv.s + ' ' + nextEv.t) : '🗓 Plus de rendez-vous aujourd\'hui');
ev.font = Font.semiboldSystemFont(fam === 'small' ? 12 : 14); ev.textColor = Color.white(); ev.lineLimit = 2;
if (nextEv && nextEv.loc && fam !== 'small') {
  const l = w.addText(nextEv.loc); l.font = Font.systemFont(11); l.textColor = new Color('#9fc3e8'); l.lineLimit = 1;
}
w.addSpacer(6);

if (urgent > 0) {
  const u = w.addText('🔴 ' + urgent + ' urgent' + (urgent > 1 ? 's' : ''));
  u.font = Font.boldSystemFont(12); u.textColor = new Color('#ff8a80');
  w.addSpacer(3);
}

if (!tasks.length) {
  const n = w.addText('Rien de prévu dans le Workflow du jour');
  n.font = Font.systemFont(12); n.textColor = new Color('#c8d6e5'); n.lineLimit = 2;
} else {
  tasks.slice(0, max).forEach(x => {
    const t = w.addText('• ' + x.t);
    t.font = Font.systemFont(fam === 'small' ? 11 : 13); t.textColor = Color.white(); t.lineLimit = fam === 'large' ? 2 : 1;
    w.addSpacer(2);
  });
  if (tasks.length > max) {
    const m = w.addText('+ ' + (tasks.length - max) + ' autre' + (tasks.length - max > 1 ? 's' : ''));
    m.font = Font.systemFont(11); m.textColor = new Color('#9fc3e8');
  }
}
w.addSpacer();
const f = w.addText(ok ? ('Mis à jour ' + hm) : ('Hors ligne · données de la dernière synchro'));
f.font = Font.systemFont(9); f.textColor = ok ? new Color('#6f8aa6') : new Color('#ffb74d');

if (config.runsInWidget) Script.setWidget(w);
else await w.presentMedium();
Script.complete();
