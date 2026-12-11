import { createServer } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { db, hash, verify } from './db.mjs';
import * as view from './views.mjs';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const secure = process.env.SECURE_COOKIES === '1';
const css = readFileSync(new URL('./public/style.css', import.meta.url));
const sessions = new Map();
const attempts = new Map();
const dummyPassword = await hash(randomBytes(32).toString('hex'));
const randomToken = () => randomBytes(32).toString('hex');
const fingerprint = value => createHash('sha256').update(value).digest('hex');
const adminPassword = db.prepare('SELECT password FROM admin WHERE id=1');
const caseById = db.prepare('SELECT * FROM cases WHERE id=?');
const caseByNumber = db.prepare('SELECT * FROM cases WHERE number=?');
const history = db.prepare('SELECT date, title, detail FROM updates WHERE case_id=? ORDER BY date DESC, id DESC');
const feedback = new Map([
  ['dados', 'Dados do processo salvos.'],
  ['novo', 'Processo cadastrado.'],
  ['publicado', 'Atualização publicada no portal do cliente.']
]);

setInterval(() => {
  const now = Date.now();
  for (const map of [sessions, attempts]) {
    for (const [key, value] of map) if (value.expires <= now) map.delete(key);
  }
}, 60_000).unref();

function setSession(response, previous, access = {}) {
  sessions.delete(previous);
  if (sessions.size >= 10_000) sessions.delete(sessions.keys().next().value);
  const id = randomToken();
  const seconds = access.admin ? 3600 : 1800;
  const session = { id, csrf: randomToken(), expires: Date.now() + seconds * 1000, ...access };
  sessions.set(id, session);
  response.setHeader('Set-Cookie', `portal=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? '; Secure' : ''}`);
  return session;
}

function allowAttempt(ip, scope) {
  const key = scope + ':' + ip;
  const now = Date.now();
  let entry = attempts.get(key);
  if (!entry || entry.expires <= now) {
    if (attempts.size >= 10_000 && !entry) return false;
    entry = { count: 0, expires: now + 10 * 60_000 };
    attempts.set(key, entry);
  }
  entry.count++;
  return entry.count <= (scope === 'admin' ? 10 : 20);
}

const send = (response, page, code = 200) => {
  response.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(page);
};
const redirect = (response, path) => {
  response.writeHead(303, { Location: path });
  response.end();
};
const errorPage = (response, message, code) => send(response, view.layout(message,
  `<div class="pagehead"><h1>${view.escape(message)}</h1><a href="/">← Voltar ao portal</a></div>`), code);

async function readForm(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') return null;
  if (Number(request.headers['content-length']) > 64_000) return null;
  let data = '';
  request.setEncoding('utf8');
  for await (const chunk of request) {
    data += chunk;
    if (Buffer.byteLength(data) > 64_000) return null;
  }
  return new URLSearchParams(data);
}

const normalize = number => /^[\d.\s-]{1,40}$/.test(number) ? number.replace(/\D/g, '') : '';
const dateValid = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))
  && new Date(date).toISOString().slice(0, 10) === date && !date.startsWith('0000');

export async function handle(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  if (secure) response.setHeader('Strict-Transport-Security', 'max-age=31536000');

  const url = new URL(request.url, 'http://localhost');
  const path = url.pathname;
  const post = request.method === 'POST';
  if (request.method === 'GET' && path === '/healthz') {
    db.prepare('SELECT 1 FROM admin LIMIT 1').get();
    response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return response.end('OK');
  }
  if (!post && request.method !== 'GET') return errorPage(response, 'Método indisponível', 405);
  if (!post && path === '/style.css') {
    response.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
    return response.end(css);
  }

  const id = request.headers.cookie?.match(/(?:^|;\s*)portal=([a-f0-9]{64})(?:;|$)/)?.[1];
  let session = sessions.get(id);
  if (!session || session.expires <= Date.now()) session = setSession(response, id);
  const { csrf } = session;

  let form;
  if (post) {
    form = await readForm(request);
    if (!form || form.get('csrf') !== csrf) return errorPage(response, 'Formulário expirado ou inválido', 403);
  }
  const value = name => form.get(name)?.trim() || '';
  const password = form?.get('password') || '';

  if (post && path === '/sair') {
    setSession(response, session.id);
    return redirect(response, session.admin ? '/admin' : '/');
  }
  if (!post && path === '/') return send(response, view.portal(csrf));

  if (post && path === '/consultar') {
    const number = value('number');
    if (!allowAttempt(request.socket.remoteAddress, 'client')) {
      return send(response, view.portal(csrf, 'Muitas tentativas. Aguarde alguns minutos para tentar novamente.', number.slice(0, 40)), 429);
    }
    const record = caseByNumber.get(normalize(number));
    if (password.length > 200 || !await verify(password, record?.password || dummyPassword) || !record) {
      return send(response, view.portal(csrf, 'Confira o número do processo e a senha e tente novamente.', number.slice(0, 40)), 401);
    }
    setSession(response, session.id, { caseId: record.id, credential: fingerprint(record.password) });
    return redirect(response, '/andamento');
  }

  if (!post && path === '/andamento') {
    const record = session.caseId && caseById.get(session.caseId);
    if (!record || session.credential !== fingerprint(record.password)) return redirect(response, '/');
    return send(response, view.result(record, history.all(record.id), csrf));
  }

  if (post && path === '/admin/entrar') {
    if (!allowAttempt(request.socket.remoteAddress, 'admin')) {
      return send(response, view.login(csrf, 'Muitas tentativas. Aguarde alguns minutos para tentar novamente.'), 429);
    }
    const stored = adminPassword.get()?.password;
    if (password.length > 200 || !await verify(password, stored || dummyPassword) || !stored) {
      return send(response, view.login(csrf, 'Confira a senha administrativa e tente novamente.'), 401);
    }
    setSession(response, session.id, { admin: true, credential: fingerprint(stored) });
    return redirect(response, '/admin');
  }

  if (!path.startsWith('/admin/') && path !== '/admin') return errorPage(response, 'Página não encontrada', 404);
  const stored = session.admin && adminPassword.get()?.password;
  if (!stored || fingerprint(stored) !== session.credential) {
    return post ? errorPage(response, 'Entre no painel para continuar', 403) : send(response, view.login(csrf));
  }
  if (!post && path === '/admin') {
    return send(response, view.dashboard(db.prepare('SELECT id,number,title,status FROM cases ORDER BY id DESC').all(), csrf));
  }

  const match = path.match(/^\/admin\/processos\/(\d+)(\/atualizacoes)?$/);
  const isNew = path === '/admin/novo';
  const record = match && caseById.get(Number(match[1]));
  if (!isNew && !record) return errorPage(response, 'Processo não encontrado', 404);
  const updates = record ? history.all(record.id) : [];
  if (!post && !match?.[2]) return send(response, view.editor(record, updates, csrf, { saved: feedback.get(url.searchParams.get('salvo')) }));

  if (post && match?.[2]) {
    const draft = { date: value('date'), updateTitle: value('updateTitle'), detail: value('detail') };
    if (!dateValid(draft.date) || !draft.updateTitle || draft.updateTitle.length > 200 || !draft.detail || draft.detail.length > 4000) {
      return send(response, view.editor(record, updates, csrf, { error: 'Confira a data, o título e a descrição da atualização.', draft }), 422);
    }
    db.prepare('INSERT INTO updates(case_id,date,title,detail) VALUES(?,?,?,?)').run(record.id, draft.date, draft.updateTitle, draft.detail);
    return redirect(response, `/admin/processos/${record.id}?salvo=publicado`);
  }
  if (!post) return errorPage(response, 'Página não encontrada', 404);

  const values = { number: value('number'), title: value('title'), court: value('court'), status: value('status'), summary: value('summary') };
  const { title, court, status, summary } = values;
  const number = normalize(values.number);
  const invalid = message => send(response, view.editor(record, updates, csrf, { error: message, values }), 422);
  if (!number || !title || !status || [title, court, status].some(text => text.length > 200) || summary.length > 4000) {
    return invalid('Confira o número, o título e a situação do processo.');
  }
  if ((isNew || password) && (password.trim().length < 12 || password.length > 200)) {
    return invalid('Informe uma senha de acesso de 12 a 200 caracteres.');
  }

  const newPassword = password ? await hash(password) : null;
  try {
    if (isNew) {
      const result = db.prepare('INSERT INTO cases(number,title,court,status,summary,password) VALUES(?,?,?,?,?,?)')
        .run(number, title, court, status, summary, newPassword);
      return redirect(response, `/admin/processos/${result.lastInsertRowid}?salvo=novo`);
    }
    db.prepare('UPDATE cases SET number=?,title=?,court=?,status=?,summary=?,password=COALESCE(?,password) WHERE id=?')
      .run(number, title, court, status, summary, newPassword, record.id);
    return redirect(response, `/admin/processos/${record.id}?salvo=dados`);
  } catch (error) {
    if (error.errcode === 2067) return invalid('Já existe um processo com esse número.');
    throw error;
  }
}

if (import.meta.main) createServer((request, response) => {
  handle(request, response).catch(error => {
    console.error(error);
    if (response.headersSent) return response.end();
    errorPage(response, 'Não foi possível concluir a operação', 500);
  });
}).listen(port, host, () => console.log(`Portal Processual em http://${host}:${port}`));
