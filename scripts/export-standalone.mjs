/** Build a deterministic, fully inlined release from an already-built dist directory. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { init, parse } from 'es-module-lexer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const filename = 'THE_CHAMPION_YOU_HAVE_TO_DEFEAT.html';
const sha256 = value => createHash('sha256').update(value).digest('hex');
const fail = message => { throw new Error('Standalone export refused: ' + message); };

function attributes(tag) {
  const attributes = new Map();
  const body = tag.replace(/^<\s*[\w:-]+/, '').replace(/\/?\s*>$/, '');
  const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const match of body.matchAll(pattern)) {
    const name = match[1].toLowerCase();
    if (attributes.has(name)) fail('duplicate HTML attribute: ' + name);
    attributes.set(name, match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attributes;
}

function stripSourceMaps(text) {
  return text.replace(/^\s*\/\/[#@]\s*sourceMappingURL=.*$/gm, '')
    .replace(/\/\*[#@]\s*sourceMappingURL=[\s\S]*?\*\//g, '');
}

function validateJavaScript(code, label) {
  const [imports] = parse(code);
  if (imports.length) fail(label + ' still has a module import or import.meta dependency; emit a single bundled module first.');
  if (/\bnew\s+(?:SharedWorker|Worker)\s*\(/.test(code)) fail(label + ' contains a worker dependency.');
  for (const match of code.matchAll(/\b(?:fetch|importScripts|URL)\s*\(\s*(["'])([^"']*)\1/g)) {
    if (!match[2].startsWith('data:') && !match[2].startsWith('#')) fail(label + ' contains a literal external resource: ' + match[2]);
  }
  if (/\bsourceMappingURL\s*=/.test(code)) fail(label + ' still references a source map.');
}

function validateCSS(css, label) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  if (/@import\b/i.test(clean)) fail(label + ' still contains a CSS import.');
  for (const match of clean.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)) {
    const url = (match[1] ?? match[2] ?? match[3]).trim();
    if (!url.startsWith('data:') && !url.startsWith('#')) fail(label + ' has an external CSS resource: ' + url);
  }
}

function validateHTMLShell(shell) {
  for (const match of shell.matchAll(/<([a-z][\w:-]*)\b[^>]*>/gi)) {
    const name = match[1].toLowerCase(), attrs = attributes(match[0]);
    if (name === 'base' || name === 'iframe' || name === 'object' || name === 'embed') fail('unsupported dependent HTML element: ' + name);
    if (name === 'link') fail('unresolved link element: ' + match[0]);
    if (name === 'script' && attrs.has('src')) fail('unresolved script source.');
    if (name === 'meta' && attrs.get('http-equiv')?.toLowerCase() === 'refresh') fail('HTML redirects are not supported.');
    for (const key of ['src', 'srcset', 'href', 'poster', 'data']) {
      if (!attrs.has(key)) continue;
      const value = attrs.get(key);
      if (key === 'srcset' || (!value.startsWith('data:') && !value.startsWith('#'))) fail('unresolved HTML dependency: ' + key + '=' + value);
    }
    if (attrs.has('style')) validateCSS(attrs.get('style'), 'HTML style attribute');
  }
}

export async function buildStandalone(distDirectory = path.join(root, 'dist')) {
  await init;
  const dist = await fs.realpath(path.resolve(distDirectory));
  const inputs = [];
  async function readAsset(reference) {
    if (!reference || /^[a-z][a-z\d+.-]*:|^\/\/|[?#]/i.test(reference)) fail('nonlocal or ambiguous asset reference: ' + reference);
    let relative;
    try { relative = decodeURIComponent(reference); } catch { fail('invalid asset path encoding.'); }
    if (path.isAbsolute(relative)) fail('absolute asset paths are unsupported; build with a relative Vite base.');
    const assetPath = await fs.realpath(path.resolve(dist, relative));
    if (assetPath !== dist && !assetPath.startsWith(dist + path.sep)) fail('asset escapes the dist directory.');
    const bytes = await fs.readFile(assetPath);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    inputs.push({ path: path.relative(dist, assetPath), bytes: bytes.length, sha256: sha256(bytes) });
    return text;
  }
  let html = await readAsset('index.html');
  const replacements = [];
  const shells = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = attributes('<script' + match[1] + '>');
    if (attrs.get('type') && !['module', 'text/javascript', 'application/javascript'].includes(attrs.get('type'))) fail('unsupported script type.');
    if ([...attrs.keys()].some(key => !['type', 'src', 'crossorigin'].includes(key))) fail('script attributes need explicit handling.');
    if (attrs.has('src') && match[2].trim()) fail('external script also contains inline code.');
    const code = stripSourceMaps(attrs.has('src') ? await readAsset(attrs.get('src')) : match[2]);
    validateJavaScript(code, attrs.get('src') || 'inline script');
    const opening = attrs.get('type') === 'module' ? '<script type="module">' : '<script>';
    replacements.push({ start: match.index, end: match.index + match[0].length, text: opening + code.replace(/<\/script/gi, value => value.replace('/', '\\/')) + '</script>' });
    shells.push({ start: match.index, end: match.index + match[0].length, text: '' });
  }
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(match[0]);
    if (attrs.get('rel') !== 'stylesheet' || !attrs.has('href')) fail('unhandled link dependency: ' + match[0]);
    if ([...attrs.keys()].some(key => !['rel', 'href', 'crossorigin'].includes(key))) fail('stylesheet attributes need explicit handling.');
    const css = stripSourceMaps(await readAsset(attrs.get('href')));
    validateCSS(css, attrs.get('href'));
    replacements.push({ start: match.index, end: match.index + match[0].length, text: '<style>' + css.replace(/<\/style/gi, value => value.replace('/', '\\/')) + '</style>' });
    shells.push({ start: match.index, end: match.index + match[0].length, text: '' });
  }
  for (const match of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) validateCSS(match[1], 'inline style');
  const replace = changes => {
    let result = html;
    let boundary = html.length;
    for (const change of [...changes].sort((a, b) => b.start - a.start)) {
      if (change.end > boundary) fail('overlapping HTML resources.');
      result = result.slice(0, change.start) + change.text + result.slice(change.end);
      boundary = change.start;
    }
    return result;
  };
  validateHTMLShell(replace(shells).replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ''));
  if (!replacements.some(change => change.text.startsWith('<script'))) fail('no application script was found.');
  async function checkAssets(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const location = path.join(directory, entry.name);
      if (entry.isDirectory()) await checkAssets(location);
      else if (!entry.name.endsWith('.map') && !inputs.some(input => input.path === path.relative(dist, location))) fail('dist contains an unembedded resource: ' + path.relative(dist, location));
    }
  }
  const licenses = await readAsset('LICENSES.txt');
  if (!licenses.trim()) fail('the bundled license notice is empty.');
  await checkAssets(dist);
  const closingBodies = [...html.matchAll(/<\/body\s*>/gi)];
  if (closingBodies.length !== 1) fail('the HTML document must have one closing body element.');
  const escapedLicenses = licenses.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  replacements.push({ start: closingBodies[0].index, end: closingBodies[0].index, text: '<template id="bundled-licenses"><pre>' + escapedLicenses + '</pre></template>' });
  html = replace(replacements);
  return { html, inputs, bytes: Buffer.byteLength(html), sha256: sha256(html) };
}

export async function exportStandalone({ distDirectory, outputFile } = {}) {
  const result = await buildStandalone(distDirectory);
  const output = path.resolve(outputFile || process.env.CHAMPION_STANDALONE_OUTPUT || path.join(root, 'dist-standalone', filename));
  const dist = path.resolve(distDirectory || path.join(root, 'dist'));
  if (output === dist || output.startsWith(dist + path.sep)) fail('the output must be outside the production dist directory.');
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(output, result.html);
  return { output, bytes: result.bytes, sha256: result.sha256, inputs: result.inputs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = {};
    for (let i = 2; i < process.argv.length; i++) {
      const [key, inline] = process.argv[i].split(/=(.*)/s);
      if (!['--dist', '--output'].includes(key)) throw new Error('Usage: node scripts/export-standalone.mjs [--dist DIR] [--output FILE]');
      const value = inline ?? process.argv[++i];
      if (!value || value.startsWith('--')) throw new Error('Missing value for ' + key);
      args[key === '--dist' ? 'distDirectory' : 'outputFile'] = value;
    }
    console.log(JSON.stringify(await exportStandalone(args), null, 2));
  } catch (error) { console.error(String(error)); process.exitCode = 1; }
}
