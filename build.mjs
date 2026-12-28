// Copies the shared engine into the app and the API, and stamps the offline cache with a hash of the app's files.
import fs from 'node:fs'; import crypto from 'node:crypto'; import path from 'node:path';
const root = path.dirname(new URL(import.meta.url).pathname), at = (p) => path.join(root, p);
fs.copyFileSync(at('shared/engine.js'), at('app/engine.js')); fs.copyFileSync(at('shared/engine.js'), at('api/Engine.gs'));
const hash = crypto.createHash('sha256');
for (const f of fs.readdirSync(at('app'), { recursive: true }).map(String).sort()) if (f !== 'sw.js' && fs.statSync(at('app/' + f)).isFile()) hash.update(f).update(fs.readFileSync(at('app/' + f)));
const v = hash.digest('hex').slice(0, 12);
fs.writeFileSync(at('app/sw.js'), fs.readFileSync(at('app/sw.js'), 'utf8').replace(/var VERSION = '[^']*'/, `var VERSION = '${v}'`));
console.log('built', v);
