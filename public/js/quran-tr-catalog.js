// Quran translation catalog + picker. The catalog (/data/quran-translations.json) lists editions only;
// texts are streamed at read time (fawazahmed0/quran-api via jsDelivr, Quran Foundation API) and credited — never re-hosted.
import { $, $$, esc, escAttr, I, loadJSON, sheet } from './core.js';

// Built-in options that are not in the JSON catalog (bundled Clear Quran + Quran Foundation streams).
const QF_CREDIT = ' · Quran data provided by Quran Foundation';
const BUILTIN = [
  { id: 'en.clearquran', lang: 'English', native: 'English', name: 'The Clear Quran — Dr. Talal Itani', credit: 'The Clear Quran — Dr. Talal Itani (CC BY-ND)', dir: 'ltr' },
  ...[['qf:20', 'Saheeh International'], ['qf:85', 'M.A.S. Abdel Haleem'], ['qf:22', 'Abdullah Yusuf Ali'], ['qf:84', 'Mufti Taqi Usmani'], ['qf:149', 'Fadel Soliman (Bridges)'], ['qf:203', 'Al-Hilali & Khan'], ['qf:95', 'Abul Ala Maududi (Tafhim)']]
    .map(([id, name]) => ({ id, lang: 'English', native: 'English', name, credit: name + QF_CREDIT, dir: 'ltr' })),
  ...[['qf:234', 'Urdu', 'اردو', 'Fatah Muhammad Jalandhari', 'rtl'], ['qf:54', 'Urdu', 'اردو', 'Maulana Muhammad Junagarhi', 'rtl'], ['qf:229', 'Tamil', 'தமிழ்', 'Sheikh Omar Sharif bin Abdul Salam', 'ltr'], ['qf:33', 'Indonesian', 'Bahasa Indonesia', 'Indonesian Islamic Affairs Ministry', 'ltr'], ['qf:39', 'Malay', 'Bahasa Melayu', 'Abdullah Muhammad Basmeih', 'ltr'], ['qf:161', 'Bengali', 'বাংলা', 'Taisirul Quran', 'ltr'], ['qf:77', 'Turkish', 'Türkçe', 'Diyanet İşleri', 'ltr'], ['qf:31', 'French', 'Français', 'Muhammad Hamidullah', 'ltr'], ['qf:83', 'Spanish', 'Español', 'Sheikh Isa Garcia', 'ltr'], ['qf:27', 'German', 'Deutsch', 'Frank Bubenheim & Nadeem Elyas', 'ltr'], ['qf:45', 'Russian', 'Русский', 'Elmir Kuliev', 'ltr'], ['qf:122', 'Hindi', 'हिन्दी', 'Maulana Azizul Haque al-Umari', 'ltr']]
    .map(([id, lang, native, name, dir]) => ({ id, lang, native, name, credit: name + QF_CREDIT, dir })),
];
const PICKTHALL = { id: 'en.pickthall', lang: 'English', native: 'English', name: 'Marmaduke Pickthall (public domain)', credit: 'Marmaduke Pickthall (1930, public domain)', dir: 'ltr' };
let byId = new Map([[PICKTHALL.id, PICKTHALL], ...BUILTIN.map(t => [t.id, t])]);
let list = null;

export async function loadCatalog() {
  if (list) return list;
  let cat = [];
  try { cat = await loadJSON('/data/quran-translations.json'); } catch {}
  const pick = cat.find(t => t.id === 'en.pickthall') || PICKTHALL;
  list = [pick, ...BUILTIN, ...cat.filter(t => t.id !== 'en.pickthall' && t.source === 'fawaz' && /^[a-z0-9-]+$/.test(t.edition || ''))];
  byId = new Map(list.map(t => [t.id, t]));
  return list;
}
export const isCatalogId = id => byId.has(id);
// Sync after loadCatalog(); before that, built-ins still resolve and unknown ids fall back to Pickthall's credit.
export function creditFor(id) {
  const t = byId.get(id);
  if (t) return t.credit || t.name;
  if (String(id).startsWith('fawaz:')) return 'via fawazahmed0/quran-api';
  return PICKTHALL.credit;
}
export const dirFor = id => (byId.get(id)?.dir === 'rtl' ? 'rtl' : 'ltr');
export const trLabel = id => { const t = byId.get(id); return t ? (t.lang === 'English' || t.lang === 'Transliteration' ? t.name : `${t.lang} — ${t.name}`) : PICKTHALL.name; };

function groups(all, q, currentId) {
  q = q.trim().toLowerCase();
  const m = new Map();
  all.filter(t => t.id === currentId || !q || `${t.lang} ${t.native || ''} ${t.name} ${t.edition || t.id}`.toLowerCase().includes(q))
    .forEach(t => { if (!m.has(t.lang)) m.set(t.lang, []); m.get(t.lang).push(t); });
  const rank = l => (l === 'English' ? 0 : l === 'Transliteration' ? 2 : 1);
  return [...m].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}

// Opens a searchable, language-grouped picker. onPick(id) is called with the chosen id ('' when allowNone and "None" is tapped).
export async function openTranslationPicker(currentId, onPick, opts = {}) {
  const all = await loadCatalog();
  const nLang = new Set(all.map(t => t.lang).filter(l => l !== 'Transliteration')).size;
  sheet(`<h3>${esc(opts.title || 'Choose a translation')}</h3>
    <input class="input" id="qtcQ" type="search" placeholder="Search language or translator" aria-label="Search translations">
    <div class="faint small" style="margin:6px 0 8px">${all.length} editions in ${nLang} languages. Streamed from their sources and credited; needs internet on first load.</div>
    <div id="qtcList" class="qtc-list"></div>`, (sh, close) => {
    const draw = q => {
      const gs = groups(all, q, currentId);
      $('#qtcList', sh).innerHTML = (opts.allowNone && !q ? `<button class="qtc-item${!currentId ? ' on' : ''}" data-id=""><div class="grow"><div class="qtc-n">None</div></div>${!currentId ? I.check : ''}</button>` : '')
        + (gs.length ? gs.map(([lang, items]) => `<div class="qtc-lang">${esc(lang)}${items[0].native && items[0].native !== lang ? ` · <span dir="auto">${esc(items[0].native)}</span>` : ''}</div>`
          + items.map(t => `<button class="qtc-item${t.id === currentId ? ' on' : ''}" data-id="${escAttr(t.id)}" ${t.id === currentId ? 'aria-current="true"' : ''}><div class="grow"><div class="qtc-n" dir="auto">${esc(t.name)}</div><div class="qtc-c">${esc(t.credit || t.name)}</div></div>${t.id === currentId ? I.check : ''}</button>`).join('')).join('')
          : '<div class="faint small" style="padding:12px 0">No translations match.</div>');
      $$('[data-id]', sh).forEach(b => b.onclick = () => { close(); onPick(b.dataset.id); });
    };
    draw('');
    $('#qtcQ', sh).oninput = e => draw(e.target.value);
    setTimeout(() => $('.qtc-item.on', sh)?.scrollIntoView({ block: 'center' }), 60);
  });
}
