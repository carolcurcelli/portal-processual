const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (value = '') => String(value).replace(/[&<>"']/g, character => entities[character]);

export function layout(title, main, { admin = false, auth = false, csrf = '' } = {}) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escape(title)} · Portal Processual</title><link rel="stylesheet" href="/style.css">
    </head><body><a class="skip" href="#conteudo">Ir para o conteúdo</a>
    <header class="top"><div class="shell bar"><a class="brand" href="/"> <span class="mark" aria-hidden="true"><i></i></span>Portal Processual</a>
    ${auth ? `<nav><a href="/admin">Processos</a>${logout(csrf, 'Sair do painel')}</nav>` :
    `<a class="navlink" href="${admin ? '/' : '/admin'}">${admin ? 'Portal do cliente' : 'Área administrativa'} <span aria-hidden="true">↗</span></a>`}
    </div></header>
    <main id="conteudo" class="shell">${main}</main>
    <footer><div class="shell foot"><span>Portal Processual</span><span>Acompanhamento de processos</span></div></footer></body></html>`;
}

export const token = csrf => `<input type="hidden" name="csrf" value="${escape(csrf)}">`;
export const logout = (csrf, label) => `<form method="post" action="/sair">${token(csrf)}<button class="text-button">${label}</button></form>`;
const alert = error => error ? `<p role="alert" class="alert">${escape(error)}</p>` : '';
const field = (label, name, { value = '', type = 'text', help = '', placeholder = '', required = true, autocomplete = 'off', max = 200, min = 0 } = {}) =>
  `<label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" value="${escape(value)}" placeholder="${placeholder}" autocomplete="${autocomplete}" maxlength="${max}" ${min ? `minlength="${min}"` : ''} ${required ? 'required' : ''} ${help ? `aria-describedby="${name}-help"` : ''}>${help ? `<small id="${name}-help">${help}</small>` : ''}`;
const area = (label, name, value, required = false) =>
  `<label for="${name}">${label}</label><textarea id="${name}" name="${name}" maxlength="4000" rows="4" ${required ? 'required' : ''}>${escape(value)}</textarea>`;

export function portal(csrf, error = '', number = '') {
  return layout('Consultar processo', `<div class="portal">
    <section class="intro"><div class="motif" aria-hidden="true"></div><div class="intro-copy">
    <p class="eyebrow">PORTAL DO CLIENTE</p><h1>Acompanhe<br>seu processo<span>.</span></h1>
    <p>Consulte a situação do seu processo e veja as atualizações registradas pelo escritório.</p></div></section>
    <section class="card consult"><p class="eyebrow">ACESSO À CONSULTA</p><h2>Consultar processo</h2>
    <p class="muted">Informe o número do processo e a senha fornecida pelo escritório.</p>
    ${alert(error)}<form method="post" action="/consultar">${token(csrf)}
    ${field('Número do processo', 'number', { value: number, placeholder: '0000000-00.0000.0.00.0000', max: 40 })}
    ${field('Senha de acesso', 'password', { type: 'password', autocomplete: 'current-password' })}
    <button class="primary">Consultar processo <span aria-hidden="true">→</span></button></form>
    <p class="help">Precisa da senha? Fale com o escritório.</p></section></div>`);
}

export function login(csrf, error = '') {
  return layout('Área administrativa', `<section class="card login"><p class="eyebrow">ÁREA ADMINISTRATIVA</p>
    <h1>Entrar no painel</h1><p class="muted">Acesse o painel para cadastrar processos e publicar atualizações.</p>
    ${alert(error)}<form method="post" action="/admin/entrar">${token(csrf)}
    ${field('Senha administrativa', 'password', { type: 'password', autocomplete: 'current-password' })}
    <button class="primary">Entrar <span aria-hidden="true">→</span></button></form></section>`, { admin: true });
}

export function formatNumber(number) {
  return number.replace(/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/, '$1-$2.$3.$4.$5.$6');
}

function timeline(updates) {
  return updates.length ? `<ol class="timeline">${updates.map(update => `<li>
    <time datetime="${escape(update.date)}">${escape(update.date.split('-').reverse().join('/'))}</time>
    <h3>${escape(update.title)}</h3><p class="preserve">${escape(update.detail)}</p>
    </li>`).join('')}</ol>` : '<p class="muted">Ainda não há atualizações publicadas.</p>';
}

export function result(record, updates, csrf) {
  return layout('Andamento do processo', `<div class="pagehead">${logout(csrf, '← Encerrar consulta')}
    <p class="eyebrow">ANDAMENTO DO PROCESSO</p><h1>${escape(record.title)}</h1>
    <p class="case-number">${escape(formatNumber(record.number))}</p></div>
    <div class="result-grid"><section class="card"><h2>Situação atual</h2><p class="status">${escape(record.status)}</p>
    ${record.court ? `<p><strong>Órgão julgador</strong><br>${escape(record.court)}</p>` : ''}
    ${record.summary ? `<p class="preserve">${escape(record.summary)}</p>` : ''}</section>
    <section class="card"><h2>Histórico de atualizações</h2>${timeline(updates)}</section></div>`);
}

export function dashboard(cases, csrf) {
  return layout('Processos', `<div class="pagehead dashboard-head"><div><p class="eyebrow">ÁREA ADMINISTRATIVA</p>
    <h1>Processos</h1></div><a class="primary" href="/admin/novo">Cadastrar processo <span aria-hidden="true">+</span></a></div>
    <section class="card"><h2>Processos cadastrados</h2>${cases.length ? `<ul class="case-list">${cases.map(record =>
    `<li><a href="/admin/processos/${record.id}"><div><strong>${escape(record.title)}</strong><small>${escape(formatNumber(record.number))}</small></div>
    <span class="status">${escape(record.status)}</span><span aria-hidden="true">→</span></a></li>`).join('')}</ul>`
    : '<p class="muted">Ainda não há processos cadastrados.</p>'}</section>`, { auth: true, csrf });
}

export function editor(record, updates, csrf, { error = '', saved = '', values = null, draft = null } = {}) {
  const id = record?.id;
  const current = values || record || {};
  const update = draft || {};
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  return layout(id ? 'Editar processo' : 'Cadastrar processo', `<div class="pagehead">
    <a href="/admin">← Voltar para processos</a><h1>${id ? 'Editar processo' : 'Cadastrar processo'}</h1></div>
    ${alert(error)}${saved ? `<p class="notice" role="status">${escape(saved)}</p>` : ''}
    <div class="editor-grid"><section class="card"><h2>Dados do processo</h2>
    <form method="post" action="${id ? `/admin/processos/${id}` : '/admin/novo'}">${token(csrf)}
    ${field('Número do processo', 'number', { value: formatNumber(current.number || ''), max: 40 })}
    ${field('Título', 'title', { value: current.title })}
    ${field('Órgão julgador', 'court', { value: current.court, required: false })}
    ${field('Situação atual', 'status', { value: current.status, placeholder: 'Ex.: Aguardando decisão' })}
    ${area('Resumo para o cliente', 'summary', current.summary)}
    ${field(id ? 'Nova senha de acesso' : 'Senha de acesso', 'password', {
      type: 'password', required: !id, min: 12, autocomplete: 'new-password',
      help: id ? 'Preencha para trocar a senha. Use pelo menos 12 caracteres.' : 'Use pelo menos 12 caracteres e compartilhe a senha com o cliente.'
    })}
    <button class="primary">${id ? 'Salvar dados' : 'Cadastrar processo'}</button></form></section>
    ${id ? `<div class="stack"><section class="card"><h2>Publicar atualização</h2>
    <form method="post" action="/admin/processos/${id}/atualizacoes">${token(csrf)}
    ${field('Data', 'date', { value: update.date || date, type: 'date' })}
    ${field('Título da atualização', 'updateTitle', { value: update.updateTitle })}
    ${area('Descrição', 'detail', update.detail, true)}
    <button class="primary">Publicar atualização</button></form></section>
    <section class="card"><h2>Histórico publicado</h2>${timeline(updates)}</section></div>` : ''}</div>`, { auth: true, csrf });
}
