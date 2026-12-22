#!/usr/bin/env node
// Renders the generated overview block of every README under .docs/releases/
// from the stories' front matter, and validates the tree. Built-ins only.
//
//   node .docs/tools/release-overview.mjs [--check] [--root <dir>]
//
// Without --check it rewrites each README whose generated block differs.
// With --check it writes nothing and exits 1 if any README would change.
// Validation errors go to stderr as "<path>: <message>" and also exit 1.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * @typedef {{ id: string, status: string, repo: string, backlog: string[], pr: string,
 *   title: string, file: string, rel: string, problems: string[] }} Story
 *   `file` is the base name; `rel` is the path from the release folder.
 *   `problems` holds load-time findings (missing keys, a backlog that isn't a list).
 * @typedef {{ slug: string, title: string, order: number | null, readme: string,
 *   problems: string[], stories: Story[] }} Epic
 * @typedef {{ slug: string, title: string, order: number | null, readme: string,
 *   problems: string[], epics: Epic[] }} Initiative
 * @typedef {{ version: string, readme: string, problems: string[], initiatives: Initiative[],
 *   misplaced: string[], noFrontMatter: string[], strayStories: Story[] }} Release
 *   `readme` is the README's path from the repo root. `misplaced` lists the `T-*.md` files
 *   (paths from the release folder) that are not at <initiative>/<epic>/; `noFrontMatter` lists
 *   those with no front matter; `strayStories` holds the misplaced files that do parse.
 */

const RELEASES_DIR = '.docs/releases';
const START_LINE = /^<!-- overview:start -->[ \t]*\r?$/gm;
const END_LINE = /^<!-- overview:end -->[ \t]*\r?$/gm;
const START = '<!-- overview:start -->';

const REQUIRED_KEYS = ['id', 'status', 'repo', 'backlog', 'pr'];
const STATUSES = ['planned', 'ready', 'in-progress', 'in-review', 'done', 'dropped'];
const REPOS = ['server', 'esp', 'both'];
const PR_FORMAT = /^(server|esp)#\d+(, (server|esp)#\d+)?$/;
const ID_FORMAT = /^T-(\d{3,})$/;
const BACKLOG_ID_FORMAT = /^B\d{3}$/;

/**
 * @param {string} text
 * @returns {{ data: Record<string, string | string[]>, body: string } | null}
 */
export function parseFrontMatter(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[0].trimEnd() !== '---') return null;
  const close = lines.findIndex((line, i) => i > 0 && line.trimEnd() === '---');
  if (close === -1) return null;
  /** @type {Record<string, string | string[]>} */
  const data = {};
  for (const line of lines.slice(1, close)) {
    const m = /^([A-Za-z_][\w-]*):(.*)$/.exec(line);
    if (!m) continue;
    // The comment strip runs before any quote handling; no front matter key is quoted.
    const value = m[2].replace(/(^|\s)#.*$/, '').trim();
    const list = /^\[(.*)\]$/.exec(value);
    if (list) {
      data[m[1]] = list[1]
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s !== '');
    } else {
      data[m[1]] = value.replace(/^(["'])(.*)\1$/, '$2');
    }
  }
  return { data, body: lines.slice(close + 1).join('\n') };
}

/** First `# ` heading outside code fences, or null. */
function firstHeading(body) {
  let fenced = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced && line.startsWith('# ')) return line.slice(2).trim();
  }
  return null;
}

const posix = (...parts) => parts.join('/');
const toFs = (root, rel) => path.join(root, ...rel.split('/'));
const scalar = (v) => (Array.isArray(v) ? v.join(', ') : (v ?? ''));

function listDirs(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name)
    .sort();
}

function markerCounts(text) {
  const starts = [...text.matchAll(START_LINE)];
  const ends = [...text.matchAll(END_LINE)];
  const ok = starts.length === 1 && ends.length === 1 && starts[0].index < ends[0].index;
  return { starts, ends, ok };
}

/** Loads a README's title, order and marker problems. */
function loadNode(root, dirRel, slug) {
  const readme = posix(dirRel, 'README.md');
  const abs = toFs(root, readme);
  if (!fs.existsSync(abs)) {
    return { slug, readme, title: slug, order: null, problems: ['README is missing its markers (file not found)'] };
  }
  const text = fs.readFileSync(abs, 'utf8');
  const fm = parseFrontMatter(text);
  const problems = [];
  const counts = markerCounts(text);
  if (!counts.ok) {
    problems.push(
      `README is missing its markers (found ${counts.starts.length} start and ${counts.ends.length} end; need exactly one of each, start first)`,
    );
  }
  let order = null;
  if (fm && 'order' in fm.data) {
    const raw = scalar(fm.data.order);
    if (/^-?\d+$/.test(raw)) order = Number(raw);
    else problems.push(`order must be an integer (got "${raw}")`);
  }
  const title = firstHeading(fm ? fm.body : text.replace(/\r\n/g, '\n')) ?? slug;
  return { slug, readme, title, order, problems };
}

function loadStory(text, file, rel) {
  const fm = parseFrontMatter(text);
  if (!fm) return null;
  const { data, body } = fm;
  const problems = [];
  for (const key of REQUIRED_KEYS) {
    if (!(key in data)) problems.push(`missing required key "${key}"`);
  }
  let backlog = [];
  if (Array.isArray(data.backlog)) backlog = data.backlog;
  else if (typeof data.backlog === 'string' && data.backlog !== '') {
    problems.push(`backlog must be a list such as [B105], got "${data.backlog}"`);
    backlog = [data.backlog];
  }
  const heading = firstHeading(body) ?? file.replace(/\.md$/, '');
  return {
    id: scalar(data.id),
    status: scalar(data.status),
    repo: scalar(data.repo),
    backlog,
    pr: scalar(data.pr),
    title: heading.replace(/^T-\d+:\s*/, ''),
    file,
    rel,
    problems,
  };
}

const byOrderThenSlug = (a, b) => {
  const ao = a.order ?? Infinity;
  const bo = b.order ?? Infinity;
  if (ao !== bo) return ao < bo ? -1 : 1;
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
};

const idNumber = (id) => {
  const m = ID_FORMAT.exec(id);
  return m ? Number(m[1]) : Infinity;
};
const byId = (a, b) => idNumber(a.id) - idNumber(b.id) || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0);

/**
 * @param {string} root
 * @returns {Release[]}
 */
export function loadReleases(root) {
  const releasesAbs = toFs(root, RELEASES_DIR);
  if (!fs.existsSync(releasesAbs)) return [];
  const releases = [];
  for (const version of listDirs(releasesAbs)) {
    const releaseRel = posix(RELEASES_DIR, version);
    if (!fs.existsSync(toFs(root, posix(releaseRel, 'README.md')))) continue;
    const base = loadNode(root, releaseRel, version);
    /** @type {Release} */
    const release = {
      version,
      readme: base.readme,
      problems: base.problems,
      initiatives: [],
      misplaced: [],
      noFrontMatter: [],
      strayStories: [],
    };

    /** Reads one T-*.md; returns its Story or null (and records it as having no front matter). */
    const readStory = (relFromRelease, file) => {
      const text = fs.readFileSync(toFs(root, posix(releaseRel, relFromRelease)), 'utf8');
      const story = loadStory(text, file, relFromRelease);
      if (!story) release.noFrontMatter.push(relFromRelease);
      return story;
    };

    // Every T-*.md anywhere under the release; only <initiative>/<epic>/ ones count as stories.
    const walk = (dirFromRelease, depth) => {
      const abs = toFs(root, posix(releaseRel, dirFromRelease));
      for (const entry of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (entry.isDirectory()) {
          if (!entry.name.startsWith('.')) walk(dirFromRelease ? posix(dirFromRelease, entry.name) : entry.name, depth + 1);
        } else if (/^T-.*\.md$/.test(entry.name) && depth !== 2) {
          const rel = dirFromRelease ? posix(dirFromRelease, entry.name) : entry.name;
          release.misplaced.push(rel);
          const story = readStory(rel, entry.name);
          if (story) release.strayStories.push(story);
        }
      }
    };
    walk('', 0);

    for (const initSlug of listDirs(toFs(root, releaseRel))) {
      const initRel = posix(releaseRel, initSlug);
      const initiative = { ...loadNode(root, initRel, initSlug), epics: [] };
      for (const epicSlug of listDirs(toFs(root, initRel))) {
        const epicRel = posix(initRel, epicSlug);
        const epic = { ...loadNode(root, epicRel, epicSlug), stories: [] };
        const files = fs
          .readdirSync(toFs(root, epicRel), { withFileTypes: true })
          .filter((d) => d.isFile() && /^T-.*\.md$/.test(d.name))
          .map((d) => d.name);
        for (const file of files) {
          const story = readStory(posix(initSlug, epicSlug, file), file);
          if (story) epic.stories.push(story);
        }
        epic.stories.sort(byId);
        initiative.epics.push(epic);
      }
      initiative.epics.sort(byOrderThenSlug);
      release.initiatives.push(initiative);
    }
    release.initiatives.sort(byOrderThenSlug);
    release.misplaced.sort();
    release.noFrontMatter.sort();
    releases.push(release);
  }
  return releases;
}

/**
 * @param {Release[]} releases
 * @param {{ nextId: string, backlogText: string | null }} opts
 * @returns {string[]}
 */
export function validate(releases, opts) {
  const errors = [];
  const nextMatch = ID_FORMAT.exec(opts.nextId);
  if (!nextMatch) {
    errors.push(`${RELEASES_DIR}/next-id: expected a line such as T-058, got "${opts.nextId}"`);
  }
  const nextNumber = nextMatch ? Number(nextMatch[1]) : null;
  const listedInBacklog = new Set();
  if (opts.backlogText !== null) {
    for (const m of opts.backlogText.matchAll(/^- \*\*(B\d{3})\*\*/gm)) listedInBacklog.add(m[1]);
  }

  const idSeenAt = new Map();
  const backlogSeenAt = new Map();
  const checkStory = (release, story) => {
    const where = posix(RELEASES_DIR, release.version, story.rel);
    const err = (message) => errors.push(`${where}: ${message}`);
    for (const p of story.problems) err(p);
    // A key that is present is always validated; only an absent key is skipped (already reported).
    const present = (key) => !story.problems.includes(`missing required key "${key}"`);
    const idMatch = ID_FORMAT.exec(story.id);
    if (present('id') && !idMatch) err(`id must be T- plus at least three digits, got "${story.id}"`);
    if (story.id !== '' && !story.file.startsWith(`${story.id}-`)) {
      err(`file name must start with "${story.id}-"`);
    }
    if (story.id !== '') {
      if (idSeenAt.has(story.id)) err(`duplicate id ${story.id} (also in ${idSeenAt.get(story.id)})`);
      else idSeenAt.set(story.id, where);
    }
    if (idMatch && nextNumber !== null && Number(idMatch[1]) >= nextNumber) {
      err(`id ${story.id} is not below next-id ${opts.nextId}`);
    }
    if (present('status') && !STATUSES.includes(story.status)) {
      err(`status must be one of ${STATUSES.join(', ')}, got "${story.status}"`);
    }
    if (present('repo') && !REPOS.includes(story.repo)) {
      err(`repo must be one of ${REPOS.join(', ')}, got "${story.repo}"`);
    }
    if (story.pr !== '' && !PR_FORMAT.test(story.pr)) {
      err(`pr must be empty, server#N, esp#N, or both joined by ", ", got "${story.pr}"`);
    }
    for (const b of story.backlog) {
      if (!BACKLOG_ID_FORMAT.test(b)) {
        err(`backlog id must be B plus three digits, got "${b}"`);
        continue;
      }
      if (backlogSeenAt.has(b)) err(`backlog id ${b} is also in ${backlogSeenAt.get(b)}`);
      else backlogSeenAt.set(b, where);
      if (listedInBacklog.has(b)) err(`backlog id ${b} is still an item in .docs/BACKLOG.md`);
    }
  };

  for (const release of releases) {
    for (const p of release.problems) errors.push(`${release.readme}: ${p}`);
    for (const initiative of release.initiatives) {
      for (const p of initiative.problems) errors.push(`${initiative.readme}: ${p}`);
      for (const epic of initiative.epics) {
        for (const p of epic.problems) errors.push(`${epic.readme}: ${p}`);
        for (const story of epic.stories) checkStory(release, story);
      }
    }
    for (const story of release.strayStories) checkStory(release, story);
    for (const rel of release.misplaced) {
      errors.push(`${posix(RELEASES_DIR, release.version, rel)}: story file must be exactly at <release>/<initiative>/<epic>/`);
    }
    for (const rel of release.noFrontMatter) {
      errors.push(`${posix(RELEASES_DIR, release.version, rel)}: story file has no front matter`);
    }
  }
  return errors;
}

const escapeCell = (s) => s.replaceAll('|', '\\|');
const counts = (stories) => ({
  done: stories.filter((s) => s.status === 'done').length,
  total: stories.filter((s) => s.status !== 'dropped').length,
});
const initiativeStories = (i) => i.epics.flatMap((e) => e.stories);
const releaseStories = (r) => r.initiatives.flatMap(initiativeStories);

/** @param {Epic} epic */
export function renderEpic(epic) {
  if (epic.stories.length === 0) return '\n_No stories yet._\n';
  const { done, total } = counts(epic.stories);
  const rows = [...epic.stories]
    .sort(byId)
    .map(
      (s) =>
        `| [${s.id}](${s.file}) | ${escapeCell(s.title)} | ${s.status} | ${s.repo} | ${escapeCell(s.pr)} |`,
    );
  return [
    '',
    `**${done} of ${total} done**`,
    '',
    '| Story | Title | Status | Repo | PR |',
    '|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

/** @param {Initiative} initiative */
export function renderInitiative(initiative) {
  if (initiative.epics.length === 0) return '\n_No epics yet._\n';
  const { done, total } = counts(initiativeStories(initiative));
  const rows = initiative.epics.map((e) => {
    const c = counts(e.stories);
    return `| [${escapeCell(e.title)}](${e.slug}/README.md) | ${c.done} | ${c.total - c.done} |`;
  });
  return ['', `**${done} of ${total} stories done**`, '', '| Epic | Done | Open |', '|---|---|---|', ...rows, ''].join('\n');
}

/** @param {Release} release */
export function renderRelease(release) {
  const { done, total } = counts(releaseStories(release));
  const tree = release.initiatives.flatMap((i) => {
    const c = counts(initiativeStories(i));
    return [
      `- [${i.title}](${i.slug}/README.md): ${c.done} of ${c.total} done`,
      ...i.epics.map((e) => {
        const ec = counts(e.stories);
        return `  - [${e.title}](${i.slug}/${e.slug}/README.md): ${ec.done} of ${ec.total} done`;
      }),
    ];
  });
  const listing = (status) => {
    const items = releaseStories(release)
      .filter((s) => s.status === status)
      .map((s) => `- [${s.id}](${s.rel}) ${s.title} (${s.repo})${s.pr ? ` · ${s.pr}` : ''}`);
    return items.length ? items : ['_None._'];
  };
  return [
    '',
    `**${done} of ${total} stories done** across ${release.initiatives.length} initiatives.`,
    '',
    '### Initiatives',
    '',
    ...(tree.length ? tree : ['_No initiatives yet._']),
    '',
    '### In progress',
    '',
    ...listing('in-progress'),
    '',
    '### In review',
    '',
    ...listing('in-review'),
    '',
    '### Ready to start',
    '',
    ...listing('ready'),
    '',
  ].join('\n');
}

/**
 * Replaces the text between the marker lines; the markers and everything outside stay as they are.
 * @param {string} readme
 * @param {string} inner
 */
export function replaceBlock(readme, inner) {
  const { starts, ends, ok } = markerCounts(readme);
  if (!ok) {
    throw new Error(
      `README needs exactly one overview:start and one overview:end marker line, start first (found ${starts.length} start, ${ends.length} end)`,
    );
  }
  const from = starts[0].index + START.length;
  return readme.slice(0, from) + inner + readme.slice(ends[0].index);
}

/**
 * @param {{ root: string, check: boolean }} opts
 * @returns {{ changed: string[], errors: string[] }}
 */
export function run({ root, check }) {
  const releases = loadReleases(root);
  const nextIdFile = toFs(root, `${RELEASES_DIR}/next-id`);
  const nextId = fs.existsSync(nextIdFile) ? (fs.readFileSync(nextIdFile, 'utf8').split(/\r?\n/)[0] ?? '').trim() : '';
  const backlogFile = toFs(root, '.docs/BACKLOG.md');
  const backlogText = fs.existsSync(backlogFile) ? fs.readFileSync(backlogFile, 'utf8') : null;
  const errors = validate(releases, { nextId, backlogText });

  const targets = [];
  for (const release of releases) {
    targets.push([release.readme, renderRelease(release)]);
    for (const initiative of release.initiatives) {
      targets.push([initiative.readme, renderInitiative(initiative)]);
      for (const epic of initiative.epics) targets.push([epic.readme, renderEpic(epic)]);
    }
  }
  const changed = [];
  for (const [rel, inner] of targets) {
    const abs = toFs(root, rel);
    if (!fs.existsSync(abs)) continue;
    const before = fs.readFileSync(abs, 'utf8');
    let after;
    try {
      after = replaceBlock(before, inner);
    } catch {
      continue; // already reported by validate as a missing-markers error
    }
    if (after === before) continue;
    changed.push(rel);
    if (!check) fs.writeFileSync(abs, after);
  }
  return { changed, errors };
}

function main(argv) {
  let check = false;
  let root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--check') check = true;
    else if (argv[i] === '--root' && argv[i + 1] !== undefined) root = path.resolve(argv[++i]);
    else {
      process.stderr.write('usage: node release-overview.mjs [--check] [--root <dir>]\n');
      return 2;
    }
  }
  const { changed, errors } = run({ root, check });
  for (const e of errors) process.stderr.write(`${e}\n`);
  for (const rel of changed) process.stdout.write(`${check ? 'out of date' : 'updated'}: ${rel}\n`);
  return errors.length > 0 || (check && changed.length > 0) ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
