/**
 * Hall Mexique – serveur de l'appli de gestion des diapos.
 *
 * À coller dans la feuille « programme » : Extensions > Apps Script.
 * L'appli (https://gm56100.github.io/hall-mexique/admin.html) lit et écrit la feuille par ce script.
 * Le diffuseur, lui, continue de lire la feuille publiée : rien ne change pour la TV.
 */

// 1) Choisis ton code administrateur (il protège l'enregistrement du programme).
const CODE_ADMIN = 'change-moi';

// 2) Code demandé aux collègues pour proposer une diapo. Vide = pas de code.
const CODE_COLLEGUES = '';

// 3) Code de la vie scolaire : il donne accès seulement à la liste « Merci de passer à la vie scolaire ».
const CODE_VIESCO = 'vie-scolaire';

// Onglet lu par le diffuseur (celui qui est publié). Sinon : l'onglet qui a une colonne « Actif ».
const ONGLET_ID = 1771415386;
const DOSSIER_IMAGES = 'Hall Mexique – images';

// Colonnes reconnues (même logique que le diffuseur : le nom suffit, l'ordre n'a pas d'importance)
const COLS = [
  ['ts',     'Horodateur', h => h.includes('horodat')],
  ['type',   'Type',       h => h === 'type' || h.startsWith('type')],
  ['title',  'Titre',      h => h.includes('titre')],
  ['text',   'Texte',      h => h.includes('texte') || h.includes('message')],
  ['url',    'Lien',       h => h.includes('lien') || h.includes('url') || h.includes('adresse')],
  ['dur',    'Durée (s)',  h => h.includes('duree')],
  ['start',  'Début',      h => h.includes('debut')],
  ['end',    'Fin',        h => /\bfin\b/.test(h)],
  ['active', 'Actif',      h => h.includes('actif') || h.includes('valid')],
  ['by',     'Proposé par',h => h.includes('propos')],
];

function doGet(e) {
  // ?action=csv : le programme pour le diffuseur, sans le délai de « Publier sur le Web » (annonces urgentes)
  if (e && e.parameter && e.parameter.action === 'csv') {
    const sh = sheet_();
    const v = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), Math.max(sh.getLastColumn(), 1)).getDisplayValues();
    const csv = v.map(r => r.map(c => /[",\n\r]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c).join(',')).join('\n');
    return ContentService.createTextOutput(csv).setMimeType(ContentService.MimeType.CSV);
  }
  // ?action=viesco : la liste des élèves attendus à la vie scolaire (affichée dans le hall)
  if (e && e.parameter && e.parameter.action === 'viesco') return out_(Object.assign({ ok: true }, getVS_()));
  return out_({ ok: true, app: 'hall-mexique', version: 3 });
}

function doPost(e) {
  try {
    const q = JSON.parse(e.postData.contents || '{}');
    const admin = q.code === CODE_ADMIN && CODE_ADMIN !== '';
    if (q.action === 'login') return out_({ ok: admin, error: admin ? '' : 'Code administrateur incorrect.' });
    if (q.action === 'list') {
      if (!admin) return out_({ ok: false, error: 'Code administrateur incorrect.' });
      return out_(Object.assign({ ok: true }, read_()));
    }
    if (q.action === 'save') {
      if (!admin) return out_({ ok: false, error: 'Code administrateur incorrect.' });
      return withLock_(() => save_(q.rows || [], q.hash));
    }
    if (q.action === 'propose') {
      if (!admin && CODE_COLLEGUES && q.code !== CODE_COLLEGUES) return out_({ ok: false, error: 'Code collègue incorrect.' });
      return withLock_(() => propose_(q.row || {}));
    }
    if (q.action === 'upload') {
      if (!admin && CODE_COLLEGUES && q.code !== CODE_COLLEGUES) return out_({ ok: false, error: 'Code incorrect.' });
      return out_(upload_(q));
    }
    if (q.action === 'needcode') return out_({ ok: true, colleagues: !!CODE_COLLEGUES });
    if (q.action === 'viesco') {
      if (!admin && !(CODE_VIESCO && q.code === CODE_VIESCO)) return out_({ ok: false, error: 'Code incorrect.' });
      return withLock_(() => out_(Object.assign({ ok: true }, q.op ? setVS_(q.op, q.name) : getVS_())));
    }
    return out_({ ok: false, error: 'Action inconnue.' });
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  }
}

// ---------- Lecture ----------
function sheet_() {
  const ss = SpreadsheetApp.getActive();
  const byId = ss.getSheets().filter(s => s.getSheetId() === ONGLET_ID)[0];
  if (byId) return byId;
  for (const s of ss.getSheets()) {
    if (s.getLastColumn() && s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(norm_).some(h => h.includes('actif'))) return s;
  }
  return ss.getSheets()[0];
}
function norm_(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}
// Repère les colonnes ; ajoute celles qui manquent (Actif, Proposé par…) à droite
function columns_(sh, create) {
  let last = Math.max(sh.getLastColumn(), 1);
  const head = sh.getRange(1, 1, 1, last).getValues()[0].map(norm_);
  const C = {};
  for (const [k, label, test] of COLS) {
    let i = head.findIndex(test);
    if (i < 0 && create && (k === 'active' || k === 'by' || k === 'type' || k === 'title' || k === 'text' || k === 'url' || k === 'dur' || k === 'start' || k === 'end')) {
      i = head.length; head.push(norm_(label)); sh.getRange(1, i + 1).setValue(label); last = i + 1;
    }
    C[k] = i;
  }
  return { C, width: Math.max(last, head.length) };
}
function data_(sh, width) {
  const n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, width).getValues() : [];
}
function fmtDate_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const s = String(v || '').trim();
  const m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
  if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}
function hash_(values) {
  const b = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(values));
  return Utilities.base64Encode(b);
}
function read_() {
  const sh = sheet_();
  const { C, width } = columns_(sh, false);
  const vals = data_(sh, width);
  const g = (r, k) => C[k] >= 0 ? r[C[k]] : '';
  const rows = [];
  vals.forEach((r, i) => {
    if (!r.some(v => v !== '' && v !== false)) return;            // ligne vide (ou case décochée seule)
    rows.push({
      row: i,
      ts: g(r, 'ts') instanceof Date ? g(r, 'ts').toISOString() : String(g(r, 'ts') || ''),
      type: String(g(r, 'type') || ''), title: String(g(r, 'title') || ''), text: String(g(r, 'text') || ''),
      url: String(g(r, 'url') || ''), dur: g(r, 'dur') === '' ? '' : Number(g(r, 'dur')) || '',
      start: fmtDate_(g(r, 'start')), end: fmtDate_(g(r, 'end')),
      active: C.active < 0 ? true : (g(r, 'active') === true || /^(true|vrai|oui|x|1)$/i.test(String(g(r, 'active')))),
      by: String(g(r, 'by') || ''),
    });
  });
  return { rows, hash: hash_(vals), sheet: sh.getName() };
}

// ---------- Écriture ----------
function toDate_(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : '';
}
function fill_(base, C, it) {
  const set = (k, v) => { if (C[k] >= 0) base[C[k]] = v; };
  set('type', String(it.type || ''));
  set('title', String(it.title || ''));
  set('text', String(it.text || ''));
  set('url', String(it.url || ''));
  set('dur', it.dur === '' || it.dur == null || isNaN(Number(it.dur)) ? '' : Number(it.dur));
  set('start', toDate_(it.start));
  set('end', toDate_(it.end));
  set('active', !!it.active);
  if (it.by != null) set('by', String(it.by || ''));
  return base;
}
function save_(items, hash) {
  const sh = sheet_();
  let { C, width } = columns_(sh, false);
  const before = data_(sh, width);
  if (hash && hash !== hash_(before)) {
    return out_({ ok: false, conflict: true, error: 'La feuille a été modifiée entre-temps (nouvelle proposition ?). Recharge la liste puis refais tes changements.' });
  }
  ({ C, width } = columns_(sh, true));
  const cur = data_(sh, width);
  const rows = items.map(it => {
    const base = it.row != null && cur[it.row] ? cur[it.row].slice() : new Array(width).fill('');
    if (it.row == null && C.ts >= 0) base[C.ts] = new Date();
    return fill_(base, C, it);
  });
  write_(sh, C, width, rows, cur.length);
  const r = read_();
  return out_(Object.assign({ ok: true }, r));
}
function write_(sh, C, width, rows, oldCount) {
  const total = Math.max(oldCount, rows.length);
  if (total > 0) sh.getRange(2, 1, total, width).clearContent();
  if (oldCount > rows.length) sh.getRange(rows.length + 2, 1, oldCount - rows.length, width).clearDataValidations();
  if (!rows.length) return;
  if (C.active >= 0) sh.getRange(2, C.active + 1, rows.length, 1).insertCheckboxes();
  sh.getRange(2, 1, rows.length, width).setValues(rows);
  for (const k of ['start', 'end']) if (C[k] >= 0) sh.getRange(2, C[k] + 1, rows.length, 1).setNumberFormat('dd/MM/yyyy');
}
function propose_(it) {
  const sh = sheet_();
  const { C, width } = columns_(sh, true);
  const cur = data_(sh, width);
  // dernière ligne réellement remplie (on ignore les cases à cocher vides)
  let n = cur.length;
  while (n > 0 && !cur[n - 1].some(v => v !== '' && v !== false)) n--;
  const base = new Array(width).fill('');
  if (C.ts >= 0) base[C.ts] = new Date();
  const row = fill_(base, C, Object.assign({}, it, { active: false }));
  if (C.active >= 0) sh.getRange(n + 2, C.active + 1).insertCheckboxes();
  sh.getRange(n + 2, 1, 1, width).setValues([row]);
  for (const k of ['start', 'end']) if (C[k] >= 0) sh.getRange(n + 2, C[k] + 1).setNumberFormat('dd/MM/yyyy');
  return out_({ ok: true });
}

// ---------- Images : rangées dans un dossier Drive partagé « lecture avec le lien » ----------
function upload_(q) {
  const bytes = Utilities.base64Decode(String(q.data || ''));
  if (bytes.length > 15 * 1024 * 1024) return { ok: false, error: 'Image trop lourde (15 Mo max).' };
  const it = DriveApp.getFoldersByName(DOSSIER_IMAGES);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(DOSSIER_IMAGES);
  const name = String(q.name || 'image').replace(/[\\\/]/g, '_');
  const file = folder.createFile(Utilities.newBlob(bytes, String(q.mime || 'image/jpeg'), name));
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    return { ok: false, error: "L'image est enregistrée dans ton Drive, mais Google refuse de la partager « avec le lien » (règle de l'établissement ?). La TV ne pourra pas l'afficher." };
  }
  return { ok: true, url: 'https://drive.google.com/file/d/' + file.getId() + '/view', id: file.getId(), folder: folder.getUrl() };
}

// ---------- Liste vie scolaire (gardée dans le script, vidée chaque nuit) ----------
function todayVS_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd'); }
function getVS_() {
  let d = {};
  try { d = JSON.parse(PropertiesService.getScriptProperties().getProperty('viesco') || '{}'); } catch (err) {}
  if (d.day !== todayVS_()) d = { names: [], day: todayVS_(), at: '' };   // nouvelle journée : liste vide
  return { names: d.names || [], day: d.day, at: d.at || '' };
}
function setVS_(op, name) {
  const d = getVS_();
  name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (op === 'add' && name && !d.names.some(n => n.toLowerCase() === name.toLowerCase()) && d.names.length < 60) d.names.push(name);
  if (op === 'remove') d.names = d.names.filter(n => n !== name);
  if (op === 'clear') d.names = [];
  d.at = new Date().toISOString();
  PropertiesService.getScriptProperties().setProperty('viesco', JSON.stringify(d));
  return d;
}

// ---------- Outils ----------
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Lance cette fonction une fois depuis l'éditeur (bouton ▶ Exécuter) pour donner les autorisations.
function autoriser() {
  Logger.log(read_().rows.length + ' diapos lues dans « ' + sheet_().getName() + ' ».');
  DriveApp.getRootFolder();
}
