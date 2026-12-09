// "Ask Munshi": chat about the farm's own data (Roman Urdu, Urdu or English). See services/copilot.js.
import * as UI from '../core/ui.js';
import { esc } from '../core/utils.js';
import { pref } from '../core/settings.js';
import * as Copilot from '../services/copilot.js';

const $ = window.jQuery;
const KEY = 'pm.askChat';

const SUGGEST = [
  'Kaunsa flock sab se behtar chal raha hai?',
  'Is mahine ka nafa kitna hai?',
  'Kis se kitna paisa lena hai?',
  'Feed kitne din ka bacha hai?',
  'Kaun si vaccine due hai?',
  'Aaj ka kya haal hai? Kya dekhna zaroori hai?',
];

let chat = (() => { try { return JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch { return []; } })();
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(chat.slice(-40))); } catch { /* full */ } };

// Small safe markdown: the text is escaped first, then **bold**, lists, headings and tables are shaped.
function md(text) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const lines = String(text).replace(/\r/g, '').split('\n'); const out = []; let list = null; let table = null;
  const flush = () => {
    if (list) { out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; }
    if (table) {
      const rows = table.filter((r) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(r)).map((r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
      if (rows.length) out.push(`<div class="md-table"><table><thead><tr>${rows[0].map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      table = null;
    }
  };
  for (const raw of lines) {
    const l = raw.trimEnd();
    if (/^\s*\|.*\|\s*$/.test(l)) { if (list) flush(); (table ||= []).push(l); continue; }
    if (table) flush();
    let m;
    if ((m = l.match(/^\s*[-*•]\s+(.*)$/))) { if (list?.tag !== 'ul') { flush(); list = { tag: 'ul', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = l.match(/^\s*\d+[.)]\s+(.*)$/))) { if (list?.tag !== 'ol') { flush(); list = { tag: 'ol', items: [] }; } list.items.push(m[1]); continue; }
    flush();
    if ((m = l.match(/^#{1,4}\s+(.*)$/))) out.push(`<h4>${inline(m[1])}</h4>`);
    else if (l.trim()) out.push(`<p>${inline(l)}</p>`);
  }
  flush();
  return out.join('');
}

const plain = (t) => String(t).replace(/\*\*/g, '').replace(/^#+\s*/gm, '');

function bubble(m) {
  if (m.role === 'user') return `<div class="chat-msg me" data-no-tr><div class="bub">${esc(m.content)}</div></div>`;
  const used = (m.steps || []).length ? `<div class="used">${[...new Set(m.steps.map((s) => s.label))].map((l) => `<span>${esc(l)}</span>`).join('')}</div>` : '';
  if (m.error) return `<div class="chat-msg bot err"><div class="bub"><i class="bi bi-exclamation-triangle me-1"></i>${esc(m.content)}</div></div>`;
  return `<div class="chat-msg bot" data-no-tr><div class="bub md">${md(m.content)}</div>${used}<div class="acts"><button class="btn btn-sm btn-link act-wa" data-i="${m.i}"><i class="bi bi-whatsapp"></i> WhatsApp</button><button class="btn btn-sm btn-link act-copy" data-i="${m.i}"><i class="bi bi-clipboard"></i> Copy</button></div></div>`;
}

async function consent() {
  if (pref.get('aiConsent')) return true;
  const ok = await UI.confirmDialog('Ask Munshi uses an AI service (DeepSeek). To answer a question, the app sends the figures that question needs (for example flock results, money totals, and the names of flocks and parties) to that service through our server. Your full records are not uploaded, and nothing is shared when you are not using Ask Munshi. Continue?', { title: 'Before you start', okLabel: 'I agree' });
  if (ok) pref.set('aiConsent', true);
  return ok;
}

export default {
  live: false,
  async render(el) {
    const $el = $(el);
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    $el.html(`${UI.pageHeader('Ask Munshi', '<button class="btn btn-light btn-sm act-clear"><i class="bi bi-arrow-counterclockwise"></i> New chat</button>')}
      <div class="chat" id="chat">
        <div class="chat-empty" ${chat.length ? 'hidden' : ''}><div class="ico"><i class="bi bi-chat-heart"></i></div>
          <h2>Ask about your farm</h2><p>Type in Roman Urdu, Urdu or English. Munshi reads your own records and answers.</p>
          <div class="sugg">${SUGGEST.map((s) => `<button class="sg" data-q="${esc(s)}" data-no-tr>${esc(s)}</button>`).join('')}</div></div>
        <div class="chat-list">${chat.map(bubble).join('')}</div>
        <div class="chat-working" hidden><span class="dots"><i></i><i></i><i></i></span><span class="wk-text">Reading your records…</span></div>
      </div>
      <form class="chat-input" autocomplete="off">
        ${SR ? '<button type="button" class="btn btn-light btn-icon mic" aria-label="Speak"><i class="bi bi-mic"></i></button>' : ''}
        <textarea rows="1" maxlength="600" placeholder="Apna sawal likhein…" aria-label="Your question"></textarea>
        <button class="btn btn-primary btn-icon send" aria-label="Send"><i class="bi bi-send-fill"></i></button>
      </form>`);

    const $list = $el.find('.chat-list'); const $work = $el.find('.chat-working'); const $ta = $el.find('textarea'); let busy = false; let ctrl = null;
    const toEnd = () => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
    const grow = () => { $ta[0].style.height = 'auto'; $ta[0].style.height = Math.min(130, $ta[0].scrollHeight) + 'px'; };
    const setBusy = (b) => { busy = b; $el.find('.send').prop('disabled', b); $work.prop('hidden', !b); if (b) $work.find('.wk-text').text('Reading your records…'); };

    async function send(q) {
      q = String(q || '').trim(); if (!q || busy) return;
      if (!(await consent())) return;
      $el.find('.chat-empty').prop('hidden', true);
      const history = chat.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content }));
      chat.push({ role: 'user', content: q, i: chat.length }); $list.append(bubble(chat[chat.length - 1]));
      $ta.val(''); grow(); setBusy(true); toEnd(); ctrl = new AbortController();
      try {
        const { text, steps } = await Copilot.ask(history, q, { signal: ctrl.signal, onStep: (s) => $work.find('.wk-text').text(`${s.label}…`) });
        chat.push({ role: 'assistant', content: text, steps, i: chat.length });
      } catch (e) {
        if (e?.name === 'AbortError') { setBusy(false); return; }
        console.error(e); chat.push({ role: 'assistant', content: e.message || 'Something went wrong.', error: true, i: chat.length });
      }
      save(); $list.append(bubble(chat[chat.length - 1])); setBusy(false); toEnd();
    }

    $el.on('click', '.sg', function () { send(this.dataset.q); });
    $el.on('submit', '.chat-input', (e) => { e.preventDefault(); send($ta.val()); });
    $ta.on('input', grow).on('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send($ta.val()); } });
    $el.on('click', '.act-clear', () => { ctrl?.abort(); chat = []; save(); $list.empty(); $el.find('.chat-empty').prop('hidden', false); setBusy(false); });
    $el.on('click', '.act-copy', async function () { try { await navigator.clipboard.writeText(plain(chat[this.dataset.i]?.content || '')); UI.toast('Copied'); } catch { UI.toast('Could not copy', 'warning'); } });
    $el.on('click', '.act-wa', function () { window.open(`https://wa.me/?text=${encodeURIComponent(plain(chat[this.dataset.i]?.content || ''))}`, '_blank', 'noopener'); });
    if (SR) {
      let rec = null;
      $el.on('click', '.mic', function () {
        if (rec) { rec.stop(); return; }
        rec = new SR(); rec.lang = 'ur-PK'; rec.interimResults = false; const $b = $(this).addClass('on');
        rec.onresult = (ev) => { $ta.val(($ta.val() ? $ta.val() + ' ' : '') + ev.results[0][0].transcript); grow(); };
        rec.onend = () => { rec = null; $b.removeClass('on'); }; rec.onerror = () => { rec = null; $b.removeClass('on'); };
        try { rec.start(); } catch { rec = null; $b.removeClass('on'); }
      });
    }
    if (chat.length) setTimeout(() => window.scrollTo(0, document.body.scrollHeight), 50);
  },
  destroy() { /* chat is kept in sessionStorage */ },
};
