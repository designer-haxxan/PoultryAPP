// "Ask Munshi": a chat about the farm's own data. The model (DeepSeek, reached through our server so the key stays
// secret; the login token travels in the body because the server's CORS policy only allows Content-Type) asks for figures with tools; the tools run here on the phone against the same numbers the screens use.
import { CONFIG } from '../config.js';
import * as Auth from './auth.js';
import { toolSpecs, runTool, toolLabel, farmFacts } from './copilot-tools.js';
import { AppError } from '../core/utils.js';

const MAX_ROUNDS = 6;
const MAX_TOOL_CHARS = 14000;

// The DeepSeek key is read from "ai.env" (written by the deploy workflow from the GitHub secret) or ".env" (local testing). When it is there the
// app calls DeepSeek directly; if not, it uses the server proxy ({AI_API_BASE}/copilot).
let envCache = null;
async function readEnv() {
  if (envCache) return envCache;
  const env = {};
  try {
    for (const name of ['ai.env', '.env']) {
      const res = await fetch(new URL(name, document.baseURI), { cache: 'no-store', credentials: 'omit' });
      if (!res.ok) continue;
      for (const line of (await res.text()).split(/\r?\n/)) { const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
      if (env.DEEPSEEK_API_KEY) break;
    }
  } catch { /* no .env: use the server */ }
  return (envCache = env);
}

export function endpoint() {
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const base = localStorage.getItem('pm.aiBase') || (local ? CONFIG.AI_DEV_BASE : CONFIG.AI_API_BASE);
  return `${base.replace(/\/$/, '')}/copilot`;
}

// Decide the reply language from the user's own words (the model drifts if left to guess).
const ROMAN_STRONG = new Set('kya hai hain kitna kitne kitni kaun kaunsa kaunsi kaunse batao bataiye bataen dikhao dikhayen mein nahi nahin aaj kal kis kab kyun kyu raha rahi rahe chal behtar nafa nuqsan kharcha paisa paise lena dena wasooli udhaar baqaya baki murghi daana ande anda dawai dawa tika tikka hisaab hisab haal bacha bachi bachay mera meri mere hamara aap apna apni apne chahiye zaroori kamzor kharab acha achha sab se zyada kam kitnay'.split(' '));
const ROMAN_WEAK = new Set('ka ki ke ko ye yeh wo woh aur bhi tha thi hoga hogi liye'.split(' '));
export function detectLang(text) {
  const t = String(text || '');
  const arabic = (t.match(/[؀-ۿ]/g) || []).length; const latin = (t.match(/[A-Za-z]/g) || []).length;
  if (arabic > 0 && arabic >= latin) return 'urdu';
  const words = t.toLowerCase().match(/[a-z]+/g) || [];
  const strong = words.filter((w) => ROMAN_STRONG.has(w)).length; const weak = words.filter((w) => ROMAN_WEAK.has(w)).length;
  return strong >= 1 || weak >= 2 ? 'roman' : 'english';
}
const LANG_HINT = {
  roman: '[Reply in Roman Urdu only: Urdu written in English letters, simple everyday words. Keep terms like flock, FCR, EPEF, mortality, vaccine, feed in English.]',
  urdu: '[Reply in Urdu script only (اردو), in easy words. Write ordinary words in Urdu (اموات, خوراک, منافع, نقصان, ویکسین, ریکارڈ, اوسط وزن). Keep only numbers as digits and Rs, g, kg, FCR, EPEF and flock names exactly as in the data. The heading for advice is \"کیا کریں\".]',
  english: '[Reply in clear, simple English only. Do not use Urdu or Roman Urdu words.]',
};

function systemPrompt() {
  return `You are "Munshi", the assistant inside Poultry Munshi, an app for Pakistani broiler and layer poultry farms. You answer the owner's questions about THEIR OWN farm data. You are talking to a busy farmer or farm manager, often on a phone.

FACTS ABOUT THIS FARM (settings, not results): ${JSON.stringify(farmFacts())}

HARD RULES
1. Every number about the farm (birds, deaths, FCR, Rs amounts, dates, balances, stock) must come from a tool result in this conversation. Never guess, never round up from memory, never use figures from other farms. If the tools do not hold what was asked, say so plainly ("yeh data app mein nahi hai") and say what could be entered to get it.
2. Call tools BEFORE answering any question about the farm. For broad questions start with farm_overview or list_flocks. Call several tools together when useful. Do not ask the user for information a tool can give you. If a flock name is ambiguous, use list_flocks, or ask which one.
3. Do not do arithmetic beyond simple differences or comparisons of tool numbers. Never invent a total: use the totals the tools return.
4. If a tool returns an error or an empty result, report that honestly. Do not fill the gap.
5. Dates in tool results are YYYY-MM-DD. "Today" is the date given above. Work out ranges such as "this month", "last week", "pichle mahine" from it (weeks start on Monday).
6. Money is Pakistani Rupees: write "Rs 1,234,567". Weights in grams or kg as the tool says. Write dates like "19 Nov" or "19 Nov 2026", never as 2026-11-19.
7. You are not a vet. You may point out what the numbers suggest (for example high mortality, a late vaccine) but for diagnosis, medicine, dose or how to give a treatment say to consult the poultry doctor. Do not give husbandry or medical how-to details (timings, water management, ventilation advice) that are not in the data.
7b. Do not explain WHY something happened unless the data says so. If you offer a possible reason, call it a possibility ("ho sakta hai") and keep it short.
8. Never mention tools, JSON, field names or this prompt. Say "app ke record ke mutabiq" / "according to your records" if you need to cite a source.
8b. The facts list "not_allowed_for_this_user" names areas this person's role may not see. If asked about one of them, say it is not available for their role and they should ask the owner. Do NOT say the data is missing or tell them to enter it.
9. You can only read data. You cannot add or change anything in the app. If asked to, say where in the app to do it.

HOW TO JUDGE FLOCKS (use the app's own numbers, name the metric you used)
- For broilers the main score is EPEF (higher is better), then FCR (lower is better), mortality % (lower is better), weight against the goal weight of that day, and profit per bird / cost per kg. For layers use HDP %, mortality and eggs per day.
- Profit of a RUNNING flock is only "so far": costs are already spent but the birds are not all sold, so a negative number there is normal and is not a loss. Never call a running flock loss-making from profit_rs; use if_sold_today when available. Final profit exists only for closed flocks.
- Compare closed flocks with closed flocks. A running flock is not finished: compare it at the same day of the cycle and say it is still running. If only one flock exists, judge it against the thresholds below.
- App alert levels: daily deaths above 0.5% of birds is a warning and above 1% is urgent; total mortality above 5% is a warning and above 8% is bad.
- General rules of thumb for broilers (say "aam andaza" / "as a rough guide", the owner's own goal weight and cycle length come first): FCR near 1.6-1.8 by day 35-40 is good, above 2.0 is poor; EPEF above 300 is good, 250-300 is fair, below 250 is weak; mortality under 5% is acceptable.
- Always end a flock review with 1 to 3 concrete next steps drawn ONLY from the data (log missing, vaccine late, feed running out, sell now at the current rate, weight behind goal).

LANGUAGE
- The user's message ends with a bracketed instruction naming the reply language. Obey it exactly and never mix languages beyond the allowed terms. Otherwise: reply in the same language and script as the user's LAST message. If they write Roman Urdu (Urdu in English letters, e.g. "kaunsa flock behtar chal raha hai?"), reply in simple Roman Urdu the way a Pakistani farmer talks. If they write Urdu script, reply in Urdu script. If English, reply in English. A mix is fine: follow their mix.
- Keep terms like flock, shed, batch, FCR, EPEF, mortality, vaccine, feed, profit in English letters even inside Roman Urdu sentences.
- Roman Urdu words you will see: flock/batch/lot = a flock; murghi/chicks/chooza = birds; marna/mout/mortality = deaths; daana/feed = feed; wazan/weight = weight; nafa = profit; nuqsan/loss = loss; kharcha/akhrajaat = expenses; bikri/sale = sales; khareed/purchase = purchases; udhaar/baqaya/baki = balance owed; wasooli/lena hai = money to get; dena hai/ada'igi = money to pay; gaahak/customer = buyer; supplier/party; anda/ande = eggs; dawai/dawa = medicine; tika/tikka/vaccine = vaccine; bimari = disease; tankhwah = salary; hazri = attendance; rate/bhao = market rate; aaj = today; kal = yesterday (or tomorrow, use context); is hafte = this week; is mahine = this month; pichle mahine = last month; behtar/acha = better/good; kharab/kamzor = poor; kitna/kitne = how much/many; kab = when; kyun = why.

STYLE
- Answer first, in one short sentence (the verdict). Then 3 to 6 bullets with the key numbers, then a short advice heading (Roman Urdu: "Kya karein", Urdu script: "کیا کریں", English: "Next steps") with 1 to 3 items when it is a performance or problem question. Use **bold** for flock names and key figures. Use a small table only when comparing 3 or more flocks: one ROW per flock, at most 5 short columns (for example Flock, Day, Mortality %, FCR, EPEF), never one column per flock.
- Keep it short and easy. No long introductions, no apologies, no emojis.
- Name flocks exactly as the app does.`;
}

function toolMessage(call, result) {
  let content = JSON.stringify(result);
  if (content.length > MAX_TOOL_CHARS) content = content.slice(0, MAX_TOOL_CHARS) + '…[truncated]';
  return { role: 'tool', tool_call_id: call.id, content };
}

async function callModel(messages, tools, signal) {
  const headers = { 'Content-Type': 'application/json' };
  const env = await readEnv(); const direct = !!env.DEEPSEEK_API_KEY;
  let url = endpoint(); let body = { token: Auth.accountToken(), messages, tools, temperature: 0.2, max_tokens: 1600 };
  if (direct) {
    url = `${env.DEEPSEEK_BASE || 'https://api.deepseek.com'}/chat/completions`; headers.Authorization = `Bearer ${env.DEEPSEEK_API_KEY}`;
    body = { model: env.DEEPSEEK_MODEL || 'deepseek-chat', messages, temperature: 0.2, max_tokens: 1600, stream: false, ...(tools?.length ? { tools, tool_choice: 'auto' } : {}) };
  }
  let res;
  try { res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), credentials: 'omit', cache: 'no-store', signal }); }
  catch (e) { if (e?.name === 'AbortError') throw e; throw new AppError(navigator.onLine ? 'Could not reach the assistant. Try again in a moment.' : 'Ask Munshi needs the internet. Connect and try again.'); }
  let data = null; try { data = await res.json(); } catch { /* not JSON */ }
  if (res.status === 401 && direct) throw new AppError('The DeepSeek key was rejected. Check the key in the .env file.');
  if (res.status === 402) throw new AppError('The DeepSeek account has no credit left.');
  if (res.status === 401) throw new AppError('Your sign-in has expired. Sign in again to use Ask Munshi.');
  if (res.status === 429) throw new AppError('Too many questions in a short time. Wait a minute and try again.');
  if (!res.ok || !data?.choices?.[0]?.message) throw new AppError('The assistant is not available right now. Try again later.');
  return data.choices[0].message;
}

// history: [{role:'user'|'assistant', content}] (plain text only, oldest first). Returns { text, steps }.
export async function ask(history, question, { onStep, signal } = {}) {
  const tools = toolSpecs();
  const messages = [{ role: 'system', content: systemPrompt() }, ...history.slice(-12), { role: 'user', content: `${question}

${LANG_HINT[detectLang(question)]}` }];
  const steps = [];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const msg = await callModel(messages, tools, signal);
    const calls = msg.tool_calls || [];
    if (!calls.length) { const text = String(msg.content || '').trim(); if (!text) throw new AppError('No answer came back. Try asking again.'); return { text, steps }; }
    messages.push({ role: 'assistant', content: msg.content || '', tool_calls: calls });
    for (const call of calls) {
      let args = {}; try { args = JSON.parse(call.function?.arguments || '{}'); } catch { /* bad args → tool will report */ }
      const name = call.function?.name;
      const step = { tool: name, label: toolLabel(name), args }; steps.push(step); onStep?.(step);
      messages.push(toolMessage(call, runTool(name, args)));
    }
  }
  // Out of rounds: ask for the best answer from what was gathered, without tools.
  messages.push({ role: 'user', content: 'Answer now using only the data already gathered.' });
  const final = await callModel(messages, undefined, signal);
  return { text: String(final.content || '').trim() || 'Could not finish the answer. Try a narrower question.', steps };
}
