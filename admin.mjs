import { db, hash } from './db.mjs';

if (process.stdin.isTTY) {
  console.error('Forneça a senha pela entrada padrão. Veja o README.');
  process.exit(1);
}
let password = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) password += chunk;
password = password.replace(/\r?\n$/, '');
if (password.length < 12 || password.length > 200) {
  console.error('A senha administrativa deve ter de 12 a 200 caracteres.');
  process.exit(1);
}
db.prepare('INSERT INTO admin VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET password=excluded.password').run(await hash(password));
console.log('Senha administrativa configurada.');
