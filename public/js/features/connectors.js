// Connectors (/connectors): one-tap connections. Links/keys only under "Advanced".
import { $, $$, esc, I, api, toast, shell, confirmSheet, sheet, onCleanup } from '../core.js';

const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
const FEED_LABEL = { prayers: ['The 5 daily prayers', 'clock'], islamic: ['Ramadan, Eid & Islamic dates', 'moon'], jummah: ['Jummah every Friday', 'mosque'], bills: ['My bill due dates', 'wallet'], events: ['Meetups I’m going to', 'users'] };
const copy = async (t, msg = 'Copied') => { try { await navigator.clipboard.writeText(t); toast(msg); return true; } catch { prompt('Copy this', t); return false; } };

export async function viewConnectors() {
  const p = shell('Connectors', { back: '/settings' });
  p.innerHTML = '<div class="loading"><span class="spin"></span></div>';
  let alive = true; onCleanup(() => { alive = false; });
  const load = async () => {
    let d, k, h; try { [d, k, h] = await Promise.all([api('/connectors'), api('/connectors/key'), api('/connectors/hooks')]); } catch (e) { p.innerHTML = `<div class="empty"><p>${esc(e.message)}</p></div>`; return; }
    if (!alive) return;
    const W = `${location.origin}/w/${d.token}`, sel = new Set(d.mine.feeds);
    const tile = (id, ic, color, title, sub, status = '') => `<button class="cn-tile" data-open="${id}" style="--c:${color}"><span class="cn-ti">${I[ic] || I.cal}</span><span class="grow"><b>${title}</b><small>${sub}</small></span>${status ? `<span class="cn-on">${I.check} ${status}</span>` : ''}<span class="cn-go">${I.chevron}</span></button>`;
    p.innerHTML = `
      <div class="cn-hero"><span class="cn-ic">${I.link || I.cal}</span><div><b>Connect Shukr</b><p>Put prayer times where you already look — your calendar, your TV or your group chat. One tap, free.</p></div></div>
      ${d.hasLocation ? '' : `<div class="cn-warn">${I.alert}<span>Set your location in <a href="#/prayer">Prayer times</a> first so connections get your local times.</span></div>`}
      <div class="cn-grid">
        ${tile('cal', 'cal', '#1a73e8', 'Calendar', isIOS ? 'Apple, Google or Outlook' : 'Google, Samsung or Outlook', sel.size ? `${sel.size} on` : '')}
        ${tile('tv', 'tv', '#0F766E', 'TV & masjid screen', 'Type a code on your TV — no links')}
        ${tile('chat', 'chat', '#5865F2', 'Discord & Slack', 'Prayer alerts in your group', h.hooks.length ? `${h.hooks.length} on` : '')}
        ${tile('share', 'share', '#E11D48', 'Share prayer times', 'Send today’s card to family')}
        ${tile('voice', 'mic', '#7C3AED', isIOS ? 'Siri & home screen' : 'Google Assistant & home screen', 'Open Shukr by voice or one tap')}
        ${tile('more', 'grid', '#64748B', 'Advanced', 'Sheets, Notion, Zapier, Tasker, API')}
      </div>`;
    $$('[data-open]', p).forEach(b => b.onclick = () => OPEN[b.dataset.open]());

    const OPEN = {
      cal: () => sheet(`<h3>${I.cal} Add to your calendar</h3><p class="cn-mut">Choose what to add. It keeps itself up to date.</p>
        <div class="cn-picks">${Object.keys(FEED_LABEL).map(key => `<label class="cn-pick"><input type="checkbox" value="${key}" ${sel.has(key) || (!sel.size && ['prayers', 'islamic'].includes(key)) ? 'checked' : ''}><span class="cn-pi">${I[FEED_LABEL[key][1]]}</span><span class="grow">${FEED_LABEL[key][0]}</span><i>${I.check}</i></label>`).join('')}</div>
        <p class="cn-mut" style="margin-top:12px">Then tap your calendar:</p>
        <div class="cn-apps">${(isIOS ? [['phone', 'Apple Calendar', '#111'], ['google', 'Google Calendar', '#1a73e8'], ['outlook', 'Outlook', '#0F6CBD']] : [['google', 'Google Calendar', '#1a73e8'], ['phone', isAndroid ? 'Samsung / other calendar' : 'Calendar app', '#111'], ['outlook', 'Outlook', '#0F6CBD']]).map(([a, l, c]) => `<button class="cn-app" data-app="${a}" style="--c:${c}">${l}</button>`).join('')}</div>
        <p class="cn-fine">Your calendar will ask “Add calendar?” — tap Add. That’s it.</p>`, (el, close) => {
        $$('[data-app]', el).forEach(b => b.onclick = async () => {
          const feeds = $$('.cn-pick input', el).filter(x => x.checked).map(x => x.value); if (!feeds.length) return toast('Choose at least one');
          try { await api('/connectors/feeds', { method: 'PUT', body: { feeds } }); } catch (e) { return toast(e.message); }
          const m = d.mine, a = b.dataset.app;
          if (a === 'google') window.open(m.google, '_blank', 'noopener'); else if (a === 'outlook') window.open(m.outlook, '_blank', 'noopener'); else location.href = m.webcal;
          close(); setTimeout(load, 800);
        });
      }),
      tv: () => sheet(`<h3>${I.tv} Prayer times on a TV</h3>
        <ol class="cn-steps big"><li>On the TV, tablet or computer, open the web browser and go to <div class="cn-url">${esc(location.host)}/tv</div></li><li>Type the 6-digit code it shows:</li></ol>
        <input class="input cn-otp" id="tvCode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="Enter code">
        <input class="input" id="tvName" maxlength="60" placeholder="Screen name (optional, e.g. Masjid al-Noor)" style="margin-top:8px">
        <button class="btn accent block" id="tvGo" style="margin-top:10px">Show on TV</button>
        <p class="cn-fine">Works on smart TVs, Fire TV, tablets and computers. The screen remembers it next time.</p>`, (el, close) => {
        const c = $('#tvCode', el); c.oninput = () => { const v = c.value.replace(/\D/g, '').slice(0, 6); c.value = v.length > 3 ? v.slice(0, 3) + ' ' + v.slice(3) : v; };
        $('#tvGo', el).onclick = async () => { const code = c.value.replace(/\D/g, ''); if (code.length !== 6) return toast('Enter the 6 digits on your TV');
          try { await api('/connectors/tv', { body: { code, name: $('#tvName', el).value } }); toast('Done — your TV will show prayer times in a moment'); close(); } catch (e) { toast(e.message); } };
      }),
      chat: () => sheet(`<h3>${I.chat} Discord & Slack</h3><p class="cn-mut">Your group gets “It’s time for Asr” at each prayer and the ayah of the day.</p>
        <div class="cn-seg"><button class="on" data-k="discord">Discord</button><button data-k="slack">Slack</button></div>
        <ol class="cn-steps" id="chSteps"></ol>
        <button class="btn ghost block" id="chPaste">${I.copy} Paste link</button>
        <input class="input" id="chUrl" type="url" placeholder="https://discord.com/api/webhooks/…" maxlength="500" style="margin-top:8px">
        <button class="btn accent block" id="chGo" style="margin-top:8px">Connect</button>
        ${h.hooks.length ? `<div class="cn-hooks">${h.hooks.map(x => `<div class="cn-hook ${x.active ? '' : 'off'}"><span class="cn-tag">${esc(x.kind)}</span><div class="grow"><b>${esc(x.label || x.kind)}</b><small>${x.active ? 'Connected' : 'Paused — link stopped working'}</small></div><button class="cn-ib" data-test="${x.id}" aria-label="Send test">${I.send}</button><button class="cn-ib" data-del="${x.id}" aria-label="Remove">${I.trash}</button></div>`).join('')}</div>` : ''}`, (el, close) => {
        const STEPS = { discord: ['In Discord, open the channel’s <b>⚙ Edit Channel</b>', '<b>Integrations → Webhooks → New Webhook</b>', 'Tap <b>Copy Webhook URL</b>, come back and tap <b>Paste link</b>'],
          slack: ['Open <a href="https://slack.com/apps/A0F7XDUAZ-incoming-webhooks" target="_blank" rel="noopener">Incoming Webhooks</a> → <b>Add to Slack</b>', 'Pick the channel → <b>Add</b>', 'Copy the <b>Webhook URL</b>, come back and tap <b>Paste link</b>'] };
        let kind = 'discord'; const paintSteps = () => { $('#chSteps', el).innerHTML = STEPS[kind].map(s => `<li>${s}</li>`).join(''); }; paintSteps();
        $$('.cn-seg button', el).forEach(b => b.onclick = () => { kind = b.dataset.k; $$('.cn-seg button', el).forEach(x => x.classList.toggle('on', x === b)); $('#chUrl', el).placeholder = kind === 'discord' ? 'https://discord.com/api/webhooks/…' : 'https://hooks.slack.com/services/…'; paintSteps(); });
        $('#chPaste', el).onclick = async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (!/^https:\/\//.test(t)) return toast('Copy the webhook link first'); $('#chUrl', el).value = t; } catch { $('#chUrl', el).focus(); toast('Long-press the box and choose Paste'); } };
        $('#chGo', el).onclick = async () => { const url = $('#chUrl', el).value.trim(); if (!url) return toast('Paste the link first'); const b = $('#chGo', el); b.disabled = true;
          try { const r = await api('/connectors/hooks', { body: { url, label: kind === 'discord' ? 'Discord' : 'Slack' } }); const t = await api(`/connectors/hooks/${r.hook.id}/test`, { body: {} }); toast(t.ok ? 'Connected — check your channel 🎉' : 'Saved, but the test didn’t arrive. Check the link.'); close(); load(); }
          catch (e) { toast(e.message); b.disabled = false; } };
        $$('[data-test]', el).forEach(b => b.onclick = async () => { const t = await api(`/connectors/hooks/${b.dataset.test}/test`, { body: {} }).catch(() => ({})); toast(t.ok ? 'Test sent' : 'Couldn’t deliver — check the link'); });
        $$('[data-del]', el).forEach(b => b.onclick = async () => { await api('/connectors/hooks/' + b.dataset.del, { method: 'DELETE' }); close(); load(); });
      }),
      share: async () => {
        let t = null; try { t = await (await fetch(`${W}/card.svg`)).text(); } catch {}
        sheet(`<h3>${I.share} Share today’s prayer times</h3>${t ? `<img class="cn-img" alt="Today’s prayer times" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(t)}">` : ''}
          <button class="btn accent block" id="shImg">${I.share} Share image</button><button class="btn ghost block" id="shLink" style="margin-top:8px">${I.external} Share live link</button>
          <p class="cn-fine">The live link always shows today’s times — great for a family WhatsApp group.</p>`, (el) => {
          $('#shImg', el).onclick = async () => { try { const png = await svgToPng(t); const f = new File([png], 'prayer-times.png', { type: 'image/png' });
            if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], text: 'Today’s prayer times — from Shukr' }); else { const a = document.createElement('a'); a.href = URL.createObjectURL(png); a.download = 'prayer-times.png'; a.click(); } } catch (e) { if (e.name !== 'AbortError') toast('Couldn’t share the image'); } };
          $('#shLink', el).onclick = async () => { const url = `${W}/prayer`; if (navigator.share) { try { await navigator.share({ title: 'Prayer times', text: 'Today’s prayer times (updates daily):', url }); return; } catch (e) { if (e.name === 'AbortError') return; } } copy(url, 'Link copied'); };
        });
      },
      voice: () => sheet(`<h3>${I.mic} ${isIOS ? 'Siri' : 'Google Assistant'} & home screen</h3>
        <div class="cn-say">${[['prayer', 'Prayer times', 'Today’s times and tracker'], ['dhikr', 'Dhikr counter', 'Start counting'], ['journal/new', 'Write blessings', 'Quick gratitude entry'], ['qibla', 'Qibla', 'Find the direction']].map(([r, t, s]) => `<a class="cn-sayb" href="#/${r}" data-close><b>${t}</b><small>${s}</small><span>${I.external}</span></a>`).join('')}</div>
        <p class="cn-mut">${isIOS ? 'Say <b>“Hey Siri, open Shukr”</b>. For “Hey Siri, next prayer”, use <b>Advanced → API key</b>.' : 'Say <b>“Hey Google, open Shukr”</b>. Press and hold the Shukr icon on your home screen to see quick shortcuts — drag one onto your home screen for one-tap access.'}</p>`, () => {}),
      more: () => sheet(`<h3>${I.grid} Advanced</h3>
        <div class="cn-say">
          <button class="cn-sayb" id="advSheet"><b>Google Sheets</b><small>Copies a formula — paste it in cell A1</small><span>${I.copy}</span></button>
          <button class="cn-sayb" id="advEmbed"><b>Notion / website widget</b><small>Copies the embed link — type /embed in Notion</small><span>${I.copy}</span></button>
          <button class="cn-sayb" id="advRss"><b>Daily ayah & hadith feed</b><small>For Feedly or an RSS bot</small><span>${I.copy}</span></button>
          <button class="cn-sayb" id="advKey"><b>${k.key ? 'New API key' : 'API key'}</b><small>Siri Shortcuts, Zapier, Make, IFTTT, Tasker, Home Assistant</small><span>${I.lock}</span></button>
          <button class="cn-sayb" id="advReset"><b>Reset my private links</b><small>If you shared one by mistake</small><span>${I.retry}</span></button>
        </div><div id="advOut"></div>`, (el, close) => {
        $('#advSheet', el).onclick = () => copy(`=IMPORTDATA("${W}/sheet/prayers.csv?days=90")`, 'Copied — open Google Sheets and paste in A1');
        $('#advEmbed', el).onclick = () => copy(`${W}/prayer`, 'Copied — in Notion type /embed and paste');
        $('#advRss', el).onclick = () => copy(`${location.origin}/feed/daily.rss`, 'Feed link copied');
        $('#advKey', el).onclick = async () => { if (k.key && !(await confirmSheet('Create a new key?', 'The old key stops working.', 'Create', true))) return; const r = await api('/connectors/key', { body: {} }); k.key = { prefix: r.key.slice(0, 10) };
          $('#advOut', el).innerHTML = `<div class="cn-warn">${I.alert}<span>Key copied. Keep it private — it won’t be shown again.</span></div><p class="cn-fine">Use header <code>Authorization: Bearer KEY</code> with <code>${esc(location.origin)}/x/v1/next</code> (spoken answer for Siri), <code>/x/v1/today</code>, <code>/x/v1/prayer</code>, <code>/x/v1/dhikr</code>, <code>/x/v1/journal</code>.</p>`; copy(r.key, 'Key copied'); };
        $('#advReset', el).onclick = async () => { if (!(await confirmSheet('Reset your private links?', 'Calendars, TVs and widgets you connected will need to be added again.', 'Reset', true))) return; await api('/connectors/rotate', { body: {} }); toast('Links reset'); close(); load(); };
      }),
    };
  };
  load();
}

async function svgToPng(svgText) {
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
  await img.decode(); const c = document.createElement('canvas'); c.width = 1200; c.height = 384;
  c.getContext('2d').drawImage(img, 0, 0, 1200, 384); return await new Promise(res => c.toBlob(res, 'image/png'));
}
export const routes = [[/^\/connectors$/, () => viewConnectors(), 'connectors']];
