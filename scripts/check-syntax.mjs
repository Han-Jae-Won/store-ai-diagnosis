// 화면 코드(public/)는 브라우저용 ES 모듈이라 그대로 node --check 할 수 없어
// 임시 .mjs로 복사해 문법만 검사한다. 서버 코드(api/, lib/)는 그대로 검사한다.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const list = (dir) => readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.js')).map((f) => path.join(dir, f));
const browser = [...list('public'), ...list('public/js')];
const server = [...list('api'), ...list('lib'), ...list('scripts')];
const tmp = mkdtempSync(path.join(tmpdir(), 'syntax-'));
let failed = 0;
for (const file of [...browser, ...server]) {
  let target = path.join(root, file);
  if (browser.includes(file)) {
    target = path.join(tmp, file.replace(/[/\\]/g, '_').replace(/\.js$/, '.mjs'));
    copyFileSync(path.join(root, file), target);
  }
  try {
    execFileSync(process.execPath, ['--check', target], { stdio: 'pipe' });
    console.log(`ok  ${file}`);
  } catch (e) {
    failed += 1;
    console.error(`ERR ${file}\n${e.stderr}`);
  }
}
if (failed) process.exit(1);
