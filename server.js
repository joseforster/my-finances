const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;
const PASSWORD = process.env.PASSWORD || '';
const FILE = path.join(__dirname, 'data', 'data.json');
// Só estes arquivos podem ser acessados pelo navegador
const PAGES = { '/': ['index.html', 'text/html'], '/style.css': ['style.css', 'text/css'], '/app.js': ['app.js', 'text/javascript'] };

if (!PASSWORD) {
  console.error('Defina a senha na variável PASSWORD');
  process.exit(1);
}

// O cookie é "validade.assinatura": só quem sabe a senha consegue criar um
const sign = text => crypto.createHmac('sha256', PASSWORD).update(text).digest('hex');
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(sign(a)), Buffer.from(sign(b)));
const loggedIn = req => {
  const [, expires, signature] = /(?:^|; )session=(\d+)\.([a-f0-9]+)/.exec(req.headers.cookie || '') || [];
  return expires > Date.now() && same(signature, sign(expires));
};
let failures = 0; // no máximo 10 senhas erradas por minuto
setInterval(() => failures = 0, 60000).unref();

const loginPage = message => `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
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
<button>Entrar</button><div role="alert">${message}</div></form></html>`;

fs.mkdirSync(path.dirname(FILE), { recursive: true });
const read = () => fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};

function write(changes) {
  const data = read();
  for (const [year, values] of Object.entries(changes)) {
    if (!/^\d{4}$/.test(year)) continue;
    data[year] = { ...data[year], ...values };
  }
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(data, null, 1));
  fs.renameSync(FILE + '.tmp', FILE); // nunca deixa o arquivo pela metade
}

http.createServer((req, res) => {
  const reply = (status, type, body = '', headers = {}) => {
    res.writeHead(status, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(body);
  };

  if (req.url === '/login' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 1e4) req.destroy(); });
    req.on('end', () => {
      if (failures >= 10) return reply(429, 'text/html', loginPage('Muitas tentativas. Espere um minuto.'));
      if (!same(new URLSearchParams(body).get('password') || '', PASSWORD)) {
        failures++;
        return reply(401, 'text/html', loginPage('Senha incorreta'));
      }
      const expires = String(Date.now() + 30 * 864e5); // 30 dias
      reply(303, 'text/plain', '', { Location: '/',
        'Set-Cookie': `session=${expires}.${sign(expires)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000` });
    });
    return;
  }

  if (!loggedIn(req))
    return req.url.startsWith('/api/')
      ? reply(401, 'text/plain', 'Faça login')
      : reply(200, 'text/html', loginPage(''));

  try {
    if (req.url === '/api/data' && req.method === 'GET')
      return reply(200, 'application/json', JSON.stringify(read()));

    if (req.url === '/api/data' && req.method === 'PATCH' && req.headers['content-type'] === 'application/json') {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', chunk => { body += chunk; if (body.length > 1e6) req.destroy(); });
      req.on('end', () => {
        try { write(JSON.parse(body)); reply(204, 'text/plain'); }
        catch (e) { console.error(e); reply(500, 'text/plain', 'Erro ao salvar'); }
      });
      return;
    }

    const page = PAGES[req.url.split('?')[0]];
    if (req.method === 'GET' && page)
      return reply(200, page[1], fs.readFileSync(path.join(__dirname, page[0])));

    reply(404, 'text/plain', 'Não encontrado');
  } catch (e) {
    console.error(e);
    reply(500, 'text/plain', 'Erro no servidor');
  }
}).listen(PORT, () => console.log(`Finanças em http://localhost:${PORT}`));