// npm run test:app (ADENDO 03, C1/C5): binário real compilado + WebdriverIO + tauri-driver.
// Roda numa pasta temporária (PRISMA_HOME), nunca nos Documentos e na configuração de quem testa.
// Gera test-results/app.json, que o verify --full junta ao relatório.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from 'node:test';
import { folderBytes, quotaProblem } from './falhas';

const ROOT = join(import.meta.dirname, '..');
const overQuota = quotaProblem(folderBytes(ROOT)); // limite de 60 GB: a compilação abaixo cresce alguns GB
if (overQuota) {
  console.error(overQuota);
  process.exit(1);
}
const sh = (cmd: string, env: NodeJS.ProcessEnv = process.env) => { const r = spawnSync(cmd, { cwd: ROOT, shell: true, stdio: 'inherit', env }); if (r.status !== 0) throw new Error(`falhou: ${cmd}`); };

// 1. msedgedriver da mesma versão do WebView2, o motor de página que o app usa. No PC do usuário ele acompanha o Edge;
// no windows-latest do GitHub pode estar noutra versão (o test:app nunca abria a sessão lá, v0.10.0). Sem WebView2
// registrado, vale a versão do Edge.
const ps = (cmd: string) => spawnSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' }).stdout.trim();
const VERSION = /^\d+\.\d+\.\d+\.\d+$/;
const edge = ps('(Get-Item "${env:ProgramFiles(x86)}\\Microsoft\\Edge\\Application\\msedge.exe").VersionInfo.ProductVersion');
const WV2 = 'Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'; // cliente do WebView2 Runtime
const webview = ps(`foreach ($p in @('HKLM:\\SOFTWARE\\WOW6432Node\\${WV2}', 'HKLM:\\SOFTWARE\\${WV2}', 'HKCU:\\Software\\${WV2}')) { $v = (Get-ItemProperty -Path $p -Name pv -ErrorAction SilentlyContinue).pv; if ($v -and $v -ne '0.0.0.0') { $v; break } }`);
console.log(`Edge ${edge || '(não encontrado)'}; WebView2 ${webview || '(não encontrado)'}`);
const version = VERSION.test(webview) ? webview : edge;
if (!VERSION.test(version)) throw new Error(`Versão do WebView2 e do Edge não encontradas (${webview} / ${edge})`);
const driverDir = join(ROOT, 'node_modules/.cache/msedgedriver', version);
const driver = join(driverDir, 'msedgedriver.exe');
if (!existsSync(driver)) {
  mkdirSync(driverDir, { recursive: true });
  const zip = join(driverDir, 'edgedriver_win64.zip');
  console.log(`Baixando msedgedriver ${version} de msedgedriver.microsoft.com`);
  const res = await fetch(`https://msedgedriver.microsoft.com/${version}/edgedriver_win64.zip`);
  if (!res.ok) throw new Error(`Download do msedgedriver falhou: HTTP ${res.status}`);
  writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  // tar (Windows 10 e 11): o Expand-Archive do powershell 5.1, chamado de dentro do PowerShell 7 (passo do
  // release.yml), carrega o módulo do 7 e falha com MethodCountCouldNotFindBest sem devolver erro (v0.10.0)
  sh(`tar -xf "${zip}" -C "${driverDir}"`);
}
if (!existsSync(driver)) throw new Error(`msedgedriver não encontrado depois de extrair: ${driver}`);
const tauriDriver = join(process.env.USERPROFILE ?? '', '.cargo/bin/tauri-driver.exe');
if (!existsSync(tauriDriver)) sh('cargo install tauri-driver --locked');

// 2. binário de depuração (PRISMA_HOME só vale nele)
// O Prisma é instância única (pelo identificador): com outro Prisma aberto, o app de teste entregaria os
// arquivos a ele e sairia. Melhor parar com uma mensagem clara.
const others = spawnSync('powershell', ['-NoProfile', '-Command', '(Get-Process prisma -ErrorAction SilentlyContinue | ForEach-Object { $_.Path }) -join "|"'], { encoding: 'utf8' }).stdout.trim();
if (others) {
  console.error(`test:app: feche o Prisma que está aberto antes (${others}). Com ele aberto, a instância única desviaria os testes para a janela dele.`);
  process.exit(1);
}

// pasta de compilação própria: não disputa o prisma.exe com um `npm run tauri dev` aberto
const TARGET = join(ROOT, 'src-tauri/target/app-test');
if (!process.argv.includes('--sem-build')) sh('npx tauri build --debug --no-bundle', { ...process.env, CARGO_TARGET_DIR: TARGET });
const app = join(TARGET, 'debug/prisma.exe');

// 3. pasta de teste com os arquivos de exemplo
const home = mkdtempSync(join(tmpdir(), 'prisma-app-'));
cpSync(join(ROOT, 'tests/fixtures/usina-boa-vista'), join(home, 'Usina Boa Vista'), { recursive: true });
const env = { ...process.env, PRISMA_HOME: home, PRISMA_APP: app };

// 3b. diagnóstico: o app abre sozinho? (no Actions a sessão do driver não abria e não se sabia se o app chegava a subir)
{
  const probe = spawn(app, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  probe.stdout.on('data', (c) => (out += c));
  probe.stderr.on('data', (c) => (out += c));
  const exit = await new Promise<number | null | 'vivo'>((r) => { probe.on('exit', (code) => r(code)); setTimeout(() => r('vivo'), 10_000); });
  console.log(exit === 'vivo' ? 'app: abriu e continuou rodando por 10 s' : `app: fechou sozinho com código ${exit}`);
  if (out.trim()) console.log(`app (saída): ${out.trim().slice(0, 2000)}`);
  probe.kill();
  spawnSync('powershell', ['-NoProfile', '-Command', `Get-Process prisma -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${app.replace(/'/g, "''")}' } | Stop-Process -Force`], { stdio: 'ignore' });
}

// 3c. diagnóstico: uma sessão direto no msedgedriver, com o registro detalhado dele (test-results/msedgedriver.log)
// e a linha de comando dos processos do app e do WebView2 durante a espera. No Actions a sessão pelo tauri-driver
// parava em "DevToolsActivePort file doesn't exist" sem dizer mais nada (v0.10.0).
if (process.env.GITHUB_ACTIONS) {
  mkdirSync(join(ROOT, 'test-results'), { recursive: true });
  const md = spawn(driver, ['--port=9515', '--verbose', `--log-path=${join(ROOT, 'test-results/msedgedriver.log')}`], { env, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  const procs = () => ps(`Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('prisma.exe', 'msedgewebview2.exe') } | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.CommandLine)" } | Select-Object -First 8`);
  const timer = setInterval(() => console.log(`processos:\n${procs().slice(0, 3000)}`), 20_000);
  const caps = { capabilities: { alwaysMatch: { browserName: 'webview2', 'ms:edgeOptions': { binary: app, webviewOptions: {} } } } };
  const res = await fetch('http://127.0.0.1:9515/session', { method: 'POST', body: JSON.stringify(caps), signal: AbortSignal.timeout(150_000) }).then((r) => r.text()).catch((e: Error) => `erro: ${e.message}`);
  clearInterval(timer);
  console.log(`sessão direta no msedgedriver: ${res.slice(0, 1500)}`);
  const id = /"sessionId":"([^"]+)"/.exec(res)?.[1];
  if (id) await fetch(`http://127.0.0.1:9515/session/${id}`, { method: 'DELETE' }).catch(() => {});
  md.kill();
  spawnSync('powershell', ['-NoProfile', '-Command', `Get-Process prisma -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${app.replace(/'/g, "''")}' } | Stop-Process -Force`], { stdio: 'ignore' });
}

// 4. tauri-driver + testes
const td = spawn(tauriDriver, ['--native-driver', driver], { env, stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 1500)); // ponytail: espera fixa o driver abrir a porta 4444; trocar por sondagem se ficar instável
const results: { title: string; ok: boolean }[] = [];
let startupMs: number | null = null;
Object.assign(process.env, env);
try {
  const stream = run({ files: [join(ROOT, 'tests/app/app.e2e.ts')], concurrency: 1, execArgv: ['--import', 'tsx'] });
  stream.on('test:pass', (e) => { if (e.details.type !== 'suite') results.push({ title: e.name, ok: true }); console.log(`  ok   ${e.name}`); });
  stream.on('test:fail', (e) => { if (e.details.type !== 'suite') results.push({ title: e.name, ok: false }); console.log(`  FALHOU ${e.name}\n${(e.details.error as Error)?.message ?? ''}`); });
  stream.on('test:diagnostic', (e) => { const m = /C7-03: (\d+) ms/.exec(e.message); if (m) startupMs = +m[1]; else console.log(`  # ${e.message}`); });
  await stream.toArray(); // consome o fluxo até o fim
} finally {
  td.kill();
  // segunda instância, se sobrou: só o executável do teste, nunca o app que a pessoa tem aberto
  spawnSync('powershell', ['-NoProfile', '-Command', `Get-Process prisma -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${app.replace(/'/g, "''")}' } | Stop-Process -Force`], { stdio: 'ignore' });
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
mkdirSync(join(ROOT, 'test-results'), { recursive: true });
writeFileSync(join(ROOT, 'test-results/app.json'), JSON.stringify({ tests: results, startupMs }, null, 1));
const failed = results.filter((r) => !r.ok).length;
console.log(`\napp: ${results.length - failed} ok, ${failed} falhas${startupMs != null ? `, abertura ${startupMs} ms` : ''}`);
process.exit(failed || !results.length ? 1 : 0);
