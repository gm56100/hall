/**
 * Écrans de l'établissement – serveur de l'appli de gestion des diapos.
 * Halls Mexique (LP), Japon (LEGT), Canada (collège) et selfs : chacun a ses diapos ; « Établissement » = tous les écrans.
 *
 * À coller dans la feuille « programme » : Extensions > Apps Script.
 * L'appli (https://gm56100.github.io/hall/admin.html) lit et écrit la feuille par ce script.
 * Le diffuseur, lui, continue de lire la feuille publiée : rien ne change pour la TV.
 */

// 1) Ton code administrateur : il donne accès à tous les écrans.
const CODE_ADMIN = 'change-moi';

// 2) Codes administrateur par écran : seulement les diapos de cet écran et celles de tout l'établissement.
//    Vide = pas d'administrateur pour cet écran.
const CODE_ADMIN_LEGT = '';           // hall Japon (lycée général)
const CODE_ADMIN_COLLEGE = '';        // hall Canada (collège)
const CODE_ADMIN_SELF = '';           // écrans des selfs

// 3) Code demandé aux collègues pour proposer une diapo. Vide = pas de code.
const CODE_COLLEGUES = '';

// 4) Codes de la vie scolaire : ils donnent accès seulement à la liste « Merci de passer à la vie scolaire » de leur hall.
const CODE_VIESCO = 'vie-scolaire';   // hall Mexique (LP)
const CODE_VIESCO_LEGT = '';          // hall Japon (LEGT). Vide = pas de liste LEGT.
const CODE_VIESCO_COLLEGE = '';       // hall Canada (collège). Vide = pas de liste collège.
// (pas de vie scolaire aux selfs)

// 5) Sécurité : après BLOCAGE_ESSAIS codes faux en BLOCAGE_MIN minutes, plus aucun code n'est vérifié pendant BLOCAGE_MIN minutes.
//    Chaque code faux fait aussi attendre 2 secondes. Les propositions et images venant du formulaire sont limitées par heure.
const BLOCAGE_ESSAIS = 20;
const BLOCAGE_MIN = 15;
const MAX_PROPOSITIONS_HEURE = 40;
const MAX_PPT_HEURE = 10;
const MAX_IMAGES_HEURE = 80;
const MAX_VIDEOS_HEURE = 10;
// Journal des changements : onglet créé tout seul (date, action, écran, accès utilisé). Jamais de nom d'élève.
const ONGLET_JOURNAL = 'Journal';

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
  ['sector', 'Secteur',    h => h.includes('secteur')],
  ['days',   'Jours',      h => h.startsWith('jour')],            // « lun,mer,ven » ; vide = tous les jours
  ['hours',  'Heures',     h => h.startsWith('heure')],           // « 08:00-10:00 » ; vide = toute la journée
];

// ---------- Secteurs : LP (hall Mexique), LEGT (hall Japon), COLLEGE (hall Canada), SELF (selfs), Établissement (tous) ----------
// Case vide = LP (les diapos d'avant la colonne Secteur restent au hall Mexique).
// Une diapo peut passer sur plusieurs écrans : « LP, COLLEGE » ; les quatre = « Établissement ».
const ETAB = 'Établissement';
const HALLS_ = ['LP', 'LEGT', 'COLLEGE', 'SELF'];
function oneHall_(n) {
  if (/legt|general|japon/.test(n)) return 'LEGT';
  if (/college|canada/.test(n)) return 'COLLEGE';
  if (/self|cantine|restau/.test(n)) return 'SELF';
  return 'LP';
}
function hallsOf_(v) {
  const n = norm_(v);
  if (/etab|tous|commun|deux/.test(n)) return HALLS_.slice();
  const set = new Set(n.split(/[,;+\/&]|\bet\b/).map(x => x.trim()).filter(Boolean).map(oneHall_));
  return set.size ? HALLS_.filter(h => set.has(h)) : ['LP'];
}
function sectorOf_(v) { const h = hallsOf_(v); return h.length === HALLS_.length ? ETAB : h.join(', '); }
function hallOf_(v) { return oneHall_(norm_(v)); }
// Rôle donné par le code : 'all' (tous les écrans), 'LEGT', 'COLLEGE', 'SELF', ou '' (pas administrateur)
// Un même code peut servir à plusieurs écrans : c'est alors l'adresse utilisée (asked) qui choisit l'écran.
function pick_(code, asked, list) {
  if (!code) return '';
  const m = list.filter(x => x[1] && code === x[1]).map(x => x[0]);
  const a = asked ? hallOf_(asked) : '';
  return m.includes(a) ? a : (m[0] || '');
}
function role_(code, asked) {
  if (!code) return '';
  if (CODE_ADMIN && code === CODE_ADMIN) return 'all';
  return pick_(code, asked, [['LEGT', CODE_ADMIN_LEGT], ['COLLEGE', CODE_ADMIN_COLLEGE], ['SELF', CODE_ADMIN_SELF]]);
}
// Écran donné par un code vie scolaire (même règle si un code sert à plusieurs écrans)
function vsHall_(code, asked) {
  return pick_(code, asked, [['LP', CODE_VIESCO], ['LEGT', CODE_VIESCO_LEGT], ['COLLEGE', CODE_VIESCO_COLLEGE]]);
}
function hallFor_(role, asked) { return role === 'all' ? hallOf_(asked) : role; }
function visible_(sector, hall) { return sector === ETAB || hallsOf_(sector).includes(hall); }

function doGet(e) {
  // ?action=csv : le programme pour le diffuseur, sans le délai de « Publier sur le Web » (annonces urgentes)
  if (e && e.parameter && e.parameter.action === 'csv') {
    const sh = sheet_();
    const v = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), Math.max(sh.getLastColumn(), 1)).getDisplayValues();
    const csv = v.map(r => r.map(c => /[",\n\r]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c).join(',')).join('\n');
    return ContentService.createTextOutput(csv).setMimeType(ContentService.MimeType.CSV);
  }
  // ?action=viesco&secteur=LEGT : la liste des élèves attendus à la vie scolaire (affichée dans le hall)
  if (e && e.parameter && e.parameter.action === 'viesco') return out_(Object.assign({ ok: true }, getVS_(hallOf_(e.parameter.secteur))));
  // ?action=actuslp : les derniers articles « Lycée Pro » du site du lycée (le navigateur de la TV n'a pas le droit de les lire lui-même)
  if (e && e.parameter && e.parameter.action === 'actuslp') return out_(actusJo_('actuslp'));
  if (e && e.parameter && e.parameter.action === 'actuslegt') return out_(actusJo_('actuslegt'));   // lycée général et technologique
  // ?action=video&id=…&part=0 : une vidéo déposée, transmise à l'écran par morceaux (il la lit tout seul, sans le lecteur de Drive)
  if (e && e.parameter && e.parameter.action === 'video') return out_(video_(String(e.parameter.id || ''), Number(e.parameter.part) || 0));
  return out_({ ok: true, app: 'hall-mexique', version: 10, video: true, actuslp: true, actuslegt: true, securite: true, secteurs: true, creneaux: true, multi: true, halls: ['LP', 'LEGT', 'COLLEGE', 'SELF'] });
}

function doPost(e) {
  try {
    const q = JSON.parse(e.postData.contents || '{}');
    // Trop de mauvais codes récemment : on ne vérifie plus aucun code pendant un moment
    if (q.code && locked_()) return out_({ ok: false, error: 'Trop d\'essais de code incorrects : accès bloqué ' + BLOCAGE_MIN + ' minutes.' });
    const role = role_(q.code, q.secteur), admin = !!role, hall = hallFor_(role, q.secteur);
    const needs = ['login', 'list', 'save', 'viesco'].includes(q.action) || (CODE_COLLEGUES && ['propose', 'upload', 'ppt'].includes(q.action));
    const okCode = admin || !!vsHall_(q.code) || (CODE_COLLEGUES && q.code === CODE_COLLEGUES);
    if (needs && q.code && !okCode) fail_();
    if (q.action === 'login') return out_({ ok: admin, role, secteur: hall, error: admin ? '' : 'Code administrateur incorrect.' });
    if (q.action === 'list') {
      if (!admin) return out_({ ok: false, error: 'Code administrateur incorrect.' });
      return out_(Object.assign({ ok: true, role, secteur: hall }, read_(hall)));
    }
    if (q.action === 'save') {
      if (!admin) return out_({ ok: false, error: 'Code administrateur incorrect.' });
      return withLock_(() => { const r = save_(q.rows || [], q.hash, hall, role); journalSave_(r, q.rows || [], hall, role); return r; });
    }
    if (q.action === 'propose') {
      if (!admin && CODE_COLLEGUES && q.code !== CODE_COLLEGUES) return out_({ ok: false, error: 'Code collègue incorrect.' });
      const bad = checkPropose_(q.row || {}); if (bad) return out_({ ok: false, error: bad });
      if (!admin && !quota_('props', MAX_PROPOSITIONS_HEURE)) return out_({ ok: false, error: 'Trop de propositions en peu de temps : réessaie dans une heure.' });
      return withLock_(() => { const r = propose_(q.row || {}); journal_('Proposition', sectorOf_(q.row.sector), admin ? accessName_(role) : 'formulaire collègues', String(q.row.type || '') + ' · ' + String(q.row.by || '').slice(0, 60) + (q.row.title ? ' · ' + String(q.row.title).slice(0, 80) : '')); return r; });
    }
    if (q.action === 'upload') {
      if (!admin && CODE_COLLEGUES && q.code !== CODE_COLLEGUES) return out_({ ok: false, error: 'Code incorrect.' });
      const vid = isMp4_(q.data);
      if (vid && !admin && !quota_('videos', MAX_VIDEOS_HEURE)) return out_({ ok: false, error: 'Trop de vidéos déposées en peu de temps : réessaie dans une heure.' });
      if (!vid && !admin && !quota_('uploads', MAX_IMAGES_HEURE)) return out_({ ok: false, error: 'Trop d\'images déposées en peu de temps : réessaie dans une heure.' });
      const r = upload_(q); if (r.ok) journal_(vid ? 'Vidéo déposée' : 'Image déposée', '', admin ? accessName_(role) : 'formulaire collègues', String(q.name || '').slice(0, 80)); return out_(r);
    }
    if (q.action === 'ppt') {
      if (!admin && CODE_COLLEGUES && q.code !== CODE_COLLEGUES) return out_({ ok: false, error: 'Code incorrect.' });
      if (!admin && !quota_('ppt', MAX_PPT_HEURE)) return out_({ ok: false, error: 'Trop de PowerPoint déposés en peu de temps : réessaie dans une heure.' });
      const r = ppt_(q); if (r.ok) journal_('PowerPoint converti', '', admin ? accessName_(role) : 'formulaire collègues', String(q.name || '').slice(0, 80)); return out_(r);
    }
    if (q.action === 'needcode') return out_({ ok: true, colleagues: !!CODE_COLLEGUES, multi: true });
    if (q.action === 'viesco') {
      const vh = admin ? hall : vsHall_(q.code, q.secteur);
      if (vh === 'SELF') return out_({ ok: false, error: 'Pas de vie scolaire aux selfs.' });
      if (!vh) return out_({ ok: false, error: 'Code incorrect.' });
      if (q.op) journal_('Vie scolaire', vh, admin ? accessName_(role) : 'code vie scolaire', ({ add: 'un nom ajouté', remove: 'un nom retiré', clear: 'liste vidée' })[q.op] || q.op);   // jamais le nom de l'élève
      return withLock_(() => out_(Object.assign({ ok: true }, q.op ? setVS_(vh, q.op, q.name) : getVS_(vh))));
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
    if (i < 0 && create && k !== 'ts') {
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
// hall : 'LP', 'LEGT', 'COLLEGE' ou 'SELF' → seulement les diapos de ce hall et celles de tout l'établissement ; rien = toutes
function read_(hall) {
  const sh = sheet_();
  const { C, width } = columns_(sh, false);
  const vals = data_(sh, width);
  const g = (r, k) => C[k] >= 0 ? r[C[k]] : '';
  const rows = [];
  vals.forEach((r, i) => {
    if (!r.some(v => v !== '' && v !== false)) return;            // ligne vide (ou case décochée seule)
    const sector = sectorOf_(g(r, 'sector'));
    if (hall && !visible_(sector, hall)) return;
    rows.push({
      row: i,
      ts: g(r, 'ts') instanceof Date ? g(r, 'ts').toISOString() : String(g(r, 'ts') || ''),
      type: String(g(r, 'type') || ''), title: String(g(r, 'title') || ''), text: String(g(r, 'text') || ''),
      url: String(g(r, 'url') || ''), dur: g(r, 'dur') === '' ? '' : Number(g(r, 'dur')) || '',
      start: fmtDate_(g(r, 'start')), end: fmtDate_(g(r, 'end')),
      active: C.active < 0 ? true : (g(r, 'active') === true || /^(true|vrai|oui|x|1)$/i.test(String(g(r, 'active')))),
      by: String(g(r, 'by') || ''), sector,
      days: String(g(r, 'days') || ''), hours: hoursStr_(g(r, 'hours')),
    });
  });
  return { rows, hash: hash_(vals), sheet: sh.getName(), creneaux: true, multi: true };
}

// ---------- Écriture ----------
function toDate_(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : '';
}
// Jours : « lun,mar,mer,jeu,ven,sam,dim » (ordre de la semaine, sans doublon) ; vide = tous les jours
const JOURS_ = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
function daysStr_(v) {
  const n = norm_(v), d = JOURS_.filter(j => n.includes(j));
  return d.length === 7 ? '' : d.join(',');
}
// Heures : « 08:00-10:00 » ; vide = toute la journée
function hoursStr_(v) {
  if (v instanceof Date) return '';
  const m = String(v || '').match(/(\d{1,2})[:h](\d{2})?\s*[-–à]\s*(\d{1,2})[:h]?(\d{2})?/);
  if (!m) return '';
  const f = (h, mi) => ('0' + Math.min(+h, 24)).slice(-2) + ':' + ('0' + (+mi || 0)).slice(-2);
  return f(m[1], m[2]) + '-' + f(m[3], m[4]);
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
  if (it.sector != null) set('sector', sectorOf_(it.sector));
  if (it.days != null) set('days', daysStr_(it.days));
  if (it.hours != null) set('hours', hoursStr_(it.hours));
  return base;
}
// items : toutes les diapos du hall (son secteur + Établissement), dans l'ordre voulu.
// Les diapos des autres écrans ne sont pas touchées et gardent leur place.
function save_(items, hash, hall, role) {
  const sh = sheet_();
  let { C, width } = columns_(sh, false);
  const before = data_(sh, width);
  if (hash && hash !== hash_(before)) {
    return out_({ ok: false, conflict: true, error: 'La feuille a été modifiée entre-temps (nouvelle proposition, ou l\'autre hall a enregistré ?). Recharge la liste puis refais tes changements.' });
  }
  ({ C, width } = columns_(sh, true));
  const cur = data_(sh, width);
  const filled = (r) => r.some(v => v !== '' && v !== false);
  const mine = (r) => visible_(sectorOf_(C.sector >= 0 ? r[C.sector] : ''), hall);
  const queue = items.map(it => {
    const sector = it.sector != null && visible_(sectorOf_(it.sector), hall) ? sectorOf_(it.sector) : hall;   // jamais vers l'autre hall
    const own = it.row != null && cur[it.row] && mine(cur[it.row]);
    const base = own ? cur[it.row].slice() : new Array(width).fill('');
    if (!own && C.ts >= 0) base[C.ts] = new Date();
    return fill_(base, C, Object.assign({}, it, { sector }));
  });
  const rows = [];
  for (const r of cur) {
    if (!filled(r)) continue;
    if (!mine(r)) rows.push(r);                    // autre hall : inchangée, à sa place
    else if (queue.length) rows.push(queue.shift());
  }
  rows.push(...queue);
  const gone = C.url >= 0 ? cur.filter(r => filled(r) && mine(r)).map(r => String(r[C.url] || '')) : [];
  write_(sh, C, width, rows, cur.length);
  trashUnused_(gone, C.url >= 0 ? rows.map(r => String(r[C.url] || '')) : []);
  return out_(Object.assign({ ok: true, role, secteur: hall }, read_(hall)));
}
function write_(sh, C, width, rows, oldCount) {
  const total = Math.max(oldCount, rows.length);
  if (total > 0) sh.getRange(2, 1, total, width).clearContent();
  if (oldCount > rows.length) sh.getRange(rows.length + 2, 1, oldCount - rows.length, width).clearDataValidations();
  if (!rows.length) return;
  if (C.active >= 0) sh.getRange(2, C.active + 1, rows.length, 1).insertCheckboxes();
  sh.getRange(2, 1, rows.length, width).setValues(rows);
  for (const k of ['start', 'end']) if (C[k] >= 0) sh.getRange(2, C[k] + 1, rows.length, 1).setNumberFormat('dd/MM/yyyy');
  for (const k of ['days', 'hours']) if (C[k] >= 0) sh.getRange(2, C[k] + 1, rows.length, 1).setNumberFormat('@');
}
// Images déposées par l'appli (dossier DOSSIER_IMAGES) qui ne servent plus à aucune diapo : mises à la corbeille du Drive
// (récupérables 30 jours). Les images venues d'ailleurs (autre dossier, autre propriétaire, autre site) ne sont jamais touchées.
function driveId_(url) {
  const m = String(url || '').match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=|thumbnail\?(?:[^#]*&)?id=)([\w-]{20,})/);
  return m ? m[1] : '';
}
function trashUnused_(oldUrls, newUrls) {
  const keep = new Set(newUrls.map(driveId_).filter(Boolean));
  const ids = [...new Set(oldUrls.map(driveId_).filter(id => id && !keep.has(id)))];
  for (const id of ids) {
    try {
      const f = DriveApp.getFileById(id);
      if (f.isTrashed() || f.getOwner().getEmail() !== Session.getEffectiveUser().getEmail()) continue;
      let inFolder = false;
      for (const it = f.getParents(); it.hasNext();) if (it.next().getName() === DOSSIER_IMAGES) inFolder = true;
      if (inFolder) f.setTrashed(true);
    } catch (err) {}   // fichier introuvable ou pas à nous : on laisse
  }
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
  const row = fill_(base, C, Object.assign({}, it, { active: false, sector: sectorOf_(it.sector) }));
  if (C.active >= 0) sh.getRange(n + 2, C.active + 1).insertCheckboxes();
  sh.getRange(n + 2, 1, 1, width).setValues([row]);
  for (const k of ['start', 'end']) if (C[k] >= 0) sh.getRange(n + 2, C[k] + 1).setNumberFormat('dd/MM/yyyy');
  return out_({ ok: true });
}

// ---------- Images : rangées dans un dossier Drive partagé « lecture avec le lien » ----------
// PowerPoint -> PDF. Demande le service « Drive API » (éditeur › Services › + › Drive API › Ajouter).
// Le fichier est converti dans une présentation Google provisoire, mise à la corbeille juste après.
function ppt_(q) {
  if (typeof Drive === 'undefined') return { ok: false, error: 'Conversion PowerPoint pas encore activée (service « Drive API » à ajouter au script).' };
  const bytes = Utilities.base64Decode(String(q.data || ''));
  if (bytes.length > 20 * 1024 * 1024) return { ok: false, error: 'PowerPoint trop lourd (20 Mo max).' };
  const x = (i) => (bytes[i] + 256) % 256;
  const pptx = x(0) === 0x50 && x(1) === 0x4B, ppt = x(0) === 0xD0 && x(1) === 0xCF;   // on regarde le contenu, pas le nom
  if (!pptx && !ppt) return { ok: false, error: 'Ce fichier n\'est pas un PowerPoint.' };
  const name = 'Conversion ' + String(q.name || 'PowerPoint').replace(/[\\\/]/g, '_').slice(0, 80), gs = 'application/vnd.google-apps.presentation';
  const blob = Utilities.newBlob(bytes, pptx ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation' : 'application/vnd.ms-powerpoint', name);
  let id = '';
  try {
    id = (Drive.Files.create ? Drive.Files.create({ name: name, mimeType: gs }, blob) : Drive.Files.insert({ title: name, mimeType: gs }, blob, { convert: true })).id;
    return { ok: true, pdf: Utilities.base64Encode(DriveApp.getFileById(id).getAs('application/pdf').getBytes()) };
  } catch (err) {
    return { ok: false, error: 'Google n\'a pas pu convertir ce PowerPoint (protégé ou trop lourd ?).' };
  } finally {
    if (id) try { DriveApp.getFileById(id).setTrashed(true); } catch (err) {}
  }
}
// Vidéo MP4 : on regarde le début du fichier (« ftyp »), pas son nom
function isMp4_(data) {
  const b = Utilities.base64Decode(String(data || '').slice(0, 64));
  return b.length >= 8 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;
}
// ---------- Actus du lycée pro et du LEGT : pages publiques du site, relue une fois par heure au plus ----------
const SITE_STJO = 'https://www.st-joseph-lorient.org/', MOIS_ = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
// Le lycée pro a sa catégorie sur le site, pas le LEGT : on lit les 4 dernières pages d'actualités et on trie sur les mots du titre et du résumé.
// Le jour où le site a une catégorie « lycée général… », ses articles sont pris d'office.
const ACTUS_ = {
  actuslp: { pages: ['actualites/category/lycee-pro/'], garde: (cats, t) => cats.indexOf('lycee-pro') >= 0 },
  actuslegt: { pages: ['actualites/', 'actualites/page/2/', 'actualites/page/3/', 'actualites/page/4/'], garde: (cats, t) => cats.some(c => /general|technologique|legt/.test(c)) || (cats.indexOf('lycee-pro') < 0 && LEGT_OUI_.test(t) && !LEGT_NON_.test(t)) }
};
const LEGT_OUI_ = /lycéen|\bLEGT\b|STI2D|SEMIL|lycée général|(première|1 ?[èe]re|1re|seconde|2 ?n?de|terminale|bac)s? (générale?|technologique)/i;
const LEGT_NON_ = /bacs? pro|lycée pro|\bCAP\b|collégien|prépa métiers/i;
function texte_(h) {
  const E = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', ccedil: 'ç', oelig: 'œ' };
  return String(h || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (m, x) => String.fromCodePoint(parseInt(x, 16))).replace(/&#(\d+);/g, (m, x) => String.fromCodePoint(Number(x))).replace(/&(\w+);/g, (m, x) => E[x] || m)
    .replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1').trim();
}
function listeJo_(html, garde) {
  const out = [];
  for (const a of html.match(/<article id="post-[\s\S]*?<\/article>/g) || []) {
    const g = (re) => (a.match(re) || [])[1] || '';
    const url = g(/entry-title"><a href="([^"]+)"/), dm = texte_(g(/entry-meta">([\s\S]*?)<\/div>/)).match(/(\d{1,2})\S* (\S+) (\d{4})/), m = dm ? MOIS_.indexOf(dm[2].toLowerCase()) : -1;
    if (url.indexOf(SITE_STJO) !== 0 || m < 0) continue;
    const titre = texte_(g(/rel="bookmark">([\s\S]*?)<\/a>/)), debut = texte_(g(/entry-excerpt">([\s\S]*?)<\/div>/));
    if (!garde((g(/class="([^"]+)"/).match(/category-[\w-]+/g) || []).map(x => x.slice(9)), titre + ' ' + debut)) continue;
    out.push({ t: titre, p: debut, d: dm[3] + '-' + ('0' + (m + 1)).slice(-2) + '-' + ('0' + dm[1]).slice(-2), img: g(/(?:data-bg|src)="([^"]+\.(?:jpe?g|png|webp))"/i), url: url });
  }
  return out;
}
// Début du texte d'un article (la liste du site n'en donne que dix mots)
function corpsLP_(html) {
  html = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ');
  const i = html.search(/class="[^"]*entry-content/); if (i < 0) return '';
  const p = (html.slice(i).split(/<\/article>|<footer/)[0].match(/<(p|h[2-6])[\s>][\s\S]*?<\/\1>/g) || []).map(texte_).filter(x => x.length > 1);   // certains articles sont écrits en « titres »
  return p.join(' ').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 700);
}
function actusJo_(quoi) {
  const c = CacheService.getScriptCache(), hit = c.get(quoi), A = ACTUS_[quoi]; if (hit) return JSON.parse(hit);
  let r;
  try {
    let news = [];
    for (let i = 0; i < A.pages.length && news.length < 6; i++) {
      const page = UrlFetchApp.fetch(SITE_STJO + A.pages[i], { muteHttpExceptions: true });
      if (page.getResponseCode() !== 200) { if (news.length) break; throw new Error('le site du lycée a répondu ' + page.getResponseCode()); }
      news = news.concat(listeJo_(page.getContentText('UTF-8'), A.garde).filter(n => !news.some(x => x.url === n.url)));
    }
    news = news.slice(0, 6);
    if (!news.length) throw new Error('aucun article trouvé');
    for (const n of news) {
      const k = 'lp_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, n.url));
      let txt = c.get(k);
      if (!txt) {
        try { const a = UrlFetchApp.fetch(n.url, { muteHttpExceptions: true }); txt = a.getResponseCode() === 200 ? corpsLP_(a.getContentText('UTF-8')) : ''; } catch (err) { txt = ''; }
        if (txt) c.put(k, txt, 21600);
      }
      if (txt) n.p = txt;
      n.p = n.p.replace(/https?:\/\/\S+\s*/g, '');
      delete n.url;
    }
    r = { ok: true, news: news }; c.put(quoi, JSON.stringify(r), 3600);
  } catch (err) {
    r = { ok: false, error: String(err && err.message || err) }; c.put(quoi, JSON.stringify(r), 600);   // on n'insiste pas : nouvel essai dans 10 min
  }
  return r;
}

// Seulement les vidéos MP4 rangées dans le dossier des diapos : jamais un autre fichier du Drive
function video_(id, part) {
  const TAILLE = 4 * 1024 * 1024;
  let f;
  try { f = DriveApp.getFileById(id); } catch (err) { return { ok: false, error: 'vidéo introuvable' }; }
  let dedans = false;
  for (const p = f.getParents(); p.hasNext();) if (p.next().getName() === DOSSIER_IMAGES) dedans = true;
  if (!dedans || f.isTrashed() || f.getMimeType() !== 'video/mp4') return { ok: false, error: 'vidéo introuvable' };
  const bytes = f.getBlob().getBytes(), parts = Math.max(1, Math.ceil(bytes.length / TAILLE));
  if (part < 0 || part >= parts) return { ok: false, error: 'morceau inconnu' };
  return { ok: true, parts: parts, data: Utilities.base64Encode(bytes.slice(part * TAILLE, (part + 1) * TAILLE)) };
}
function upload_(q) {
  const data = String(q.data || ''), vid = isMp4_(data), poids = data.length * 3 / 4;
  if (vid && poids > 21 * 1024 * 1024) return { ok: false, error: 'Vidéo trop lourde (20 Mo max).' };
  if (!vid && poids > 15 * 1024 * 1024) return { ok: false, error: 'Image trop lourde (15 Mo max).' };
  const bytes = Utilities.base64Decode(data);
  const mime = vid ? 'video/mp4' : imageMime_(bytes);   // on regarde le contenu du fichier, pas seulement son nom
  if (!mime) return { ok: false, error: 'Seules les images (JPEG, PNG, GIF, WebP) et les vidéos MP4 sont acceptées.' };
  q.mime = mime;
  const it = DriveApp.getFoldersByName(DOSSIER_IMAGES);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(DOSSIER_IMAGES);
  const name = String(q.name || 'image').replace(/[\\\/]/g, '_');
  const file = folder.createFile(Utilities.newBlob(bytes, String(q.mime || 'image/jpeg'), name));
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    if (!vid) return { ok: false, error: "Le fichier est enregistré dans ton Drive, mais Google refuse de le partager « avec le lien » (règle de l'établissement ?). La TV ne pourra pas l'afficher." };
  }
  return { ok: true, url: 'https://drive.google.com/file/d/' + file.getId() + '/view', id: file.getId(), folder: folder.getUrl() };
}

// ---------- Liste vie scolaire (gardée dans le script, vidée chaque nuit) ----------
function todayVS_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd'); }
// Une liste par hall : « viesco » (LP, comme avant), « viesco_LEGT », « viesco_COLLEGE »
function keyVS_(hall) { return hall === 'LP' ? 'viesco' : 'viesco_' + hall; }
function getVS_(hall) {
  let d = {};
  try { d = JSON.parse(PropertiesService.getScriptProperties().getProperty(keyVS_(hall)) || '{}'); } catch (err) {}
  if (d.day !== todayVS_()) d = { names: [], day: todayVS_(), at: '' };   // nouvelle journée : liste vide
  return { names: d.names || [], day: d.day, at: d.at || '', secteur: hall };
}
function setVS_(hall, op, name) {
  const d = getVS_(hall);
  name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (op === 'add' && name && !d.names.some(n => n.toLowerCase() === name.toLowerCase()) && d.names.length < 60) d.names.push(name);
  if (op === 'remove') d.names = d.names.filter(n => n !== name);
  if (op === 'clear') d.names = [];
  d.at = new Date().toISOString();
  PropertiesService.getScriptProperties().setProperty(keyVS_(hall), JSON.stringify(d));
  return d;
}

// ---------- Sécurité ----------
function locked_() { return CacheService.getScriptCache().get('lock') === '1'; }
function fail_() {
  const c = CacheService.getScriptCache();
  const n = Number(c.get('fails') || 0) + 1;
  c.put('fails', String(n), BLOCAGE_MIN * 60);
  if (n >= BLOCAGE_ESSAIS) {
    c.put('lock', '1', BLOCAGE_MIN * 60); c.remove('fails');
    journal_('⚠️ Blocage', '', '', n + ' codes faux en moins de ' + BLOCAGE_MIN + ' min : accès bloqué ' + BLOCAGE_MIN + ' min');
  }
  Utilities.sleep(2000);
}
// Compteur par heure (propositions, images). Renvoie false quand la limite est atteinte.
function quota_(key, max) {
  const c = CacheService.getScriptCache(), k = key + '_' + Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyyMMddHH');
  const n = Number(c.get(k) || 0);
  if (n >= max) return false;
  c.put(k, String(n + 1), 3700);
  return true;
}
const TYPES_PROPOSES_ = ['image', 'video', 'youtube', 'page web', 'annonce'];
function checkPropose_(it) {
  if (!TYPES_PROPOSES_.includes(norm_(it.type))) return 'Type de diapo non accepté.';
  const url = String(it.url || '');
  if (url && !/^https:\/\//i.test(url) && !/^opt:[a-z0-9=;_-]*$/i.test(url)) return 'Le lien doit commencer par https://';
  if (String(it.title || '').length > 200 || String(it.text || '').length > 8000 || String(it.by || '').length > 60 || url.length > 2000) return 'Texte trop long.';
  return '';
}
function imageMime_(b) {
  const x = (i) => (b[i] + 256) % 256;
  if (b.length < 12) return '';
  if (x(0) === 0xFF && x(1) === 0xD8 && x(2) === 0xFF) return 'image/jpeg';
  if (x(0) === 0x89 && x(1) === 0x50 && x(2) === 0x4E && x(3) === 0x47) return 'image/png';
  if (x(0) === 0x47 && x(1) === 0x49 && x(2) === 0x46) return 'image/gif';
  if (x(0) === 0x52 && x(1) === 0x49 && x(2) === 0x46 && x(3) === 0x46 && x(8) === 0x57 && x(9) === 0x45 && x(10) === 0x42 && x(11) === 0x50) return 'image/webp';
  return '';
}
function accessName_(role) { return role === 'all' ? 'code admin général' : role ? 'code admin ' + ({ LEGT: 'hall Japon', COLLEGE: 'hall Canada', SELF: 'selfs' })[role] : ''; }

// ---------- Journal ----------
function journal_(action, ecran, acces, detail) {
  try {
    const ss = SpreadsheetApp.getActive();
    let sh = ss.getSheetByName(ONGLET_JOURNAL);
    if (!sh) {
      sh = ss.insertSheet(ONGLET_JOURNAL);
      sh.appendRow(['Date', 'Action', 'Écran', 'Accès utilisé', 'Détail']);
      sh.setFrozenRows(1); sh.getRange(1, 1, 1, 5).setFontWeight('bold'); sh.setColumnWidth(5, 420);
    }
    const name = !ecran ? '' : ecran === ETAB ? 'Tous les écrans' : hallsOf_(ecran).map(h => ({ LP: 'Hall Mexique', LEGT: 'Hall Japon', COLLEGE: 'Hall Canada', SELF: 'Selfs' })[h]).join(' + ');
    sh.insertRowAfter(1);   // le plus récent en haut
    sh.getRange(2, 1, 1, 5).setValues([[new Date(), action, name, acces, String(detail || '')]]).setFontWeight('normal');
    if (sh.getMaxRows() > 3000) sh.deleteRows(3001, sh.getMaxRows() - 3000);
  } catch (err) {}   // le journal ne doit jamais empêcher d'enregistrer
}
function journalSave_(res, rows, hall, role) {
  try {
    const j = JSON.parse(res.getContent());
    if (!j.ok) return;
    const on = rows.filter(r => r.active).length;
    const urg = rows.filter(r => r.active && /urgen/i.test(String(r.type || ''))).length;
    journal_('Enregistrement', hall, accessName_(role), rows.length + ' diapos dont ' + on + ' à l\'écran' + (urg ? ' · 🚨 ' + urg + ' annonce urgente' : ''));
  } catch (err) {}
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
  for (const q of ['actuslp', 'actuslegt']) { const a = actusJo_(q); Logger.log(q + ' : ' + (a.ok ? a.news.length + ' articles lus.' : a.error)); }   // demande aussi l'accès à Internet
}
