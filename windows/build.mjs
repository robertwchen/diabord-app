// Makes windows/build/Diabord-Setup.exe, for any PC with Windows 10 or 11: npm run windows. Works on Windows and on a Mac.
// Needs NSIS (winget install NSIS.NSIS, or brew install makensis). Everything else is downloaded once and checked against the checksums below.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..'), build = path.join(import.meta.dirname, 'build'), WIN = process.platform === 'win32';
const { version, description } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const inside = (...p) => path.join(build, ...p);

// Checked when they were picked: Electron against its SHASUMS256.txt, the packages against npm, CLIP against Hugging Face.
const PARTS = {
  electron: ['https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip', '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'],
  'onnxruntime-web': ['https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.1.tgz', 'bdccdb9fbb9ab537247c0c734e9b1d2b1b338b4f2a09faa58f0dc1cfa27c312c'],
  resedit: ['https://registry.npmjs.org/resedit/-/resedit-3.1.1.tgz', '11bbe2a8b75f7f57f15eaa18af4c0bcb124c60a1b9b7672d2d4255944a4bd15e'],
  'pe-library': ['https://registry.npmjs.org/pe-library/-/pe-library-2.0.3.tgz', 'a0e56f1c62c6e813458923c8936e57e36f23a2075708e41c73e536448c428dd1'],
  clip: ['https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/main/onnx/vision_model_quantized.onnx', '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299'],
};
/** The path of a downloaded file. One that is there already is checked again. */
async function part(name) {
  const [url, sum] = PARTS[name], file = inside('parts', `${name}-${path.basename(url)}`);
  const right = (b) => createHash('sha256').update(b).digest('hex') === sum;
  if (fs.existsSync(file) && right(fs.readFileSync(file))) return file;
  console.log(`Downloading ${path.basename(url)}`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (!right(b)) throw new Error(`${url} is not the file it was when it was picked, so it isn’t used.`);
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, b);
  return file;
}
const unpack = (file, to, ...more) => { fs.mkdirSync(to, { recursive: true }); execFileSync(WIN ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : '/usr/bin/tar', ['-xf', file, '-C', to, ...more]); };

const files = Object.fromEntries(await Promise.all(Object.keys(PARTS).map(async (n) => [n, await part(n)])));
const out = inside('Diabord'), app = path.join(out, 'resources', 'app'), tools = inside('tools', 'node_modules');
for (const d of [out, inside('tools')]) fs.rmSync(d, { recursive: true, force: true });

// Electron: the window, with the same Node.js inside as the Mac download. Only its English texts, because Diabord is in English.
unpack(files.electron, out);
for (const f of fs.readdirSync(path.join(out, 'locales'))) if (f !== 'en-US.pak') fs.rmSync(path.join(out, 'locales', f));
fs.rmSync(path.join(out, 'resources', 'default_app.asar'), { force: true });
fs.renameSync(path.join(out, 'LICENSE'), path.join(out, 'LICENSE.electron.txt'));

// Diabord itself.
const copy = (from, to = from) => fs.cpSync(path.join(root, from), path.join(app, to), { recursive: true, filter: (f) => path.basename(f) !== '.DS_Store' });
fs.mkdirSync(app, { recursive: true });
fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'diabord', productName: 'Diabord', version, description, license: 'MIT', type: 'module', main: 'windows/main.js' }, null, 2) + '\n');
for (const f of ['server', 'public', 'LICENSE', ...['main.js', 'preload.cjs', 'videos.js', 'movie.js', 'eyes.js', 'eyes.html', 'model.json', 'icon.ico', 'licenses.txt'].map((f) => 'windows/' + f)]) copy(f);

// The recognizer.
fs.mkdirSync(path.join(app, 'parts', 'ort'), { recursive: true });
fs.copyFileSync(files.clip, path.join(app, 'parts', 'clip.onnx'));
unpack(files['onnxruntime-web'], inside('tools', 'ort'), ...['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'].map((f) => 'package/dist/' + f));
fs.cpSync(inside('tools', 'ort', 'package', 'dist'), path.join(app, 'parts', 'ort'), { recursive: true });

// Diabord's own name, version and icon on the program.
for (const n of ['resedit', 'pe-library']) unpack(files[n], path.join(tools, n), '--strip-components=1');
const { NtExecutable, NtExecutableResource, Resource, Data } = await import(pathToFileURL(path.join(tools, 'resedit', 'dist', 'index.js')));
const exe = NtExecutable.from(fs.readFileSync(path.join(out, 'electron.exe'))), res = NtExecutableResource.from(exe), EN = 1033;
const icons = Data.IconFile.from(fs.readFileSync(path.join(import.meta.dirname, 'icon.ico'))).icons.map((i) => i.data);
for (const g of Resource.IconGroupEntry.fromEntries(res.entries)) Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, icons);
const [info] = Resource.VersionInfo.fromEntries(res.entries), numbers = version.split('.').map(Number);
info.setFileVersion(...numbers, 0, EN); info.setProductVersion(...numbers, 0, EN);
info.setStringValues({ lang: EN, codepage: 1200 }, { ProductName: 'Diabord', FileDescription: 'Diabord', CompanyName: 'Diabord', InternalName: 'Diabord', OriginalFilename: 'Diabord.exe', LegalCopyright: 'MIT License', FileVersion: version, ProductVersion: version });
info.outputToResourceEntries(res.entries); res.outputResource(exe);
fs.writeFileSync(path.join(out, 'Diabord.exe'), Buffer.from(exe.generate())); fs.rmSync(path.join(out, 'electron.exe'));

// The setup file. The uninstaller gets a list of what to take away, so it can never take anything else.
const size = fs.readdirSync(out, { recursive: true }).reduce((n, f) => { const s = fs.statSync(path.join(out, f)); return n + (s.isFile() ? s.size : 0); }, 0);
fs.writeFileSync(inside('files.nsh'), fs.readdirSync(out, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => `Delete "$INSTDIR\\${e.name}"\n`).join(''));
const usual = 'C:\\Program Files (x86)\\NSIS\\makensis.exe', setup = inside('Diabord-Setup.exe');
execFileSync(WIN && fs.existsSync(usual) ? usual : 'makensis', ['-V2', '-WX', `-DVERSION=${version}`, `-DFROM=${out}`, `-DLIST=${inside('files.nsh')}`, `-DOUT=${setup}`, `-DSIZE=${Math.round(size / 1024)}`, `-DICON=${path.join(import.meta.dirname, 'icon.ico')}`, path.join(import.meta.dirname, 'setup.nsi')], { stdio: 'inherit', env: { ...process.env, LC_ALL: 'en_US.UTF-8' } }); // On a Mac makensis stops without a language.
console.log(`Built ${setup} (${Math.round(fs.statSync(setup).size / 1e6)} MB, ${Math.round(size / 1e6)} MB once installed)`);
