// "More": every page the signed-in person is allowed to open, grouped, with a few app actions.
import * as UI from '../core/ui.js';
import { esc } from '../core/utils.js';
import { CONFIG } from '../config.js';
import * as Auth from '../services/auth.js';

const $ = window.jQuery;
const SHORT = { ask: 'Chat about your flocks and money',  health: 'Vaccines and health problems', stock: 'Feed, fuel and medicine left', money: 'Sales, purchases and expenses', parties: 'Buyers and suppliers', accounts: 'Cash, bank and munshi cash', partners: 'Investors and profit share',
  team: 'Attendance and salary', assets: 'Sheds, generators, equipment', rates: 'Broiler and egg rates', reports: 'Tables you can print or open in Excel', settings: 'Farm, team, language, lists', backup: 'Save or restore your data', flocks: 'Running and closed flocks', daily: 'Deaths, feed and weight' };
const SECTIONS = ['Farm', 'Money', 'Team', 'Insights', 'Admin'];

export default {
  live: false,
  async render(el) {
    const A = await import('../app.js'); const $el = $(el);
    const items = Object.entries(A.routeInfo).filter(([name, r]) => r[4] && name !== 'more' && A.canOpen(name));
    $el.html(`${UI.pageHeader('More')}
      ${SECTIONS.map((sec) => { const list = items.filter(([, r]) => r[4] === sec); return list.length ? `<h2 class="sec-title">${esc(sec)}</h2><div class="list-card mb-3">${list.map(([name, r]) => `<a class="list-row" href="#/${name}"><span class="ico y"><i class="bi bi-${r[3]}"></i></span>
        <div class="main"><div class="title">${esc(r[1])}</div><div class="sub">${esc(SHORT[name] || '')}</div></div><i class="bi bi-chevron-right text-muted-2"></i></a>`).join('')}</div>` : ''; }).join('')}
      <h2 class="sec-title">App</h2><div class="list-card mb-3">
        <button class="list-row act-lang"><span class="ico b"><i class="bi bi-translate"></i></span><div class="main"><div class="title">اردو / English</div><div class="sub">Change the language</div></div></button>
        ${A.canInstall() ? '<button class="list-row act-install"><span class="ico g"><i class="bi bi-download"></i></span><div class="main"><div class="title">Install on this phone</div><div class="sub">Works offline, opens like an app</div></div></button>' : ''}
        <button class="list-row act-out"><span class="ico r"><i class="bi bi-box-arrow-right"></i></span><div class="main"><div class="title">Sign out</div><div class="sub">${esc(Auth.user()?.name || '')} · ${esc(Auth.ROLES[Auth.user()?.role] || '')}</div></div></button></div>
      <div class="text-center small text-muted-2 mb-4">${esc(CONFIG.APP_NAME)} ${esc(CONFIG.APP_VERSION)}<br>Your data stays on this phone. Take a backup often.</div>`);
    $el.on('click', '.act-lang', () => A.toggleLanguage());
    $el.on('click', '.act-install', () => A.promptInstall());
    $el.on('click', '.act-out', () => { Auth.logout(); location.reload(); });
  },
};
