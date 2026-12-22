import { test, after } from 'node:test';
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
  STATUSES,
  REPOS,
} from './release-overview.mjs';

const SCRIPT = fileURLToPath(new URL('./release-overview.mjs', import.meta.url));
const START = '<!-- overview:start -->';
const END = '<!-- overview:end -->';
const R = '.docs/releases/1.0';
const E = `${R}/alpha/core`;

const roots = [];
after(() => {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
});

/** Writes a fixture repo under a temp dir and returns its root; removed after the run. */
function makeTree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'overview-'));
  roots.push(root);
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
      story('T-055', 'in-review', 'Docs', { repo: 'esp', pr: 'server#2, esp#3', rel: 'tree/setup/T-055-x.md' }),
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
      '- [T-055](tree/setup/T-055-x.md) Docs (esp) · server#2, esp#3',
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
  assert.deepEqual(changed, [`${R}/README.md`, `${R}/alpha/README.md`, `${E}/README.md`]);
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
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.ok(errors[0].startsWith(`${E}/T-001-first.md: ${key}`), errors[0]);
    assert.ok(errors[0].endsWith('got ""'), errors[0]);
  }
  assert.deepEqual(errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { pr: '' } }) })), []);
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

// ---- front matter that would otherwise be dropped quietly (A1) ----

test('front matter: a line that is not key: value is reported, not dropped', () => {
  const fm = parseFrontMatter('---\nid: T-001\nbacklog:\n  - B105\n---\n');
  assert.equal(fm.problems.length, 1);
  assert.match(fm.problems[0], /ignored.*"- B105"/);
  const errors = errorsFor(
    baseFiles({
      [`${E}/T-001-first.md`]: '---\nid: T-001\nstatus: planned\nrepo: server\nbacklog:\n  - B105\npr:\n---\n# T-001: x\n',
    }),
  );
  assert.ok(errors.some((e) => e.startsWith(`${E}/T-001-first.md: `) && e.includes('- B105')), errors.join('\n'));
});

test('front matter: a repeated key is reported', () => {
  const fm = parseFrontMatter('---\nstatus: planned\nstatus: done\n---\n');
  assert.deepEqual(fm.problems, ['front matter key "status" is repeated']);
});

test('front matter: a value starting with # is reported, a comment after a space is not', () => {
  const bad = parseFrontMatter('---\npr: #12\n---\n');
  assert.equal(bad.problems.length, 1);
  assert.match(bad.problems[0], /"pr".*starts with "#"/);
  assert.deepEqual(parseFrontMatter('---\npr:      # e.g. "server#190"\nstatus: ready # why\n---\n').problems, []);
  const errors = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { pr: '#12' } }) }));
  assert.equal(errors.length, 1);
  assert.match(errors[0], new RegExp(`^${E}/T-001-first\\.md: .*"pr".*starts with "#"`));
});

test('a README with bad front matter is reported with its path', () => {
  const errors = errorsFor(baseFiles({ [`${E}/README.md`]: `---\norder: 1\norder: 2\n---\n${readme('Core')}` }));
  assert.equal(errors.length, 1);
  assert.match(errors[0], new RegExp(`^${E}/README\\.md: .*"order" is repeated`));
});

// ---- unreadable input (A2) ----

const canChmod = process.getuid?.() !== 0;

test('an unreadable story file is an error, not a crash', { skip: !canChmod }, () => {
  const root = makeTree(baseFiles());
  fs.chmodSync(path.join(root, E, 'T-001-first.md'), 0o000);
  const errors = validate(loadReleases(root), OPTS);
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], new RegExp(`^${E}/T-001-first\\.md: cannot read story file \\(EACCES\\)`));
});

test('an unreadable README is an error, not a crash', { skip: !canChmod }, () => {
  const root = makeTree(baseFiles());
  fs.chmodSync(path.join(root, E, 'README.md'), 0o000);
  const result = run({ root, check: true });
  assert.ok(result.errors.some((e) => e.startsWith(`${E}/README.md: cannot read README (EACCES)`)), result.errors.join('\n'));
});

test('a README that is a folder is an error, not a crash', () => {
  const root = makeTree(baseFiles({ [`${E}/README.md`]: undefined }));
  fs.mkdirSync(path.join(root, E, 'README.md'));
  const result = run({ root, check: true });
  assert.ok(result.errors.some((e) => e.startsWith(`${E}/README.md: cannot read README (EISDIR)`)), result.errors.join('\n'));
});

test('a broken symlink README is an error, not a crash', () => {
  const root = makeTree(baseFiles({ [`${E}/README.md`]: undefined }));
  fs.symlinkSync('nowhere.md', path.join(root, E, 'README.md'));
  const result = run({ root, check: true });
  assert.ok(result.errors.some((e) => e.startsWith(`${E}/README.md: cannot read README (ENOENT)`)), result.errors.join('\n'));
});

// ---- files the loader would drop quietly (A3) ----

test('a story file in a folder without a README is reported', () => {
  const root = makeTree(baseFiles({ '.docs/releases/scratch/x/y/T-070-lost.md': storyText('T-070') }));
  const result = run({ root, check: true });
  assert.equal(result.errors.length, 1, result.errors.join('\n'));
  assert.match(result.errors[0], /^\.docs\/releases\/scratch\/x\/y\/T-070-lost\.md: .*exactly at.*no README\.md/);
});

test('a story file in a dot-folder is reported', () => {
  const errors = errorsFor(baseFiles({ [`${R}/alpha/.hidden/T-070-lost.md`]: storyText('T-070') }));
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], new RegExp(`^${R}/alpha/\\.hidden/T-070-lost\\.md: .*exactly at`));
  const inEpic = errorsFor(baseFiles({ [`${R}/alpha/.hidden/core/T-071-lost.md`]: storyText('T-071') }));
  assert.equal(inEpic.length, 1, inEpic.join('\n'));
});

test('a story file directly in the releases folder is reported', () => {
  const root = makeTree(baseFiles({ '.docs/releases/T-070-lost.md': storyText('T-070') }));
  const result = run({ root, check: true });
  assert.ok(result.errors.some((e) => e.startsWith('.docs/releases/T-070-lost.md: ')), result.errors.join('\n'));
});

test('symlinks that look like stories, or sit in an epic, are reported and not followed', () => {
  const root = makeTree(baseFiles({ [`${R}/alpha/real.md`]: storyText('T-070') }));
  fs.symlinkSync('../../real.md', path.join(root, E, 'T-070-link.md'));
  fs.symlinkSync('real.md', path.join(root, R, 'alpha', 'T-071-link.md'));
  fs.symlinkSync('elsewhere', path.join(root, E, 'photo.png'));
  fs.symlinkSync('.', path.join(root, R, 'alpha', 'T-072-folder.md'));
  fs.symlinkSync('nowhere', path.join(root, R, 'alpha', 'plain-link'));
  const errors = validate(loadReleases(root), OPTS);
  const links = errors.filter((e) => e.includes('symlinks are not followed'));
  assert.equal(links.length, 4, errors.join('\n'));
  assert.equal(errors.length, 4, errors.join('\n'));
  assert.ok(links.some((e) => e.startsWith(`${E}/photo.png: `)));
  assert.ok(!errors.some((e) => e.includes('plain-link')));
});

test('names that look like stories but are not T-NNN-<slug>.md are reported', () => {
  const names = ['t-058-x.md', 'T058-x.md', 'T-054-x.markdown'];
  const errors = errorsFor(
    baseFiles(Object.fromEntries(names.flatMap((n) => [[`${E}/${n}`, '# x\n'], [`${R}/alpha/${n}`, '# x\n']]))),
  );
  assert.equal(errors.length, 6, errors.join('\n'));
  for (const n of names) {
    assert.ok(errors.some((e) => e.startsWith(`${E}/${n}: `) && e.includes('looks like a story')), n);
    assert.ok(errors.some((e) => e.startsWith(`${R}/alpha/${n}: `) && e.includes('looks like a story')), n);
  }
  assert.deepEqual(errorsFor(baseFiles({ [`${E}/notes.md`]: '# n\n', [`${E}/tidy-up.md`]: '# n\n' })), []);
});

// ---- run: all or nothing (A4), missing folder (A5) ----

test('run writes nothing when validation fails, and still reports what would change', () => {
  const root = makeTree(GEN_FILES());
  fs.writeFileSync(path.join(root, E, 'T-002-bad.md'), storyText('T-002', { fm: { status: 'wip' } }));
  const snapshot = (rel) => fs.readFileSync(path.join(root, rel));
  const before = [`${R}/README.md`, `${R}/alpha/README.md`, `${E}/README.md`].map(snapshot);
  const result = run({ root, check: false });
  assert.equal(result.errors.length, 1);
  assert.equal(result.changed.length, 3);
  const after = [`${R}/README.md`, `${R}/alpha/README.md`, `${E}/README.md`].map(snapshot);
  before.forEach((b, i) => assert.ok(b.equals(after[i])));
  const cli = spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.match(cli.stdout, /^not written \(validation failed\): /m);
});

test('run on a README without markers reports it and writes nothing at all', () => {
  const root = makeTree(baseFiles({ [`${E}/README.md`]: '# Core\n\nno markers\n' }));
  const releaseBefore = fs.readFileSync(path.join(root, R, 'README.md'));
  const result = run({ root, check: false });
  assert.equal(result.errors.length, 1, result.errors.join('\n'));
  assert.match(result.errors[0], new RegExp(`^${E}/README\\.md: README is missing its markers`));
  assert.ok(releaseBefore.equals(fs.readFileSync(path.join(root, R, 'README.md'))));
  assert.ok(result.changed.every((c) => c !== `${E}/README.md`));
});

test('a root with no .docs/releases folder is an error', () => {
  const root = makeTree({ 'something.txt': 'x' });
  const result = run({ root, check: true });
  assert.ok(result.errors.some((e) => e.startsWith('.docs/releases: folder not found')), result.errors.join('\n'));
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--check', '--root', root]).status, 1);
});

test('an existing releases folder with no releases is fine', () => {
  const root = makeTree({ '.docs/releases/next-id': 'T-100\n' });
  assert.deepEqual(run({ root, check: true }), { changed: [], errors: [] });
});

// ---- pr, backlog shape, link text, CRLF README (A6, A8-A10) ----

test('pr accepts only server#N, esp#N or server#N, esp#N', () => {
  for (const pr of ['server#1, esp#2, esp#3', 'xserver#1', 'server#1 junk', 'esp#1, server#2', 'server#1, server#2', 'both#1']) {
    const errors = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { pr } }) }));
    assert.equal(errors.length, 1, `${pr}: ${errors.join('\n')}`);
    assert.match(errors[0], /pr must be empty, "server#N", "esp#N" or "server#N, esp#N"/);
  }
});

test('every allowed status and repo is accepted', () => {
  for (const status of STATUSES) {
    for (const repo of REPOS) {
      assert.deepEqual(errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { status, repo } }) })), []);
    }
  }
  assert.deepEqual(STATUSES, ['planned', 'ready', 'in-progress', 'in-review', 'done', 'dropped']);
  assert.deepEqual(REPOS, ['server', 'esp', 'both']);
});

test('a malformed backlog list gives one error', () => {
  const errors = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { backlog: '[B1' } }) }));
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], /backlog must be a list/);
});

test('backlog: B105 (not a list) is an error', () => {
  const errors = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { backlog: 'B105' } }) }));
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], /backlog must be a list such as \[B105\], got "B105"/);
});

test('brackets in epic and initiative titles are escaped in link text', () => {
  const epic = { slug: 'e', title: 'Fix [wip] | now', order: null, readme: 'r', stories: [story('T-001', 'ready', 'x')] };
  const initiative = { slug: 'i', title: 'Init [a]', order: null, readme: 'r', epics: [epic] };
  assert.ok(renderInitiative(initiative).includes('| [Fix \\[wip\\] \\| now](e/README.md) |'));
  const release = renderRelease({ version: '1', readme: 'r', initiatives: [initiative] });
  assert.ok(release.includes('- [Init \\[a\\]](i/README.md)'));
  assert.ok(release.includes('  - [Fix \\[wip\\] | now](i/e/README.md)'));
});

test('a CRLF README gets an LF block and keeps the rest byte for byte', () => {
  const crlf = `intro\r\n${START}\r\nold\r\n${END}\r\ntail\r\n`;
  const out = replaceBlock(crlf, '\nnew\n');
  assert.equal(out, `intro\r\n${START}\nnew\n${END}\r\ntail\r\n`);
});

// ---- run per level, CLI (tests 3, 4) ----

test('run writes the right block at each level', () => {
  const files = GEN_FILES();
  const root = makeTree(files);
  const [release] = loadReleases(root);
  const initiative = release.initiatives[0];
  const epic = initiative.epics[0];
  run({ root, check: false });
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  assert.equal(read(`${E}/README.md`), replaceBlock(files[`${E}/README.md`], renderEpic(epic)));
  assert.equal(read(`${R}/alpha/README.md`), replaceBlock(files[`${R}/alpha/README.md`], renderInitiative(initiative)));
  assert.equal(read(`${R}/README.md`), replaceBlock(files[`${R}/README.md`], renderRelease(release)));
});

test('cli: unknown flag and a --root with no value exit 2 with usage on stderr', () => {
  for (const args of [['--bogus'], ['--root']]) {
    const res = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
    assert.equal(res.status, 2, args.join(' '));
    assert.match(res.stderr, /^usage: /);
  }
});

test('cli: the default root is two folders above the script', () => {
  const root = makeTree(GEN_FILES());
  fs.mkdirSync(path.join(root, '.docs/tools'), { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(root, '.docs/tools/release-overview.mjs'));
  const res = spawnSync(process.execPath, [path.join(root, '.docs/tools/release-overview.mjs')], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(fs.readFileSync(path.join(root, E, 'README.md'), 'utf8'), /\*\*1 of 1 done\*\*|_No|\*\*0 of 1 done\*\*/);
});

test('cli: prints an updated line per README, and --check leaves the bytes alone', () => {
  const root = makeTree(GEN_FILES());
  const before = fs.readFileSync(path.join(root, E, 'README.md'));
  const check = spawnSync(process.execPath, [SCRIPT, '--check', '--root', root], { encoding: 'utf8' });
  assert.equal(check.status, 1);
  assert.ok(before.equals(fs.readFileSync(path.join(root, E, 'README.md'))));
  const write = spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8' });
  assert.equal(write.status, 0);
  assert.deepEqual(write.stdout.trim().split('\n'), [
    `updated: ${R}/README.md`,
    `updated: ${R}/alpha/README.md`,
    `updated: ${E}/README.md`,
  ]);
});

test('cli: runs through a symlinked script path', () => {
  const root = makeTree(GEN_FILES());
  const link = path.join(root, 'link.mjs');
  fs.symlinkSync(SCRIPT, link);
  const res = spawnSync(process.execPath, [link, '--check', '--root', root], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stdout, /out of date: /);
});

// ---- ordering and counting ----

test('ids of different widths sort numerically: T-999 before T-1000', () => {
  const epic = {
    slug: 'e',
    title: 'E',
    order: null,
    readme: 'r',
    stories: [story('T-1000', 'ready', 'Thousand'), story('T-999', 'ready', 'Nine nine nine')],
  };
  const out = renderEpic(epic);
  assert.ok(out.indexOf('T-999') < out.indexOf('T-1000'));
  const root = makeTree(
    baseFiles({
      [`${E}/T-1000-b.md`]: storyText('T-1000'),
      [`${E}/T-999-a.md`]: storyText('T-999'),
    }),
  );
  const [release] = loadReleases(root);
  assert.deepEqual(
    release.initiatives[0].epics[0].stories.map((x) => x.id),
    ['T-001', 'T-999', 'T-1000'],
  );
});

test('order: numeric, negative first, missing last, slug breaks ties, titles come from README front matter', () => {
  const fmReadme = (order, title) => `---\norder: ${order}\n---\n# ${title}\n\n${START}\n${END}\n`;
  const root = makeTree({
    '.docs/releases/next-id': 'T-100\n',
    [`${R}/README.md`]: readme('Release'),
    [`${R}/z/README.md`]: fmReadme(1, 'Zed title'),
    [`${R}/a/README.md`]: readme('A title'),
    [`${R}/m/README.md`]: fmReadme(2, 'Em title'),
    [`${R}/z/e1/README.md`]: fmReadme(5, 'Five'),
    [`${R}/z/e2/README.md`]: fmReadme(-1, 'Minus one'),
    [`${R}/z/e3/README.md`]: fmReadme(5, 'Five too'),
    [`${R}/z/e0/README.md`]: readme('No order'),
  });
  const [release] = loadReleases(root);
  assert.deepEqual(
    release.initiatives.map((i) => i.slug),
    ['z', 'm', 'a'],
  );
  assert.deepEqual(
    release.initiatives.map((i) => i.title),
    ['Zed title', 'Em title', 'A title'],
  );
  assert.deepEqual(
    release.initiatives[0].epics.map((e) => e.slug),
    ['e2', 'e1', 'e3', 'e0'],
  );
});

test('done counts differ from open counts: two done and one ready', () => {
  const epic = {
    slug: 'e',
    title: 'E',
    order: null,
    readme: 'r',
    stories: [story('T-001', 'done', 'a'), story('T-002', 'done', 'b'), story('T-003', 'ready', 'c')],
  };
  assert.ok(renderEpic(epic).includes('**2 of 3 done**'));
  const initiative = { slug: 'i', title: 'I', order: null, readme: 'r', epics: [epic] };
  assert.ok(renderInitiative(initiative).includes('| [E](e/README.md) | 2 | 1 |'));
});

test('a misplaced story with a bad status gets both errors', () => {
  const errors = errorsFor(baseFiles({ [`${R}/alpha/T-002-stray.md`]: storyText('T-002', { fm: { status: 'wip' } }) }));
  assert.equal(errors.length, 2, errors.join('\n'));
  assert.ok(errors.some((e) => /exactly at/.test(e)));
  assert.ok(errors.some((e) => /status must be/.test(e)));
});

// ---- smaller rules ----

test('each missing required key gives exactly one error', () => {
  for (const key of ['id', 'status', 'repo', 'backlog', 'pr']) {
    const errors = errorsFor(baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { [key]: undefined } }) }));
    assert.deepEqual(errors, [`${E}/T-001-first.md: missing required key "${key}"`]);
  }
});

test('only a line-start "- **Bnnn**" in BACKLOG.md is an item', () => {
  const files = baseFiles({ [`${E}/T-001-first.md`]: storyText('T-001', { fm: { backlog: '[B105]' } }) });
  const backlogText = '  - **B105** indented\nsee - **B105** mid-line\n* **B105** other bullet\n';
  assert.deepEqual(errorsFor(files, { nextId: 'T-100', backlogText }), []);
});

test('run reads .docs/BACKLOG.md', () => {
  const root = makeTree(
    baseFiles({
      '.docs/BACKLOG.md': '- **B105** still open\n',
      [`${E}/T-001-first.md`]: storyText('T-001', { fm: { backlog: '[B105]' } }),
    }),
  );
  const { errors } = run({ root, check: true });
  assert.ok(errors.some((e) => /B105.*BACKLOG\.md/.test(e)), errors.join('\n'));
});

test('next-id: surrounding spaces are fine, trailing text or junk is an error', () => {
  const nextId = (text) => run({ root: makeTree(baseFiles({ '.docs/releases/next-id': text })), check: true }).errors;
  assert.deepEqual(nextId('  T-100  \n'), []);
  assert.deepEqual(nextId('T-100\r\n'), []);
  for (const bad of ['T-100 # next\n', 'banana\n', '\n', 'T-10\n']) {
    const errors = nextId(bad);
    assert.ok(errors.some((e) => e.startsWith('.docs/releases/next-id: expected')), `${JSON.stringify(bad)}: ${errors.join('\n')}`);
  }
});

test('parseFrontMatter returns null when the closing --- is missing', () => {
  assert.equal(parseFrontMatter('---\nid: T-001\n# T-001: x\n'), null);
});

test('titles skip fenced code and fall back to the file name or slug', () => {
  const fenced = '---\nid: T-001\nstatus: planned\nrepo: server\nbacklog: []\npr:\n---\n```\n# not this\n```\n# T-001: The real one\n';
  const noHeading = '---\nid: T-002\nstatus: planned\nrepo: server\nbacklog: []\npr:\n---\nBody only.\n';
  const root = makeTree(
    baseFiles({
      [`${E}/T-001-first.md`]: fenced,
      [`${E}/T-002-second.md`]: noHeading,
      [`${R}/alpha/plain/README.md`]: `Text first.\n${START}\n${END}\n`,
    }),
  );
  const [release] = loadReleases(root);
  const epics = release.initiatives[0].epics;
  const core = epics.find((e) => e.slug === 'core');
  assert.deepEqual(
    core.stories.map((x) => x.title),
    ['The real one', 'T-002-second'],
  );
  assert.equal(epics.find((e) => e.slug === 'plain').title, 'plain');
});

test('the template comment lists exactly the allowed statuses and repos', () => {
  const template = fs.readFileSync(fileURLToPath(new URL('../templates/task.md', import.meta.url)), 'utf8');
  const choices = (key) => {
    const line = template.split('\n').find((l) => l.startsWith(`${key}:`));
    return line
      .split('#')[1]
      .split(';')[0]
      .split('|')
      .map((x) => x.trim());
  };
  assert.deepEqual(choices('status'), STATUSES);
  assert.deepEqual(choices('repo'), REPOS);
});
