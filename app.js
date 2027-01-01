// ---------- Configuração ----------
const MONTH_NAMES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const MONTH_SHORT = MONTH_NAMES.map(name => name.slice(0, 3));

// [chave salva no data.json, nome na tela, tipo (define a cor)]
const FIXED_BILLS = [['fin','Financiamento','bill'], ['cond','Condomínio','bill'], ['luz','Luz','bill'], ['iptu','IPTU','bill']];
const CARD_AND_PIX = [['pix','PIX','bill'], ['cc','Cartão de Crédito','bill']];
const INVESTMENT = ['res','Investimentos','saving'];
const INCOMES = [['salario','Salário','income'], ['extra','Renda extra','income'], ['reemb','Reembolso','income']];
const NET_WORTH = ['pat','Patrimônio'];
const MONTHLY_ROWS = [...FIXED_BILLS, ...CARD_AND_PIX, INVESTMENT, ...INCOMES];

const SETTINGS_YEAR = '0000';          // os campos da previsão são salvos neste "ano"
const SETTING_FIELDS = ['saving', 'rate'];
const MILESTONES = [[3e5, '300 mil'], [5e5, '500 mil'], [1e6, '1 milhão']];
const FINAL_GOAL = 1e6;
const EMERGENCY_MONTHS = 12;
const DEFAULT_YEARLY_RATE = 5;         // usado na independência financeira se o campo estiver vazio
const MAX_FORECAST_MONTHS = 1200;      // 100 anos

// ---------- Estado ----------
const $ = id => document.getElementById(id);
const today = new Date();
let data = {};                         // { ano: { chave + índice do mês: valor digitado } }
let pendingChanges = {};               // alterações ainda não enviadas ao servidor
let isSending = false;
let saveTimer;

// ---------- Números e formatação ----------
// Aceita "1.234,56", "1234.56" e somas como "50+30,5"
function parseNumber(text) {
  const terms = String(text || '').replace(/[R$\s]/g, '').split(/(?=[+-])/);
  return terms.reduce((total, term) => {
    const isBrazilianFormat = term.includes(',') || /^[+-]?\d{1,3}(\.\d{3})+$/.test(term);
    const normalized = isBrazilianFormat ? term.replace(/\./g, '').replace(',', '.') : term;
    return total + (parseFloat(normalized) || 0);
  }, 0);
}
const formatMoney = value => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const formatInput = text => text ? parseNumber(text).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '';
const formatPercent = (part, whole) =>
  whole ? (part / whole).toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 }) : '-';
const percentTag = (part, whole) => whole ? ` <small class="share">(${formatPercent(part, whole)})</small>` : '';
const sum = values => values.reduce((total, value) => total + value, 0);
const average = values => values.length ? sum(values) / values.length : 0;
const toMonthlyRate = yearlyPercent => Math.pow(1 + yearlyPercent / 100, 1 / 12) - 1;

// "Índice absoluto" = ano * 12 + mês, para comparar meses de anos diferentes
const monthLabel = monthIndex => `${MONTH_SHORT[monthIndex % 12]}/${Math.floor(monthIndex / 12)}`;

function formatDuration(months) {
  if (months === null) return 'mais de 100 anos';
  const plural = count => `${count} ${count === 1 ? 'mês' : 'meses'}`;
  return months >= 12 ? `${Math.floor(months / 12)} anos e ${plural(months % 12)}` : plural(months);
}

// ---------- Leitura e escrita dos dados ----------
const selectedYear = () => $('year').value;
const getValue = (key, month, year = selectedYear()) => data[year]?.[key + month] || '';
const getAmount = (key, month, year) => parseNumber(getValue(key, month, year));
const sumRows = (rows, month, year) => sum(rows.map(([key]) => getAmount(key, month, year)));
const getSetting = key => data[SETTINGS_YEAR]?.[key] || '';

function storeValue(year, key, value) {
  (data[year] ??= {})[key] = value;
  (pendingChanges[year] ??= {})[key] = value;
}
const setValue = (key, month, value) => storeValue(selectedYear(), key + month, value);

function getMonthTotals(month, year = selectedYear()) {
  const spent = sumRows([...FIXED_BILLS, ...CARD_AND_PIX], month, year);
  const income = sumRows(INCOMES, month, year);
  return { spent, income, balance: income - spent, invested: getAmount(INVESTMENT[0], month, year) };
}

// Meses marcados ficam fora das somas e médias de gastos e receitas
const isSkipped = (month, year = selectedYear()) => getValue('skip', month, year) === '1';

// ---------- Salvamento no servidor ----------
const hasPendingChanges = () => Object.keys(pendingChanges).length > 0;

function showStatus(color, text) {
  $('status').dataset.color = color;
  $('status').textContent = text;
}

function scheduleSave(delay = 400) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(sendChanges, delay);
}

function saveChanges() {
  showStatus('yellow', 'Salvando…');
  scheduleSave();
}

async function sendChanges() {
  if (isSending || !hasPendingChanges()) return;
  const batch = pendingChanges;
  pendingChanges = {};
  isSending = true;
  try {
    const response = await fetch('/api/data', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(batch), keepalive: true });
    if (!response.ok) throw new Error(response.status);
    if (!hasPendingChanges()) showStatus('green', 'Salvo');
  } catch (error) {
    // Devolve à fila, sem passar por cima do que foi digitado depois
    for (const year in batch) pendingChanges[year] = { ...batch[year], ...pendingChanges[year] };
    showStatus('red', error.message === '401'
      ? 'Sessão expirada: entre novamente em outra aba'
      : 'Não foi possível salvar, tentando de novo');
  }
  isSending = false;
  if (hasPendingChanges()) scheduleSave(3000);
}

// ---------- Montagem das tabelas ----------
const buildMonthCells = buildCell => MONTH_SHORT.map((_, month) => buildCell(month)).join('');

const buildInputRow = ([key, label, type = '']) => `<tr class="${type}">
  <th>${label}<small class="mean" id="avg-${key}"></small></th>
  ${buildMonthCells(month => `<td class="cell"><input inputmode="${key === INVESTMENT[0] ? 'text' : 'decimal'}" data-key="${key}" data-month="${month}" aria-label="${label} ${MONTH_SHORT[month]}"></td>`)}
</tr>`;

const buildTotalRow = (id, label, type = '') => `<tr class="total ${type}">
  <th>${label}</th>${buildMonthCells(month => `<td id="${id}${month}"></td>`)}
</tr>`;

const buildSkipBox = month =>
  `<label class="skip" title="Desconsiderar este mês"><input type="checkbox" data-skip="${month}">ignorar</label>`;

const buildHeader = (withSkipBoxes = false) => `<thead><tr><th></th>${buildMonthCells(month =>
  `<th>${MONTH_SHORT[month]}${withSkipBoxes ? buildSkipBox(month) : ''}</th>`)}</tr></thead>`;

function buildTables() {
  $('app').innerHTML = `
    <div class="split" id="monthly">
      <div class="box">
        <div class="title"><h2>Mês a mês</h2></div>
        <table>${buildHeader(true)}<tbody>${MONTHLY_ROWS.map(buildInputRow).join('')}</tbody></table>
      </div>
      <div class="box">
        <table><tbody>
          ${buildTotalRow('rec', 'Receitas', 'income')}
          ${buildTotalRow('gas', 'Gastos', 'bill')}
          ${buildTotalRow('sal', 'Saldo')}
        </tbody></table>
      </div>
    </div>
    <div class="split">
      <div class="box hero">
        <div class="title"><h2>Patrimônio</h2></div>
        <table>${buildHeader()}<tbody>${buildInputRow(NET_WORTH)}${buildTotalRow('varp', 'Variação %')}</tbody></table>
      </div>
    </div>`;
}

// ---------- Atualização da tela (ano selecionado) ----------
function showCell(id, value, text = formatMoney(value)) {
  $(id).textContent = text;
  $(id).classList.toggle('neg', value < 0);
}

// Retiradas (valores negativos) aparecem em vermelho
function highlightWithdrawals() {
  for (const input of document.querySelectorAll(`input[data-key="${INVESTMENT[0]}"]`))
    input.classList.toggle('neg', getAmount(INVESTMENT[0], input.dataset.month) < 0);
}

function updateMonthTotals(monthTotals) {
  monthTotals.forEach(({ income, spent, balance }, month) => {
    showCell('rec' + month, income);
    showCell('gas' + month, spent);
    showCell('sal' + month, balance);
    $('sal' + month).classList.toggle('positive', balance > 0);
    $('sal' + month).insertAdjacentHTML('beforeend', percentTag(balance, income));
  });
}

// Último patrimônio preenchido antes do ano informado (para comparar com janeiro)
function lastNetWorthBefore(year) {
  const previousYears = Object.keys(data).filter(y => y > SETTINGS_YEAR && y < year).sort().reverse();
  for (const previousYear of previousYears)
    for (let month = 11; month >= 0; month--)
      if (getValue(NET_WORTH[0], month, previousYear)) return getAmount(NET_WORTH[0], month, previousYear);
  return 0;
}

function updateNetWorthVariation() {
  let previous = lastNetWorthBefore(+selectedYear());
  MONTH_SHORT.forEach((_, month) => {
    const isFilled = getValue(NET_WORTH[0], month);
    const current = parseNumber(isFilled);
    const difference = isFilled && previous ? current - previous : null;
    const text = difference === null ? '-' : (difference > 0 ? '+' : '') + formatPercent(difference, previous);
    showCell('varp' + month, difference, text);
    $('varp' + month).classList.toggle('positive', difference > 0);
    if (isFilled) previous = current;
  });
}

// Média de cada linha, contando só as células preenchidas e não ignoradas
function updateRowAverages() {
  for (const [key] of MONTHLY_ROWS) {
    const amounts = MONTH_SHORT.map((_, month) => month)
      .filter(month => getValue(key, month) && !isSkipped(month))
      .map(month => getAmount(key, month));
    $('avg-' + key).textContent = amounts.length ? `(${formatMoney(average(amounts))})` : '';
  }
}

// Meses que o patrimônio cobre e, entre parênteses, o valor para a meta
function buildEmergencyCard() {
  const { netWorthHistory, pastMonths } = collectHistory();
  const monthlySpending = average(pastMonths.slice(-12).map(month => month.spent));
  let content = '-';
  if (monthlySpending && netWorthHistory.length) {
    const [, netWorth] = netWorthHistory.at(-1);
    const coveredMonths = (netWorth / monthlySpending).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    content = `${coveredMonths} meses <small class="share">12 meses: ${formatMoney(EMERGENCY_MONTHS * monthlySpending)}</small>`;
  }
  return `<div class="stat">Reserva de emergência<b>${content}</b></div>`;
}

// Quanto o patrimônio atual renderia em um mês com o "Rendimento ao ano"
function buildYieldCard() {
  const { netWorthHistory } = collectHistory();
  const typedRate = parseNumber(getSetting('rate'));
  const yearlyRate = typedRate > 0 ? typedRate : DEFAULT_YEARLY_RATE;
  const content = netWorthHistory.length
    ? `${formatMoney(netWorthHistory.at(-1)[1] * toMonthlyRate(yearlyRate))} <small class="share">(${yearlyRate.toLocaleString('pt-BR')}% ao ano)</small>`
    : '-';
  return `<div class="stat">Rendimento mensal<b>${content}</b></div>`;
}

function updateSummary(monthTotals, filledTotals) {
  const averageIncome = average(filledTotals.map(month => month.income));
  const averageBalance = average(filledTotals.map(month => month.balance));
  const cards = [
    ['Saldo', sum(filledTotals.map(month => month.balance))],
    ['Média de gastos', average(filledTotals.map(month => month.spent))],
    ['Média de receitas', averageIncome],
    ['Média de saldo', averageBalance, percentTag(averageBalance, averageIncome)],
    ['Investimentos', sum(monthTotals.filter((_, month) => !isSkipped(month)).map(totals => totals.invested))]
  ];
  $('summary').innerHTML = cards.map(([label, value, extra = '']) =>
    `<div class="stat">${label}<b class="${value < 0 ? 'neg' : ''}">${formatMoney(value)}${extra}</b></div>`).join('') + buildEmergencyCard() + buildYieldCard();
}

function updateBarChart(monthTotals) {
  const highest = Math.max(1, ...monthTotals.flatMap(month => [month.income, month.spent, Math.abs(month.invested)]));
  const buildBar = (value, cssClass, label) =>
    `<i class="${cssClass}" style="height:${Math.max(0, value) / highest * 100}%" title="${label}: ${formatMoney(value)}"></i>`;
  $('chart').innerHTML = monthTotals.map((totals, month) => `<div class="month">
    <div class="bars">${buildBar(totals.income, 'in', 'Receitas')}${buildBar(totals.spent, 'out', 'Gastos')}${totals.invested < 0
      ? buildBar(-totals.invested, 'withdrawal', 'Retirada de investimentos')
      : buildBar(totals.invested, 'res', 'Investimentos')}</div>
    <small>${MONTH_SHORT[month]}</small>
  </div>`).join('');
}

// Deixa apagadas as colunas desconsideradas
function updateSkippedColumns() {
  MONTH_SHORT.forEach((_, month) => {
    for (const cell of document.querySelectorAll(`#monthly tr > :nth-child(${month + 2})`))
      cell.classList.toggle('skipped', isSkipped(month));
  });
}

function updateScreen() {
  const monthTotals = MONTH_SHORT.map((_, month) => getMonthTotals(month));
  const isCounted = month => !isSkipped(month) && (monthTotals[month].spent || monthTotals[month].income);
  const filledMonths = MONTH_SHORT.map((_, month) => month).filter(isCounted);

  updateMonthTotals(monthTotals);
  highlightWithdrawals();
  updateNetWorthVariation();
  updateRowAverages();
  updateSummary(monthTotals, filledMonths.map(month => monthTotals[month]));
  updateSkippedColumns();
  updateBarChart(monthTotals);
  updateForecasts();
}

// ---------- Previsões (todos os anos) ----------
function collectHistory() {
  const netWorthHistory = [];   // [índice absoluto do mês, patrimônio]
  const pastMonths = [];        // meses com receita, até o mês atual
  const currentMonthIndex = today.getFullYear() * 12 + today.getMonth();

  for (const year of Object.keys(data).filter(y => y !== SETTINGS_YEAR).sort())
    MONTH_SHORT.forEach((_, month) => {
      const monthIndex = year * 12 + month;
      if (getValue(NET_WORTH[0], month, year))
        netWorthHistory.push([monthIndex, getAmount(NET_WORTH[0], month, year)]);
      const totals = getMonthTotals(month, year);
      if (totals.income && monthIndex <= currentMonthIndex && !isSkipped(month, year)) pastMonths.push(totals);
    });

  return { netWorthHistory, pastMonths };
}

// Quantos meses até chegar ao alvo (null se passar de 100 anos)
function monthsUntil(target, startValue, monthlySaving, monthlyRate) {
  let value = startValue;
  for (let months = 0; months <= MAX_FORECAST_MONTHS; months++) {
    if (value >= target) return months;
    value = value * (1 + monthlyRate) + monthlySaving;
  }
  return null;
}

function updateForecasts() {
  const { netWorthHistory, pastMonths } = collectHistory();
  const recentMonths = pastMonths.slice(-12);

  // Campo vazio: usa a média investida nos últimos 12 meses com receita
  const averageSaving = average(recentMonths.map(month => month.invested));
  $('saving').placeholder = formatInput(averageSaving.toFixed(2));
  const monthlySaving = getSetting('saving') ? parseNumber(getSetting('saving')) : averageSaving;

  updateFreedom(netWorthHistory, average(recentMonths.map(month => month.spent)), monthlySaving);
  updateNetWorthForecast(netWorthHistory, monthlySaving);
}

const buildLine = (label, value) => `<p>${label}<b>${value}</b></p>`;

function updateFreedom(netWorthHistory, monthlySpending, monthlySaving) {
  if (!monthlySpending || !netWorthHistory.length) {
    $('freedom').innerHTML = 'Preencha receitas, gastos e Patrimônio.';
    return;
  }
  const [lastMonthIndex, netWorth] = netWorthHistory.at(-1);

  const typedRate = parseNumber(getSetting('rate'));
  const yearlyRate = typedRate > 0 ? typedRate : DEFAULT_YEARLY_RATE;
  const freedomGoal = monthlySpending * 12 / (yearlyRate / 100);
  const monthsLeft = monthsUntil(freedomGoal, netWorth, monthlySaving, toMonthlyRate(yearlyRate));
  const forecastDate =
    monthsLeft === 0 ? 'Já alcançada' :
    monthsLeft === null ? 'Mais de 100 anos' :
    `${monthLabel(lastMonthIndex + monthsLeft)} (em ${formatDuration(monthsLeft)})`;

  $('freedom').innerHTML =
    buildLine('Patrimônio necessário', formatMoney(freedomGoal)) +
    buildLine('Previsão', forecastDate) +
    buildLine('Já alcançado', formatPercent(netWorth, freedomGoal)) +
    buildLine('Falta', netWorth >= freedomGoal ? 'Meta alcançada' : formatMoney(freedomGoal - netWorth)) +
    `<small>Com ${yearlyRate.toLocaleString('pt-BR')}% ao ano, o rendimento cobre seu gasto médio. Não considera inflação nem impostos.</small>`;
}

// Projeta o patrimônio mês a mês até a meta final
function projectNetWorth([startMonthIndex, startValue], monthlySaving, monthlyRate) {
  const projection = [[startMonthIndex, startValue]];
  let value = startValue;
  while (value < FINAL_GOAL && projection.length <= MAX_FORECAST_MONTHS) {
    value = value * (1 + monthlyRate) + monthlySaving;
    projection.push([startMonthIndex + projection.length, value]);
  }
  return projection;
}

function updateNetWorthForecast(netWorthHistory, monthlySaving) {
  if (!netWorthHistory.length) {
    $('forecast').textContent = 'Preencha "Patrimônio" para ver a previsão.';
    $('line').innerHTML = '';
    return;
  }
  const lastPoint = netWorthHistory.at(-1);
  const [lastMonthIndex, netWorth] = lastPoint;
  const monthlyRate = toMonthlyRate(Math.max(-99, parseNumber(getSetting('rate'))));
  const projection = projectNetWorth(lastPoint, monthlySaving, monthlyRate);

  const milestones = MILESTONES.map(([goal, name]) => {
    const monthsLeft = monthsUntil(goal, netWorth, monthlySaving, monthlyRate);
    const text =
      monthsLeft === 0 ? 'alcançado' :
      monthsLeft === null ? 'mais de 100 anos' :
      `${monthLabel(lastMonthIndex + monthsLeft)}, em ${formatDuration(monthsLeft)}`;
    return { goal, name, text, point: monthsLeft ? projection[monthsLeft] : null };
  });

  $('forecast').innerHTML = `Patrimônio atual: <b>${formatMoney(netWorth)}</b>`;
  $('marks').innerHTML = milestones.map(({ name, text }) => `<small><b>${name}:</b> ${text}</small>`).join('');
  drawLineChart(netWorthHistory, projection, milestones);
}

function drawLineChart(netWorthHistory, projection, milestones) {
  const reachesGoal = projection.at(-1)[1] >= FINAL_GOAL;
  const forecastPoints = reachesGoal ? projection : netWorthHistory.slice(-1);
  const allPoints = [...netWorthHistory, ...forecastPoints];
  const firstMonth = netWorthHistory[0][0];
  const lastMonth = Math.max(...allPoints.map(([monthIndex]) => monthIndex));
  const highestValue = Math.max(FINAL_GOAL, ...allPoints.map(([, value]) => value));

  // Converte para as coordenadas do SVG (1000 x 260)
  const toX = monthIndex => (monthIndex - firstMonth) / Math.max(1, lastMonth - firstMonth) * 990 + 5;
  const toY = value => 255 - Math.max(0, value) / highestValue * 250;
  const toCoordinates = ([monthIndex, value]) => `${toX(monthIndex)} ${toY(value)}`;
  const toPath = points => 'M' + points.map(toCoordinates).join(' L');
  const buildDot = (point, cssClass) => `<path class="${cssClass}" d="M${toCoordinates(point)} h0"/>`;

  const labels = milestones.map(({ goal, name }) => `<span style="top:${toY(goal) / 2.6}%">${name}</span>`).join('');
  const goalLines = milestones.map(({ goal }) => `<path class="goal" d="M0 ${toY(goal)} H1000"/>`).join('');
  const historyDots = netWorthHistory.map(point => buildDot(point, 'dot')).join('');
  const milestoneDots = reachesGoal
    ? milestones.filter(({ point }) => point).map(({ point }) => buildDot(point, 'mark')).join('')
    : '';

  $('line').innerHTML = `<small>${formatMoney(highestValue)}</small>
    <div class="plot">${labels}
      <svg viewBox="0 0 1000 260" preserveAspectRatio="none" role="img" aria-label="Evolução do patrimônio">
        ${goalLines}<path class="goal" d="M0 255 H1000"/>
        <path class="past" d="${toPath(netWorthHistory)}"/>
        ${historyDots}
        <path class="next" d="${toPath(forecastPoints)}"/>
        ${milestoneDots}
      </svg>
    </div>
    <div class="axis"><small>${monthLabel(firstMonth)}</small><small>${monthLabel(lastMonth)}</small></div>`;
}

// ---------- Eventos ----------
function fillFields() {
  for (const field of SETTING_FIELDS) $(field).value = getSetting(field);
  for (const input of document.querySelectorAll('input[data-key]'))
    input.value = formatInput(getValue(input.dataset.key, input.dataset.month));
  for (const checkbox of document.querySelectorAll('input[data-skip]'))
    checkbox.checked = isSkipped(checkbox.dataset.skip);
  updateScreen();
}

// Colar várias células direto do Excel
function pasteFromSpreadsheet(event) {
  const text = event.clipboardData.getData('text').replace(/\r?\n$/, '');
  const { key, month } = event.target.dataset;
  if (!key || !/[\t\n]/.test(text)) return;
  event.preventDefault();

  const inputRows = [...event.target.closest('table').querySelectorAll('tr')].filter(row => row.querySelector('input'));
  const firstRow = inputRows.indexOf(event.target.closest('tr'));
  text.split(/\r?\n/).forEach((line, rowOffset) => line.split('\t').forEach((cellText, columnOffset) => {
    const input = inputRows[firstRow + rowOffset]?.querySelector(`input[data-month="${+month + columnOffset}"]`);
    if (input) setValue(input.dataset.key, input.dataset.month, /\d/.test(cellText) ? cellText.trim() : '');
  }));

  event.target.blur();
  saveChanges();
  fillFields();
}

function setUpTableEvents() {
  const tables = $('app');
  tables.addEventListener('input', ({ target }) => {
    if (target.dataset.skip !== undefined)
      setValue('skip', target.dataset.skip, target.checked ? '1' : '');
    else
      setValue(target.dataset.key, target.dataset.month, target.value);
    saveChanges();
    updateScreen();
  });
  // Mostra o que foi digitado ao editar, e o valor formatado ao sair
  tables.addEventListener('focusin', ({ target }) => {
    const { key, month } = target.dataset;
    if (!key) return;
    target.value = getValue(key, month);
    target.select();
  });
  tables.addEventListener('focusout', ({ target }) => {
    const { key, month } = target.dataset;
    if (key) target.value = formatInput(getValue(key, month));
  });
  // Enter vai para a linha de baixo
  tables.addEventListener('keydown', ({ key, target }) => {
    if (key !== 'Enter' || !target.dataset.key) return;
    const column = [...tables.querySelectorAll(`input[data-month="${target.dataset.month}"]`)];
    column[column.indexOf(target) + 1]?.focus();
  });
  tables.addEventListener('paste', pasteFromSpreadsheet);
}

function setUpSettingFields() {
  for (const field of SETTING_FIELDS)
    $(field).addEventListener('input', event => {
      storeValue(SETTINGS_YEAR, field, event.target.value);
      saveChanges();
      updateScreen();
    });
}

function setUpYearSelect() {
  const currentYear = today.getFullYear();
  for (let year = currentYear - 3; year <= currentYear + 2; year++)
    $('year').add(new Option(year, year, year === currentYear, year === currentYear));
  $('year').onchange = fillFields;
}

// No celular aparece um mês por vez
function showMonth(month) {
  $('month').value = document.body.dataset.month = (month + 12) % 12;
}

function setUpMonthPicker() {
  MONTH_NAMES.forEach((name, month) => $('month').add(new Option(name, month)));
  $('month').onchange = () => showMonth(+$('month').value);
  for (const button of document.querySelectorAll('[data-step]'))
    button.onclick = () => showMonth(+$('month').value + +button.dataset.step);
  showMonth(today.getMonth());
}

// ---------- Início ----------
async function loadData() {
  $('app').inert = true; // não deixa digitar antes de carregar
  try {
    const response = await fetch('/api/data');
    if (response.status === 401) return location.reload(); // volta para o login
    if (!response.ok) throw new Error(response.status);
    data = await response.json();
    fillFields();
    $('app').inert = false;
    $('future').inert = false;
    $('highlight').inert = false;
    showStatus('green', 'Salvo');
  } catch {
    showStatus('red', 'Não foi possível carregar os dados. Recarregue a página.');
  }
}

addEventListener('beforeunload', event => {
  if (!isSending && !hasPendingChanges()) return;
  sendChanges();
  event.preventDefault();
});

buildTables();
setUpTableEvents();
setUpSettingFields();
setUpYearSelect();
setUpMonthPicker();
loadData();