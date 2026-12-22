import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseFrontMatter,
  loadReleases,
  validate,
  renderEpic,
  renderInitiative,
  renderRelease,
  replaceBlock,
  run,
} from './release-overview.mjs';

const SCRIPT = fileURLToPath(new URL('./release-overview.mjs', import.meta.url));
const START = '<!-- overview:start -->';
const END = '<!-- overview:end -->';
const R = '.docs/releases/1.0';
const E = `${R}/alpha/core`;

/** Writes a fixture repo under a temp dir and returns its root. */
function makeTree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'overview-'));
  for (const [rel, text] of Object.entries(files)) {
    if (text === undefined) continue;
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return root;
}

const readme = (title) => `# ${title}\n\nHand-written.\n\n${START}\n${END}\n`;

function storyText(id, o = {}) {
  const fm = {
    id,
    status: 'planned',
    repo: 'server',
    backlog: '[]',
    pr: '',
    ...o.fm,
  };
  const lines = Object.entries(fm)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}: ${v}`.trimEnd());
  return `---\n${lines.join('\n')}\n---\n# ${id}: ${o.title ?? 'A story'}\n\nBody.\n`;
}

function baseFiles(extra = {}) {
  return {
    '.docs/releases/next-id': 'T-100\n',
    [`${R}/README.md`]: readme('Release 1.0'),
    [`${R}/alpha/README.md`]: readme('Alpha'),
    [`${E}/README.md`]: readme('Core'),
    [`${E}/T-001-first.md`]: storyText('T-001'),
    ...extra,
  };
}

const OPTS = { nextId: 'T-100', backlogText: null };
const errorsFor = (files, opts = OPTS) => validate(loadReleases(makeTree(files)), opts);

test('parses scalar, list, empty and commented values', () => {
  const text = [
    '---',
    'id: T-052',
    'backlog: [B105, B154]',
    'pr:',
    'status: planned   # comment',
    '---',
    '# T-052: x',
    '',
  ].join('\n');
  const { data, body } = parseFrontMatter(text);
  assert.deepEqual(data, { id: 'T-052', backlog: ['B105', 'B154'], pr: '', status: 'planned' });
  assert.equal(body, '# T-052: x\n');
  assert.deepEqual(parseFrontMatter('---\nbacklog: []\n---\n').data.backlog, []);
});

test('parses CRLF like LF', () => {
  const lf = '---\nid: T-052\nbacklog: [B105, B154]\npr:\nstatus: planned   # comment\n---\n# T-052: x\n';
  const crlf = lf.replaceAll('\n', '\r\n');
  assert.deepEqual(parseFrontMatter(crlf).data, parseFrontMatter(lf).data);
  assert.deepEqual(parseFrontMatter(crlf).data, {
    id: 'T-052',
    backlog: ['B105', 'B154'],
    pr: '',
    status: 'planned',
  });
});

test('returns null without front matter', () => {
  assert.equal(parseFrontMatter('# T-060: x'), null);
});

test('story title drops the id prefix', () => {
  const root = makeTree(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { title: 'Build it' }) }));
  const [release] = loadReleases(root);
  assert.equal(release.initiatives[0].epics[0].stories[0].title, 'Build it');
});

test('orders epics by order then slug', () => {
  const root = makeTree({
    '.docs/releases/next-id': 'T-100\n',
    [`${R}/README.md`]: readme('Release'),
    [`${R}/alpha/README.md`]: readme('Alpha'),
    [`${R}/alpha/a/README.md`]: readme('A'),
    [`${R}/alpha/b/README.md`]: `---\norder: 1\n---\n${readme('B')}`,
    [`${R}/alpha/c/README.md`]: readme('C'),
  });
  const [release] = loadReleases(root);
  assert.deepEqual(
    release.initiatives[0].epics.map((e) => e.slug),
    ['b', 'a', 'c'],
  );
  assert.equal(release.initiatives[0].epics[0].order, 1);
});

test('loadReleases skips next-id and folders without a README', () => {
  const root = makeTree(baseFiles({ [`.docs/releases/scratch/notes.txt`]: 'x' }));
  assert.deepEqual(
    loadReleases(root).map((r) => r.version),
    ['1.0'],
  );
});

test('a valid tree has no errors', () => {
  assert.deepEqual(errorsFor(baseFiles()), []);
});

test('reports a missing required key', () => {
  const errors = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { pr: undefined } }) }));
  assert.equal(errors.length, 1);
  assert.match(errors[0], new RegExp(`^${E}/T-001-first\\.md: .*missing.*pr`));
});

test('reports an invalid status', () => {
  const errors = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { status: 'wip' } }) }));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /T-001-first\.md: .*status.*wip/);
});

test('reports an invalid repo', () => {
  const errors = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { repo: 'web' } }) }));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /T-001-first\.md: .*repo.*web/);
});

test('reports an invalid pr and accepts the valid forms', () => {
  const bad = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { pr: 'PR 12' } }) }));
  assert.equal(bad.length, 1);
  assert.match(bad[0], /T-001-first\.md: .*pr.*PR 12/);
  for (const pr of ['server#190', 'esp#77', 'server#190, esp#77']) {
    assert.deepEqual(errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { pr } }) })), []);
  }
});

test('reports an id that is not T- plus at least three digits', () => {
  const errors = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-1') }));
  assert.ok(errors.some((e) => /T-001-first\.md: .*id.*T-1/.test(e)), errors.join('\n'));
});

test("reports a file name that doesn't start with the id", () => {
  const errors = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-002') }));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /T-001-first\.md: .*start with.*T-002-/);
});

test('reports an id that appears twice anywhere under releases', () => {
  const errors = errorsFor(
    baseFiles({
      [`${R}/alpha/other/README.md`]: readme('Other'),
      [`${R}/alpha/other/T-001-again.md`]: storyText('T-001'),
      [`.docs/releases/2.0/README.md`]: readme('Two'),
      [`.docs/releases/2.0/x/README.md`]: readme('X'),
      [`.docs/releases/2.0/x/y/README.md`]: readme('Y'),
      [`.docs/releases/2.0/x/y/T-001-third.md`]: storyText('T-001'),
    }),
  );
  const dups = errors.filter((e) => /duplicate id T-001/.test(e));
  assert.equal(dups.length, 2, errors.join('\n'));
  assert.ok(dups.some((e) => e.startsWith(`${R}/alpha/other/T-001-again.md: `)));
  assert.ok(dups.some((e) => e.startsWith('.docs/releases/2.0/x/y/T-001-third.md: ')));
});

test("reports an id whose number isn't below next-id", () => {
  const errors = errorsFor(baseFiles(), { nextId: 'T-001', backlogText: null });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /T-001-first\.md: .*T-001.*next-id.*T-001/);
});

test("reports a backlog id that isn't B plus three digits", () => {
  const errors = errorsFor(
    baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { backlog: '[B12, 105]' } }) }),
  );
  assert.equal(errors.length, 2);
  assert.ok(errors.every((e) => /T-001-first\.md: .*backlog id/.test(e)));
});

test('reports a backlog id that is in two stories', () => {
  const errors = errorsFor(
    baseFiles({
      [`${E}/T-001-first.md`]: storyText('T-001', { fm: { backlog: '[B105]' } }),
      [`${E}/T-002-second.md`]: storyText('T-002', { fm: { backlog: '[B105, B106]' } }),
    }),
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^.*T-002-second\.md: backlog id B105 is also in .*T-001-first\.md/);
});

test('reports a backlog id that is still an item in BACKLOG.md', () => {
  const files = baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { backlog: '[B105, B106]' } }) });
  const backlogText = '# Backlog\n\n- **B105** Fix the thing\n  - B106 mentioned in prose only\n- **B200** Other\n';
  const errors = errorsFor(files, { nextId: 'T-100', backlogText });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /T-001-first\.md: .*B105.*BACKLOG\.md/);
  assert.deepEqual(errorsFor(files, OPTS), []);
});

test('a T file without front matter is an error, other files are ignored', () => {
  const errors = errorsFor(
    baseFiles({
      [`${E}/notes.md`]: '# just notes\n',
      [`${E}/diagram.png`]: 'not really a png',
      [`${E}/T-060-x.md`]: '# T-060: x\n',
    }),
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], new RegExp(`^${E}/T-060-x\\.md: .*front matter`));
});

test("reports a T file that isn't exactly at release/initiative/epic", () => {
  const errors = errorsFor(
    baseFiles({
      [`${R}/alpha/T-002-in-initiative.md`]: storyText('T-002'),
      [`${R}/T-003-in-release.md`]: storyText('T-003'),
      [`${E}/deeper/T-004-too-deep.md`]: storyText('T-004'),
    }),
  );
  assert.equal(errors.length, 3, errors.join('\n'));
  for (const name of ['alpha/T-002-in-initiative.md', 'T-003-in-release.md', 'alpha/core/deeper/T-004-too-deep.md']) {
    assert.ok(
      errors.some((e) => e.startsWith(`${R}/${name}: `) && /exactly at <release>\/<initiative>\/<epic>\//.test(e)),
      `${name}\n${errors.join('\n')}`,
    );
  }
});

test('reports a README missing its markers', () => {
  const errors = errorsFor(
    baseFiles({
      [`${E}/README.md`]: '# Core\n\nno markers\n',
      [`${R}/alpha/README.md`]: undefined,
      [`${R}/README.md`]: `${readme('Release 1.0')}${START}\n${END}\n`,
    }),
  );
  assert.equal(errors.length, 3, errors.join('\n'));
  assert.ok(errors.some((e) => e.startsWith(`${E}/README.md: README is missing its markers`)));
  assert.ok(errors.some((e) => e.startsWith(`${R}/alpha/README.md: README is missing its markers`)));
  assert.ok(errors.some((e) => e.startsWith(`${R}/README.md: README is missing its markers`)));
});

test('reports an order that is not an integer', () => {
  const errors = errorsFor(baseFiles({ [`${E}/README.md`]: `---\norder: soon\n---\n${readme('Core')}` }));
  assert.equal(errors.length, 1);
  assert.match(errors[0], new RegExp(`^${E}/README\\.md: .*order`));
});

test('replaceBlock throws when a marker is missing or appears twice', () => {
  assert.throws(() => replaceBlock('# x\n', '\nx\n'), /marker/);
  assert.throws(() => replaceBlock(`${START}\n`, '\nx\n'), /marker/);
  assert.throws(() => replaceBlock(`${END}\n${START}\n`, '\nx\n'), /marker/);
  assert.throws(() => replaceBlock(`${START}\n${END}\n${START}\n${END}\n`, '\nx\n'), /marker/);
  assert.equal(replaceBlock(`a\n${START}\nold\n${END}\nz`, '\nnew\n'), `a\n${START}\nnew\n${END}\nz`);
});

function story(id, status, title, extra = {}) {
  return { id, status, repo: 'server', backlog: [], pr: '', title, file: `${id}-x.md`, rel: `i/e/${id}-x.md`, ...extra };
}

test('epic counts leave out dropped stories and sort ids numerically', () => {
  const epic = {
    slug: 'e',
    title: 'E',
    order: null,
    readme: 'r',
    stories: [
      story('T-100', 'ready', 'Hundred'),
      story('T-099', 'done', 'Ninety nine'),
      story('T-101', 'dropped', 'Dropped one'),
    ],
  };
  const out = renderEpic(epic);
  assert.ok(out.includes('**1 of 2 done**'), out);
  assert.ok(out.indexOf('T-099') < out.indexOf('T-100'));
  assert.ok(out.indexOf('T-100') < out.indexOf('T-101'));
  assert.ok(out.includes('| [T-101](T-101-x.md) | Dropped one | dropped | server |  |'));
  assert.equal(
    out,
    [
      '',
      '**1 of 2 done**',
      '',
      '| Story | Title | Status | Repo | PR |',
      '|---|---|---|---|---|',
      '| [T-099](T-099-x.md) | Ninety nine | done | server |  |',
      '| [T-100](T-100-x.md) | Hundred | ready | server |  |',
      '| [T-101](T-101-x.md) | Dropped one | dropped | server |  |',
      '',
    ].join('\n'),
  );
});

test('escapes pipes in titles', () => {
  const epic = { slug: 'e', title: 'E', order: null, readme: 'r', stories: [story('T-001', 'ready', 'a | b')] };
  assert.ok(renderEpic(epic).includes('| a \\| b |'));
});

test('renders empty epics and initiatives', () => {
  assert.equal(renderEpic({ slug: 'e', title: 'E', order: null, readme: 'r', stories: [] }), '\n_No stories yet._\n');
  assert.equal(
    renderInitiative({ slug: 'i', title: 'I', order: null, readme: 'r', epics: [] }),
    '\n_No epics yet._\n',
  );
  const release = {
    version: '1.0',
    readme: 'r',
    initiatives: [{ slug: 'i', title: 'I', order: null, readme: 'r', epics: [] }],
  };
  assert.ok(renderRelease(release).includes('- [I](i/README.md): 0 of 0 done'));
});

function sampleRelease() {
  const e1 = {
    slug: 'setup',
    title: 'Set up',
    order: null,
    readme: 'r',
    stories: [
      story('T-052', 'in-progress', 'Gen', { pr: 'server#1', rel: 'tree/setup/T-052-x.md' }),
      story('T-053', 'ready', 'Backlog', { repo: 'both', rel: 'tree/setup/T-053-x.md' }),
      story('T-054', 'done', 'Seed', { rel: 'tree/setup/T-054-x.md' }),
      story('T-055', 'in-review', 'Docs', { pr: 'server#2, esp#3', rel: 'tree/setup/T-055-x.md' }),
    ],
  };
  const e2 = { slug: 'empty', title: 'Empty', order: null, readme: 'r', stories: [] };
  const i1 = { slug: 'tree', title: 'Release tracking', order: null, readme: 'r', epics: [e1, e2] };
  return { version: '1.4', readme: 'r', initiatives: [i1], i1 };
}

test('renders initiative and release blocks', () => {
  const release = sampleRelease();
  assert.equal(
    renderInitiative(release.i1),
    [
      '',
      '**1 of 4 stories done**',
      '',
      '| Epic | Done | Open |',
      '|---|---|---|',
      '| [Set up](setup/README.md) | 1 | 3 |',
      '| [Empty](empty/README.md) | 0 | 0 |',
      '',
    ].join('\n'),
  );
  assert.equal(
    renderRelease(release),
    [
      '',
      '**1 of 4 stories done** across 1 initiatives.',
      '',
      '### Initiatives',
      '',
      '- [Release tracking](tree/README.md): 1 of 4 done',
      '  - [Set up](tree/setup/README.md): 1 of 4 done',
      '  - [Empty](tree/empty/README.md): 0 of 0 done',
      '',
      '### In progress',
      '',
      '- [T-052](tree/setup/T-052-x.md) Gen (server) · server#1',
      '',
      '### In review',
      '',
      '- [T-055](tree/setup/T-055-x.md) Docs (server) · server#2, esp#3',
      '',
      '### Ready to start',
      '',
      '- [T-053](tree/setup/T-053-x.md) Backlog (both)',
      '',
    ].join('\n'),
  );
  assert.ok(renderRelease({ ...release, initiatives: [] }).includes('### In progress\n\n_None._\n'));
});

const GEN_FILES = () =>
  baseFiles({
    [`${R}/README.md`]: `# Release\n\nbefore\n${START}\nstale\n${END}\nafter, no trailing newline`,
    [`${R}/alpha/README.md`]: `intro\r\n${START}\r\n${END}\r\ntail\r\n`,
  });

test('run preserves text outside the markers byte for byte', () => {
  const files = GEN_FILES();
  const root = makeTree(files);
  const { changed, errors } = run({ root, check: false });
  assert.deepEqual(errors, []);
  assert.equal(changed.length, 3);
  const rel = fs.readFileSync(path.join(root, R, 'README.md'), 'utf8');
  assert.ok(rel.startsWith(`# Release\n\nbefore\n${START}`));
  assert.ok(rel.endsWith(`${END}\nafter, no trailing newline`));
  assert.notEqual(rel, files[`${R}/README.md`]);
  const init = fs.readFileSync(path.join(root, R, 'alpha/README.md'), 'utf8');
  assert.ok(init.startsWith(`intro\r\n${START}`));
  assert.ok(init.endsWith(`${END}\r\ntail\r\n`));
});

test('run is idempotent', () => {
  const root = makeTree(GEN_FILES());
  run({ root, check: false });
  assert.deepEqual(run({ root, check: false }), { changed: [], errors: [] });
});

test('check reports stale READMEs and writes nothing', () => {
  const root = makeTree(GEN_FILES());
  const before = fs.readFileSync(path.join(root, E, 'README.md'));
  const { changed } = run({ root, check: true });
  assert.ok(changed.includes(`${E}/README.md`), changed.join('\n'));
  assert.ok(before.equals(fs.readFileSync(path.join(root, E, 'README.md'))));
});

test('cli exits 1 on a stale tree and 0 after a run', () => {
  const root = makeTree(GEN_FILES());
  const cli = (...args) => spawnSync(process.execPath, [SCRIPT, ...args, '--root', root], { encoding: 'utf8' });
  const stale = cli('--check');
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, new RegExp(`out of date: ${E}/README\\.md`));
  assert.equal(cli().status, 0);
  assert.equal(cli('--check').status, 0);
});

test('cli prints validation errors on stderr and exits 1', () => {
  const root = makeTree(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { status: 'wip' } }) }));
  const res = spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, new RegExp(`^${E}/T-001-first\\.md: .*status`, 'm'));
});

test('reports a key that is present but empty, except pr', () => {
  for (const key of ['id', 'status', 'repo']) {
    const errors = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { [key]: '' } }) }));
    assert.ok(
      errors.some((e) => e.startsWith(`${E}/T-001-first.md: `) && e.includes(key)),
      `${key}: ${errors.join('\n')}`,
    );
  }
  assert.deepEqual(errorsFor(baseFiles()), []);
});

test('a folder named like a story file does not crash the run', () => {
  const root = makeTree(baseFiles());
  fs.mkdirSync(path.join(root, E, 'T-060-x.md'));
  const result = run({ root, check: true });
  assert.deepEqual(result.errors, []);
});

test('a story saved with CRLF loads like LF', () => {
  const text = storyText('T-001', { title: 'Build it', fm: { status: 'ready', backlog: '[B105]' } });
  const load = (t) => {
    const [release] = loadReleases(makeTree(baseFiles({ [`${E}/T-001-first.md`]: t })));
    return release.initiatives[0].epics[0].stories[0];
  };
  const crlf = load(text.replaceAll('\n', '\r\n'));
  assert.deepEqual(crlf, load(text));
  assert.equal(crlf.status, 'ready');
  assert.equal(crlf.title, 'Build it');
  assert.deepEqual(crlf.backlog, ['B105']);
});

test('an epic of only dropped stories renders 0 of 0 and still lists them', () => {
  const epic = { slug: 'e', title: 'E', order: null, readme: 'r', stories: [story('T-001', 'dropped', 'Gone')] };
  const out = renderEpic(epic);
  assert.ok(out.includes('**0 of 0 done**'), out);
  assert.ok(out.includes('| [T-001](T-001-x.md) | Gone | dropped |'));
});

test('a missing next-id file is a validation error', () => {
  const files = baseFiles({ '.docs/releases/next-id': undefined });
  const { errors } = run({ root: makeTree(files), check: true });
  assert.ok(errors.some((e) => e.startsWith('.docs/releases/next-id: ')), errors.join('\n'));
});
