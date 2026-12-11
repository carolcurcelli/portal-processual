import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import * as view from './views.mjs';

const randomToken = () => randomBytes(32).toString('hex');
const digest = value => createHash('sha256').update(value).digest();
const fingerprint = value => digest(value).toString('hex');
const dummyPassword = '0'.repeat(64) + ':' + '0'.repeat(64);
const feedback = new Map([
  ['dados', 'Dados do processo salvos.'],
  ['novo', 'Processo cadastrado.'],
  ['publicado', 'Atualização publicada no portal do cliente.']
]);

async function readForm(request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') return null;
  if (!request.body || Number(request.headers.get('content-length')) > 64_000) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let data = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return new URLSearchParams(data + decoder.decode());
    size += value.byteLength;
    if (size > 64_000) {
      await reader.cancel();
      return null;
    }
    data += decoder.decode(value, { stream: true });
  }
}

const normalize = number => /^[\d.\s-]{1,40}$/.test(number) ? number.replace(/\D/g, '') : '';
const dateValid = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))
  && new Date(date).toISOString().slice(0, 10) === date && !date.startsWith('0000');

async function handle(request, env) {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin'
  });
  const send = (page, code = 200) => {
    headers.set('Content-Type', 'text/html; charset=utf-8');
    return new Response(page, { status: code, headers });
  };
  const redirect = location => {
    headers.set('Location', location);
    return new Response(null, { status: 303, headers });
  };
  const errorPage = (message, code) => send(view.layout(message,
    `<div class="pagehead"><h1>${view.escape(message)}</h1><a href="/">← Voltar ao portal</a></div>`), code);

  const url = new URL(request.url);
  const path = url.pathname;
  const post = request.method === 'POST';
  const secure = url.protocol === 'https:';
  if (!secure && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    if (request.method !== 'GET') return errorPage('Acesse o portal por HTTPS', 403);
    url.protocol = 'https:';
    headers.set('Location', url.href);
    return new Response(null, { status: 308, headers });
  }
  if (secure) headers.set('Strict-Transport-Security', 'max-age=31536000');
  if (!post && request.method !== 'GET') return errorPage('Método indisponível', 405);
  const query = (sql, ...values) => values.length ? env.DB.prepare(sql).bind(...values) : env.DB.prepare(sql);
  if (!post && path === '/healthz') {
    await query('SELECT id FROM cases LIMIT 1').first();
    return new Response('OK', { headers });
  }

  const cookieName = secure ? '__Host-portal' : 'portal';
  const cookie = request.headers.get('cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const validCookie = /^[a-f0-9]{64}$/.test(cookie || '');
  const id = validCookie ? cookie : randomToken();
  const csrf = fingerprint('csrf:' + id);
  const sessionId = fingerprint(id);
  const now = Date.now();
  const setCookie = (token, seconds) => headers.set('Set-Cookie',
    `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? '; Secure' : ''}`);
  if (!validCookie) setCookie(id, 1800);
  const getSession = () => query('SELECT admin,case_id,credential FROM sessions WHERE id=? AND expires>?', sessionId, now).first();
  const clearSession = () => query('DELETE FROM sessions WHERE id=?', sessionId);
  async function startSession(admin, caseId, credential) {
    const token = randomToken();
    const seconds = admin ? 3600 : 1800;
    await env.DB.batch([
      clearSession(),
      query('DELETE FROM sessions WHERE expires<=?', now),
      query('INSERT INTO sessions VALUES (?,?,?,?,?)', fingerprint(token), now + seconds * 1000, Number(admin), caseId, credential)
    ]);
    setCookie(token, seconds);
  }

  let form;
  if (post) {
    if (!validCookie || request.headers.get('origin') !== url.origin) return errorPage('Formulário expirado ou inválido', 403);
    form = await readForm(request);
    if (!form || form.get('csrf') !== csrf) return errorPage('Formulário expirado ou inválido', 403);
  }
  const value = name => form.get(name)?.trim() || '';
  const password = form?.get('password') || '';
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const caseById = caseId => query('SELECT * FROM cases WHERE id=?', caseId).first();
  const history = async caseId => (await query(
    'SELECT date,title,detail FROM updates WHERE case_id=? ORDER BY date DESC,id DESC', caseId).all()).results;
  const adminPassword = env.ADMIN_PASSWORD?.trim().length >= 16 && env.ADMIN_PASSWORD.length <= 200 ? env.ADMIN_PASSWORD : null;
  const pepper = env.PASSWORD_PEPPER;
  const keyedDigest = (scope, salt, value) => createHmac('sha256', pepper)
    .update(JSON.stringify([scope, salt, value])).digest();
  const adminCredential = () => keyedDigest('admin', '', adminPassword);
  const caseHash = value => {
    const salt = randomToken();
    return salt + ':' + keyedDigest('case', salt, value).toString('hex');
  };
  const caseVerify = (value, stored) => {
    const [salt, expected] = stored.split(':');
    return timingSafeEqual(keyedDigest('case', salt, value), Buffer.from(expected, 'hex'));
  };

  if (post && path === '/sair') {
    const session = await getSession();
    await clearSession().run();
    setCookie('', 0);
    return redirect(session?.admin ? '/admin' : '/');
  }
  if (!post && path === '/') return send(view.portal(csrf));

  if (post && path === '/consultar') {
    const number = value('number');
    if (!(await env.CLIENT_LIMIT.limit({ key: ip })).success) {
      return send(view.portal(csrf, 'Muitas tentativas. Aguarde um minuto para tentar novamente.', number.slice(0, 40)), 429);
    }
    if (!pepper) return errorPage('Consulta temporariamente indisponível', 503);
    const record = await query('SELECT id,password FROM cases WHERE number=?', normalize(number)).first();
    if (password.length > 200 || !caseVerify(password, record?.password || dummyPassword) || !record) {
      return send(view.portal(csrf, 'Confira o número do processo e a senha e tente novamente.', number.slice(0, 40)), 401);
    }
    await startSession(false, record.id, fingerprint(record.password));
    return redirect('/andamento');
  }

  if (!post && path === '/andamento') {
    const session = await getSession();
    const record = session?.case_id && await caseById(session.case_id);
    if (!record || session.credential !== fingerprint(record.password)) return redirect('/');
    return send(view.result(record, await history(record.id), csrf));
  }

  if (post && path === '/admin/entrar') {
    if (!(await env.ADMIN_LIMIT.limit({ key: ip })).success) {
      return send(view.login(csrf, 'Muitas tentativas. Aguarde um minuto para tentar novamente.'), 429);
    }
    if (!pepper || !adminPassword || password.length > 200 || !timingSafeEqual(keyedDigest('admin', '', password), adminCredential())) {
      return send(view.login(csrf, 'Confira a senha administrativa e tente novamente.'), 401);
    }
    await startSession(true, null, adminCredential().toString('hex'));
    return redirect('/admin');
  }

  if (!path.startsWith('/admin/') && path !== '/admin') return errorPage('Página não encontrada', 404);
  const session = validCookie ? await getSession() : null;
  if (!pepper || !adminPassword || !session?.admin || adminCredential().toString('hex') !== session.credential) {
    return post ? errorPage('Entre no painel para continuar', 403) : send(view.login(csrf));
  }
  if (!post && path === '/admin') {
    const { results } = await query('SELECT id,number,title,status FROM cases ORDER BY id DESC').all();
    return send(view.dashboard(results, csrf));
  }

  const match = path.match(/^\/admin\/processos\/(\d+)(\/atualizacoes)?$/);
  const isNew = path === '/admin/novo';
  const record = match && await caseById(Number(match[1]));
  if (!isNew && !record) return errorPage('Processo não encontrado', 404);
  const renderEditor = async (options, status = 200) =>
    send(view.editor(record, record ? await history(record.id) : [], csrf, options), status);
  if (!post && !match?.[2]) return renderEditor({ saved: feedback.get(url.searchParams.get('salvo')) });

  if (post && match?.[2]) {
    const draft = { date: value('date'), updateTitle: value('updateTitle'), detail: value('detail') };
    if (!dateValid(draft.date) || !draft.updateTitle || draft.updateTitle.length > 200 || !draft.detail || draft.detail.length > 4000) {
      return renderEditor({ error: 'Confira a data, o título e a descrição da atualização.', draft }, 422);
    }
    await query('INSERT INTO updates(case_id,date,title,detail) VALUES(?,?,?,?)', record.id, draft.date, draft.updateTitle, draft.detail).run();
    return redirect(`/admin/processos/${record.id}?salvo=publicado`);
  }
  if (!post) return errorPage('Página não encontrada', 404);

  const values = { number: value('number'), title: value('title'), court: value('court'), status: value('status'), summary: value('summary') };
  const { title, court, status, summary } = values;
  const number = normalize(values.number);
  const invalid = message => renderEditor({ error: message, values }, 422);
  if (!number || !title || !status || [title, court, status].some(text => text.length > 200) || summary.length > 4000) {
    return invalid('Confira o número, o título e a situação do processo.');
  }
  if ((isNew || password) && (password.trim().length < 12 || password.length > 200)) {
    return invalid('Informe uma senha de acesso de 12 a 200 caracteres.');
  }

  const newPassword = password ? caseHash(password) : null;
  if (isNew) {
    const created = await query('INSERT INTO cases(number,title,court,status,summary,password) VALUES(?,?,?,?,?,?) ON CONFLICT(number) DO NOTHING RETURNING id',
      number, title, court, status, summary, newPassword).first();
    return created ? redirect(`/admin/processos/${created.id}?salvo=novo`) : invalid('Já existe um processo com esse número.');
  }
  const updated = await query('UPDATE OR IGNORE cases SET number=?,title=?,court=?,status=?,summary=?,password=COALESCE(?,password) WHERE id=? RETURNING id',
    number, title, court, status, summary, newPassword, record.id).first();
  return updated ? redirect(`/admin/processos/${record.id}?salvo=dados`) : invalid('Já existe um processo com esse número.');
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (error) {
      console.error('Falha ao processar a solicitação', error.name);
      return new Response('Não foi possível concluir a operação.', {
        status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
      });
    }
  }
};
