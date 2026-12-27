const MONTHS = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const FIXED = [['fin','Financiamento','bill'],['cond','Condomínio','bill'],['luz','Luz','bill'],['iptu','IPTU','bill']];
const FLOW = [['pix','PIX','bill'],['cc','Cartão de Crédito','bill'],['res','Investimentos','saving'],
  ['salario','Salário','income'],['extra','Renda extra','income'],['reemb','Reembolso','income']];
// Linhas antigas, usadas só para converter os dados já digitados
const BANKS = [['nur','Nubank Reserva'],['nui','Nubank Invest.'],['xp','XP Invest'],['itau','Itaú'],['caixa','Caixa']];
const KEY = 'financas-v1';

const $ = id => document.getElementById(id);
const today = new Date();
let data = {};
let pending = {}; // alterações ainda não enviadas ao servidor
let sending = false, timer;

// Aceita "1.234,56", "1234.56" e somas como "50+30,5"
const num = s => String(s || '').replace(/[R$\s]/g, '').split(/(?=[+-])/).reduce((total, p) => {
  if (p.includes(',') || /^[+-]?\d{1,3}(\.\d{3})+$/.test(p)) p = p.replace(/\./g, '').replace(',', '.');
  return total + (parseFloat(p) || 0);
}, 0);
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt = s => s ? num(s).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '';
const pct = (a, b) => b ? (a / b).toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 }) : '-';
const share = (a, b) => b ? ` <small class="share">(${pct(a, b)})</small>` : '';
const sum = a => a.reduce((x, y) => x + y, 0);
const avg = a => a.length ? sum(a) / a.length : 0;
const get = (key, m, year = $('year').value) => data[year]?.[key + m] || '';
function set(key, m, value) {
  const year = $('year').value;
  (data[year] ??= {})[key + m] = value;
  (pending[year] ??= {})[key + m] = value;
}

const hasPending = () => Object.keys(pending).length > 0;
function status(color, text) {
  $('status').dataset.color = color;
  $('status').textContent = text;
}
function save() {
  status('yellow', 'Salvando…');
  clearTimeout(timer);
  timer = setTimeout(send, 400);
}
async function send() {
  if (sending || !hasPending()) return;
  const batch = pending;
  pending = {};
  sending = true;
  try {
    const res = await fetch('/api/data', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(batch), keepalive: true });
    if (!res.ok) throw new Error(res.status);
    if (!hasPending()) status('green', 'Salvo');
  } catch (error) {
    // devolve à fila, sem passar por cima do que foi digitado depois
    for (const year in batch) pending[year] = { ...batch[year], ...pending[year] };
    status('red', error.message === '401'
      ? 'Sessão expirada: entre novamente em outra aba'
      : 'Não foi possível salvar, tentando de novo');
  }
  sending = false;
  if (hasPending()) { clearTimeout(timer); timer = setTimeout(send, 3000); }
}
addEventListener('beforeunload', e => { if (sending || hasPending()) { send(); e.preventDefault(); } });

// Na primeira vez, envia para o servidor o que estava salvo no navegador
function fromBrowser() {
  let local = {};
  try { local = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  for (const year of Object.values(local))
    for (let m = 0; m < 12; m++)
      if (year['ent' + m] !== undefined) {
        year['salario' + m] ??= year['ent' + m];
        delete year['ent' + m];
      }
  return local;
}

// Soma as antigas contas em "Patrimônio" (os valores originais continuam no arquivo)
function mergeBanks() {
  for (const [year, values] of Object.entries(data))
    for (let m = 0; m < 12; m++) {
      if (values['pat' + m] !== undefined || !BANKS.some(([k]) => values[k + m])) continue;
      values['pat' + m] = sum(BANKS.map(([k]) => num(values[k + m]))).toFixed(2);
      (pending[year] ??= {})['pat' + m] = values['pat' + m];
      save();
    }
}

async function start() {
  $('app').inert = true; // não deixa digitar antes de carregar
  try {
    const res = await fetch('/api/data');
    if (res.status === 401) return location.reload(); // volta para o login
    if (!res.ok) throw new Error(res.status);
    data = await res.json();
    if (!Object.keys(data).length) {
      data = fromBrowser();
      pending = structuredClone(data);
      save();
    }
    mergeBanks();
    load();
    $('app').inert = false;
    $('future').inert = false;
    if (!hasPending()) status('green', 'Salvo');
  } catch {
    status('red', 'Não foi possível carregar os dados. Recarregue a página.');
  }
}

const cells = fn => MONTHS.map((_, m) => fn(m)).join('');
const inputRow = ([key, label, type = '']) => `<tr class="${type}"><th>${label}<small class="mean" id="avg-${key}"></small></th>${cells(m =>
  `<td class="cell" data-col="${m}"><input inputmode="decimal" data-key="${key}" data-m="${m}" aria-label="${label} ${MONTHS[m]}"></td>`)}</tr>`;
const totalRow = (id, label, type = '') => `<tr class="total ${type}"><th>${label}</th>${cells(m => `<td id="${id}${m}" data-col="${m}"></td>`)}</tr>`;
const box = (title, rows, extra = '') => `<div class="box"><div class="title"><h2>${title}</h2>${extra}</div>
  <table><thead><tr><th></th>${cells(m => `<th data-col="${m}">${MONTHS[m]}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;

$('app').innerHTML =
  `<div class="split"><div class="box"><div class="title"><h2>Mês a mês</h2></div>
  <table><thead><tr><th></th>${cells(m => `<th>${MONTHS[m]}</th>`)}</tr></thead>
    <tbody>${[...FIXED, ...FLOW].map(inputRow).join('')}</tbody></table></div>
  <div class="box"><table><tbody>${totalRow('rec', 'Receitas', 'income') + totalRow('gas', 'Gastos', 'bill') +
    totalRow('sal', 'Saldo')}</tbody></table></div></div>` +
  `<div class="split"><div class="box hero"><div class="title"><h2>Patrimônio</h2></div>
  <table><thead><tr><th></th>${cells(m => `<th>${MONTHS[m]}</th>`)}</tr></thead>
    <tbody>${inputRow(['pat', 'Patrimônio']) + totalRow('varp', 'Variação %')}</tbody></table></div></div>`;

function put(id, value, text = brl(value)) {
  $(id).textContent = text;
  $(id).classList.toggle('neg', value < 0);
}

function lastBefore(year) {
  for (const y of Object.keys(data).filter(y => y > '0000' && y < year).sort().reverse())
    for (let m = 11; m >= 0; m--)
      if (get('pat', m, y)) return num(get('pat', m, y));
  return 0;
}

function update() {
  const months = [], reserve = [];
  let previous = 0;
  MONTHS.forEach((_, m) => {
    const v = key => num(get(key, m));
    const fix = sum(FIXED.map(([k]) => v(k)));
    const gas = fix + v('pix') + v('cc'), ent = v('salario') + v('extra') + v('reemb'), sal = ent - gas;
    months.push({ gas, ent, sal });
    reserve.push(v('res'));
    put('rec' + m, ent); put('gas' + m, gas);
    put('sal' + m, sal);
    $('sal' + m).classList.toggle('positive', sal > 0);
    $('sal' + m).insertAdjacentHTML('beforeend', share(sal, ent));

    const filled = get('pat', m), total = num(filled);
    // Janeiro compara com o último mês preenchido dos anos anteriores
    if (!m) previous = lastBefore(+$('year').value);
    const diff = filled && previous ? total - previous : null;
    put('varp' + m, diff, diff === null ? '-' : (diff > 0 ? '+' : '') + pct(diff, previous));
    $('varp' + m).classList.toggle('positive', diff > 0);
    if (filled) previous = total;
  });

  const used = months.filter(x => x.gas || x.ent);

  // Média de cada linha, ao lado do nome
  const filledMonths = months.flatMap((x, m) => x.gas || x.ent ? [m] : []);
  for (const [key] of [...FIXED, ...FLOW])
    $('avg-' + key).textContent = filledMonths.length ? `(${brl(avg(filledMonths.map(m => num(get(key, m)))))})` : '';
  const stats = [
    ['Saldo do ano', sum(used.map(x => x.sal))],
    ['Média de gastos', avg(used.map(x => x.gas))],
    ['Média de receitas', avg(used.map(x => x.ent))],
    ['Média de saldo', avg(used.map(x => x.sal)),
      share(avg(used.map(x => x.sal)), avg(used.map(x => x.ent)))],
    ['Saldo investimentos', sum(reserve)]
  ];
  $('summary').innerHTML = stats.map(([label, v, extra = '']) =>
    `<div class="stat">${label}<b class="${v < 0 ? 'neg' : ''}">${brl(v)}${extra}</b></div>`).join('');

  const max = Math.max(1, ...months.flatMap(x => [x.ent, x.gas]), ...reserve);
  const bar = (v, cls, label) => `<i class="${cls}" style="height:${Math.max(0, v) / max * 100}%" title="${label}: ${brl(v)}"></i>`;
  forecast();
  $('chart').innerHTML = months.map((x, m) =>
    `<div class="month"><div class="bars">${bar(x.ent, 'in', 'Receitas')}${bar(x.gas, 'out', 'Gastos')}${bar(reserve[m], 'res', 'Investimentos')}</div><small>${MONTHS[m]}</small></div>`).join('');
}

const GOAL = 1e6;
// Os campos da previsão ficam salvos no "ano" 0000
const setting = key => data['0000']?.[key] || '';
const monthName = t => `${MONTHS[t % 12]}/${Math.floor(t / 12)}`;

function forecast() {
  const history = [], savings = [], months = [];
  const current = today.getFullYear() * 12 + today.getMonth();
  Object.keys(data).filter(y => y !== '0000').sort().forEach(year => MONTHS.forEach((_, m) => {
    const t = year * 12 + m, v = key => num(get(key, m, year));
    if (get('pat', m, year)) history.push([t, v('pat')]);
    const income = v('salario') + v('extra') + v('reemb');
    if (income && t <= current) {
      const spent = sum([...FIXED, ['pix'], ['cc']].map(([k]) => v(k)));
      savings.push(income - spent);
      months.push({ t, income, spent });
    }
  }));

  // Campo vazio: usa a média do saldo dos últimos 12 meses com receita
  const average = avg(savings.slice(-12));
  $('saving').placeholder = fmt(String(average.toFixed(2)));
  const saving = setting('saving') ? num(setting('saving')) : average;
  const monthly = Math.pow(1 + Math.max(-99, num(setting('rate'))) / 100, 1 / 12) - 1;

  plans({ history, months, saving, monthly });

  if (!history.length) {
    $('forecast').textContent = 'Preencha "Patrimônio" para ver a previsão.';
    $('line').innerHTML = '';
    return;
  }

  let [t, total] = history.at(-1);
  const future = [[t, total]];
  while (total < GOAL && future.length <= 1200) {
    total = total * (1 + monthly) + saving;
    future.push([++t, total]);
  }
  const reached = total >= GOAL;
  const [, now] = history.at(-1);
  $('forecast').innerHTML = `Patrimônio atual: <b>${brl(now)}</b>`;
  const marks = MARKS.map(([goal, name]) => {
    const n = monthsTo(goal, now, saving, monthly);
    return { goal, name, point: n ? future[n] : null,
      text: n === 0 ? 'alcançado' : n === null ? 'mais de 100 anos' : `${monthName(history.at(-1)[0] + n)}, em ${span(n)}` };
  });
  $('marks').innerHTML = marks.map(x => `<small><b>${x.name}:</b> ${x.text}</small>`).join('');
  const shown = reached ? future : history.slice(-1);
  const all = [...history, ...shown];
  const first = history[0][0], last = Math.max(...all.map(p => p[0]));
  const max = Math.max(GOAL, ...all.map(p => p[1]));
  const xy = ([time, v]) => `${(time - first) / Math.max(1, last - first) * 990 + 5} ${255 - Math.max(0, v) / max * 250}`;
  const path = points => 'M' + points.map(xy).join(' L');
  const level = v => 255 - v / max * 250;
  $('line').innerHTML = `<small>${brl(max)}</small>
    <div class="plot">${marks.map(x => `<span style="top:${level(x.goal) / 2.6}%">${x.name}</span>`).join('')}
    <svg viewBox="0 0 1000 260" preserveAspectRatio="none" role="img" aria-label="Evolução do patrimônio">
      ${marks.map(x => `<path class="goal" d="M0 ${level(x.goal)} H1000"/>`).join('')}<path class="goal" d="M0 255 H1000"/>
      <path class="past" d="${path(history)}"/>
      ${history.map(p => `<path class="dot" d="M${xy(p)} h0"/>`).join('')}
      <path class="next" d="${path(shown)}"/>
      ${marks.filter(x => x.point && reached).map(x => `<path class="mark" d="M${xy(x.point)} h0"/>`).join('')}
    </svg></div>
    <div class="axis"><small>${monthName(first)}</small><small>${monthName(last)}</small></div>`;
}

const FIELDS = ['saving', 'rate'];
const MARKS = [[3e5, '300 mil'], [5e5, '500 mil'], [1e6, '1 milhão']];

const span = n => n === null ? 'mais de 100 anos' : n >= 12 ? `${Math.floor(n / 12)} anos e ${n % 12} ${n % 12 === 1 ? 'mês' : 'meses'}` : `${n} ${n === 1 ? 'mês' : 'meses'}`;
function monthsTo(target, value, saving, monthly) {
  for (let n = 0; n <= 1200; n++, value = value * (1 + monthly) + saving)
    if (value >= target) return n;
  return null;
}
const row = (label, value) => `<p>${label}<b>${value}</b></p>`;

// Só com os números preenchidos, sem simulação
function plans({ history, months, saving }) {
  const spending = avg(months.slice(-12).map(x => x.spent));
  const pat = history.at(-1)?.[1];

  // Usa o mesmo "Rendimento ao ano" do gráfico (ou 5%, se vazio)
  const yearly = num(setting('rate')) > 0 ? num(setting('rate')) : 5;

  if (!spending || pat === undefined) {
    $('emergency').innerHTML = $('freedom').innerHTML = 'Preencha receitas, gastos e Patrimônio.';
    return;
  }
  const basis = row('Gasto médio por mês', brl(spending)) + row('Patrimônio atual', brl(pat));
  const reserve = 12 * spending, freedom = spending * 12 / (yearly / 100);
  $('emergency').innerHTML = basis +
    row('Cobre hoje', `${(pat / spending).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses`) +
    row('Meta de 12 meses', brl(reserve));
  // Quando chega lá: patrimônio atual + economia mensal + rendimento
  const n = monthsTo(freedom, pat, saving, Math.pow(1 + yearly / 100, 1 / 12) - 1);
  const forecastDate = n === 0 ? 'Já alcançada' : n === null ? 'Mais de 100 anos' : `${monthName(history.at(-1)[0] + n)} (em ${span(n)})`;

  $('freedom').innerHTML =
    row('Patrimônio necessário', brl(freedom)) +
    row('Previsão', forecastDate) +
    row('Já alcançado', pct(pat, freedom)) +
    row('Falta', pat >= freedom ? 'Meta alcançada' : brl(freedom - pat)) +
    `<small>Com ${yearly.toLocaleString('pt-BR')}% ao ano, o rendimento cobre seu gasto médio. Não considera inflação nem impostos.</small>`;
}

for (const key of FIELDS)
  $(key).addEventListener('input', e => {
    (data['0000'] ??= {})[key] = e.target.value;
    (pending['0000'] ??= {})[key] = e.target.value;
    save(); forecast();
  });

function load() {
  FIELDS.forEach(key => $(key).value = setting(key));
  document.querySelectorAll('input[data-key]').forEach(i => i.value = fmt(get(i.dataset.key, i.dataset.m)));
  update();
}

const app = $('app');
app.addEventListener('input', e => {
  const { key, m } = e.target.dataset;
  set(key, m, e.target.value); save(); update();
});
// Mostra o que foi digitado ao editar, e o valor formatado ao sair
app.addEventListener('focusin', e => {
  const { key, m } = e.target.dataset;
  if (key) { e.target.value = get(key, m); e.target.select(); }
});
app.addEventListener('focusout', e => {
  const { key, m } = e.target.dataset;
  if (key) e.target.value = fmt(get(key, m));
});
app.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.dataset.key) return;
  const column = [...app.querySelectorAll(`input[data-m="${e.target.dataset.m}"]`)];
  column[column.indexOf(e.target) + 1]?.focus();
});
// Colar várias células direto do Excel
app.addEventListener('paste', e => {
  const text = e.clipboardData.getData('text').replace(/\r?\n$/, '');
  if (!e.target.dataset.key || !/[\t\n]/.test(text)) return;
  e.preventDefault();
  const rows = [...e.target.closest('table').querySelectorAll('tr')].filter(r => r.querySelector('input'));
  const start = rows.indexOf(e.target.closest('tr'));
  text.split(/\r?\n/).forEach((line, r) => line.split('\t').forEach((value, c) => {
    const input = rows[start + r]?.querySelector(`input[data-m="${+e.target.dataset.m + c}"]`);
    if (input) set(input.dataset.key, input.dataset.m, /\d/.test(value) ? value.trim() : '');
  }));
  e.target.blur(); save(); load();
});

for (let y = today.getFullYear() - 3; y <= today.getFullYear() + 2; y++)
  $('year').add(new Option(y, y, y === today.getFullYear(), y === today.getFullYear()));
$('year').onchange = load;

// No celular aparece um mês por vez
function showMonth(m) {
  $('month').value = document.body.dataset.month = (m + 12) % 12;
}
['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
  .forEach((name, m) => $('month').add(new Option(name, m)));
$('month').onchange = () => showMonth(+$('month').value);
document.querySelectorAll('[data-step]').forEach(b => b.onclick = () => showMonth(+$('month').value + +b.dataset.step));
showMonth(today.getMonth());
start();