const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// ---------- Configuração ----------
const PORT = process.env.PORT || 8080;
const PASSWORD = process.env.PASSWORD || '';
const DATA_FILE = path.join(__dirname, 'data', 'data.json');
// Só estes arquivos podem ser acessados pelo navegador
const PUBLIC_FILES = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript']
};
const SESSION_DAYS = 30;
const MAX_FAILED_LOGINS_PER_MINUTE = 10;
const MAX_LOGIN_BODY_SIZE = 1e4;
const MAX_DATA_BODY_SIZE = 1e6;

if (!PASSWORD) {
  console.error('Defina a senha na variável PASSWORD');
  process.exit(1);
}

// ---------- Sessão e senha ----------
// O cookie é "validade.assinatura": só quem sabe a senha consegue criar um
const sign = text => crypto.createHmac('sha256', PASSWORD).update(text).digest('hex');
// Comparação em tempo constante, para não dar pistas sobre a senha
const isSameSecret = (first, second) =>
  crypto.timingSafeEqual(Buffer.from(sign(first)), Buffer.from(sign(second)));

function isLoggedIn(request) {
  const match = /(?:^|; )session=(\d+)\.([a-f0-9]+)/.exec(request.headers.cookie || '');
  if (!match) return false;
  const [, expiresAt, signature] = match;
  return Number(expiresAt) > Date.now() && isSameSecret(signature, sign(expiresAt));
}

function createSessionCookie() {
  const maxAgeSeconds = SESSION_DAYS * 24 * 60 * 60;
  const expiresAt = String(Date.now() + maxAgeSeconds * 1000);
  return `session=${expiresAt}.${sign(expiresAt)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}`;
}

let failedLogins = 0;
setInterval(() => failedLogins = 0, 60000).unref();

// ---------- Arquivo de dados ----------
fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });

function readData() {
  return fs.existsSync(DATA_FILE) ? JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) : {};
}

// Junta as alterações com o que já está salvo, ano por ano
function saveChanges(changesByYear) {
  const data = readData();
  for (const [year, values] of Object.entries(changesByYear)) {
    if (!/^\d{4}$/.test(year)) continue;
    data[year] = { ...data[year], ...values };
  }
  // Grava em um temporário e renomeia: o arquivo nunca fica pela metade
  const temporaryFile = DATA_FILE + '.tmp';
  fs.writeFileSync(temporaryFile, JSON.stringify(data, null, 1));
  fs.renameSync(temporaryFile, DATA_FILE);
}

// ---------- Página de login ----------
const loginPage = errorMessage => `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Finanças</title>
<style>
:root{color-scheme:light dark;--bg:#eef1f7;--card:#fff;--ink:#1b2430;--mute:#687385;--line:#d9dee7}
@media(prefers-color-scheme:dark){:root{--bg:#12161d;--card:#1a202a;--ink:#e6eaf2;--mute:#95a0b3;--line:#2b3341}}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:16px system-ui,sans-serif}
form{width:min(320px,85vw);box-sizing:border-box;padding:32px 28px;display:grid;gap:14px;text-align:center;background:var(--card);border:1px solid var(--line);border-radius:16px;box-shadow:0 12px 32px #0000001f}
.logo{display:flex;justify-content:center;align-items:flex-end;gap:5px;height:40px}
.logo i{width:10px;border-radius:3px 3px 0 0}
h1{margin:0;font-size:24px}p{margin:-8px 0 6px;color:var(--mute);font-size:14px}
input,button{font:inherit;padding:11px 12px;border-radius:8px}
input{border:1px solid var(--line);background:transparent;color:inherit;text-align:center}
input:focus-visible{outline:2px solid #3f6cbf;outline-offset:1px}
button{border:0;background:#3f6cbf;color:#fff;font-weight:600;cursor:pointer}
button:hover{background:#345ba5}
[role=alert]{color:#e0443a;font-size:14px}[role=alert]:empty{display:none}
</style>
<form method="post" action="/login">
<div class="logo" aria-hidden="true"><i style="height:24px;background:#2e9e6b"></i><i style="height:40px;background:#d9682b"></i><i style="height:32px;background:#f2c200"></i></div>
<h1>Finanças</h1><p>Digite a senha para entrar</p>
<input type="password" name="password" placeholder="Senha" aria-label="Senha" autocomplete="current-password" required autofocus>
<button>Entrar</button><div role="alert">${errorMessage}</div></form></html>`;

// ---------- Requisições e respostas ----------
function sendResponse(response, status, contentType, body = '', headers = {}) {
  response.writeHead(status, { 'Content-Type': contentType + '; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  response.end(body);
}

// Lê o corpo da requisição e derruba a conexão se passar do limite
function readBody(request, maxSize, onComplete) {
  let body = '';
  request.setEncoding('utf8');
  request.on('data', chunk => {
    body += chunk;
    if (body.length > maxSize) request.destroy();
  });
  request.on('end', () => onComplete(body));
}

function handleLogin(request, response) {
  readBody(request, MAX_LOGIN_BODY_SIZE, body => {
    if (failedLogins >= MAX_FAILED_LOGINS_PER_MINUTE)
      return sendResponse(response, 429, 'text/html', loginPage('Muitas tentativas. Espere um minuto.'));

    const typedPassword = new URLSearchParams(body).get('password') || '';
    if (!isSameSecret(typedPassword, PASSWORD)) {
      failedLogins++;
      return sendResponse(response, 401, 'text/html', loginPage('Senha incorreta'));
    }
    sendResponse(response, 303, 'text/plain', '', { Location: '/', 'Set-Cookie': createSessionCookie() });
  });
}

function handleSaveData(request, response) {
  readBody(request, MAX_DATA_BODY_SIZE, body => {
    try {
      saveChanges(JSON.parse(body));
      sendResponse(response, 204, 'text/plain');
    } catch (error) {
      console.error(error);
      sendResponse(response, 500, 'text/plain', 'Erro ao salvar');
    }
  });
}

function sendPublicFile(response, [fileName, contentType]) {
  sendResponse(response, 200, contentType, fs.readFileSync(path.join(__dirname, fileName)));
}

function handleRequest(request, response) {
  const { method, url } = request;

  // Rotas que não exigem login
  if (url === '/login' && method === 'POST') return handleLogin(request, response);

  if (!isLoggedIn(request)) {
    if (url.startsWith('/api/')) return sendResponse(response, 401, 'text/plain', 'Faça login');
    return sendResponse(response, 200, 'text/html', loginPage(''));
  }

  // Rotas protegidas
  if (url === '/api/data' && method === 'GET')
    return sendResponse(response, 200, 'application/json', JSON.stringify(readData()));

  // Exigir JSON impede que outros sites enviem dados em seu nome
  if (url === '/api/data' && method === 'PATCH' && request.headers['content-type'] === 'application/json')
    return handleSaveData(request, response);

  const publicFile = PUBLIC_FILES[url.split('?')[0]];
  if (method === 'GET' && publicFile) return sendPublicFile(response, publicFile);

  sendResponse(response, 404, 'text/plain', 'Não encontrado');
}

// ---------- Início ----------
const server = http.createServer((request, response) => {
  try {
    handleRequest(request, response);
  } catch (error) {
    console.error(error);
    sendResponse(response, 500, 'text/plain', 'Erro no servidor');
  }
});

server.listen(PORT, () => console.log(`Finanças em http://localhost:${PORT}`));