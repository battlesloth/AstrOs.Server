#!/usr/bin/env node
// Renders the generated overview block of every README under .docs/releases/
// from the stories' front matter and headings, and validates the tree.
// Built-ins only.
//
//   node .docs/tools/release-overview.mjs [--check] [--root <dir>]
//
// Without --check it rewrites each README whose generated block differs, but only
// when validation passes: if there is any validation error it writes nothing.
// With --check it writes nothing and exits 1 if any README would change.
// Validation errors go to stderr as "<path>: <message>" and also exit 1.
// Unknown arguments print a usage line and exit 2.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * @typedef {{ id: string, status: string, repo: string, backlog: string[], pr: string,
 *   title: string, file: string, rel: string, problems: string[] }} Story
 *   `file` is the base name; `rel` is the path from the release folder.
 *   `problems` holds load-time findings (missing keys, malformed front matter). When it is
 *   non-empty the other fields may be empty or out of range.
 * @typedef {{ slug: string, title: string, order: number | null, readme: string,
 *   problems: string[], stories: Story[] }} Epic
 * @typedef {{ slug: string, title: string, order: number | null, readme: string,
 *   problems: string[], epics: Epic[] }} Initiative
 * @typedef {{ path: string, message: string }} FileProblem
 *   `path` is from the repo root.
 * @typedef {{ version: string, readme: string, problems: string[], initiatives: Initiative[],
 *   fileProblems: FileProblem[], strayStories: Story[] }} Release
 *   `readme` is the README's path from the repo root. `fileProblems` has one entry per problem
 *   file under the release folder: a story-like file that is misplaced, has no front matter,
 *   is a symlink or can't be read. `strayStories` holds the misplaced story files that do
 *   parse (each also has a "must be exactly at" entry in `fileProblems`); validate checks them
 *   like any story.
 */

const RELEASES_DIR = '.docs/releases';
const START_LINE = /^<!-- overview:start -->[ \t]*\r?$/gm;
const END_LINE = /^<!-- overview:end -->[ \t]*\r?$/gm;
const START = '<!-- overview:start -->';

const REQUIRED_KEYS = ['id', 'status', 'repo', 'backlog', 'pr'];
export const STATUSES = ['planned', 'ready', 'in-progress', 'in-review', 'done', 'dropped'];
export const REPOS = ['server', 'esp', 'both'];
const PR_FORMAT = /^(server#\d+|esp#\d+|server#\d+, esp#\d+)$/;
const STORY_FILE = /^T-.*\.md$/;
const STORY_LOOKALIKE = /^t-?\d.*\.(md|markdown)$/i;
const ID_FORMAT = /^T-(\d{3,})$/;
const BACKLOG_ID_FORMAT = /^B\d{3}$/;

/**
 * @param {string} text
 * @returns {{ data: Record<string, string | string[]>, body: string, problems: string[] } | null}
 *   `problems` names every front matter line that was ignored or misread.
 */
export function parseFrontMatter(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[0].trimEnd() !== '---') return null;
  const close = lines.findIndex((line, i) => i > 0 && line.trimEnd() === '---');
  if (close === -1) return null;
  /** @type {Record<string, string | string[]>} */
  const data = {};
  const problems = [];
  for (const line of lines.slice(1, close)) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    const m = /^([A-Za-z_][\w-]*):(.*)$/.exec(line);
    if (!m) {
      problems.push(`front matter line ignored, expected "key: value" (lists go on one line, as [a, b]): "${line.trim()}"`);
      continue;
    }
    const key = m[1];
    if (key in data) problems.push(`front matter key "${key}" is repeated`);
    if (/^\s*#\S/.test(m[2])) {
      problems.push(`front matter value of "${key}" starts with "#" and is read as a comment: "${m[2].trim()}"`);
    }
    // A ` #` inside quotes is still a comment; no front matter value contains one.
    const value = m[2].replace(/(^|\s)#.*$/, '').trim();
    const list = /^\[(.*)\]$/.exec(value);
    if (list) {
      data[key] = list[1]
        .split(',')
        .map((x) => x.trim())
        .filter((x) => x !== '');
    } else {
      data[key] = value.replace(/^(["'])(.*)\1$/, '$2');
    }
  }
  return { data, body: lines.slice(close + 1).join('\n'), problems };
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

const exists = (abs) => {
  try {
    fs.lstatSync(abs);
    return true;
  } catch {
    return false;
  }
};

function markerCounts(text) {
  const starts = [...text.matchAll(START_LINE)];
  const ends = [...text.matchAll(END_LINE)];
  const ok = starts.length === 1 && ends.length === 1 && starts[0].index < ends[0].index;
  return { starts, ends, ok };
}

/**
 * Loads a README's title, order and problems.
 * @returns {{ slug: string, readme: string, title: string, order: number | null, problems: string[] }}
 */
function loadNode(root, dirRel, slug) {
  const readme = posix(dirRel, 'README.md');
  const abs = toFs(root, readme);
  if (!exists(abs)) {
    return { slug, readme, title: slug, order: null, problems: ['README is missing its markers (file not found)'] };
  }
  let text;
  try {
    text = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    return { slug, readme, title: slug, order: null, problems: [`cannot read README (${e.code})`] };
  }
  const fm = parseFrontMatter(text);
  const problems = fm ? [...fm.problems] : [];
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

/** @returns {Story | null} null when the text has no front matter. */
function loadStory(text, file, rel) {
  const fm = parseFrontMatter(text);
  if (!fm) return null;
  const { data, body } = fm;
  const problems = [...fm.problems];
  for (const key of REQUIRED_KEYS) {
    if (!(key in data)) problems.push(`missing required key "${key}"`);
  }
  let backlog = [];
  if (Array.isArray(data.backlog)) backlog = data.backlog;
  else if (typeof data.backlog === 'string' && data.backlog !== '') {
    problems.push(`backlog must be a list such as [B105], got "${data.backlog}"`);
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

const MISPLACED = 'story file must be exactly at <release>/<initiative>/<epic>/';

/** Entries of a folder sorted by name; an unreadable folder is recorded in `problems` and gives []. */
function readDir(root, rel, problems) {
  try {
    return fs.readdirSync(toFs(root, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  } catch (e) {
    problems.push({ path: rel, message: `cannot read folder (${e.code})` });
    return [];
  }
}

const isVisibleDir = (d) => d.isDirectory() && !d.name.startsWith('.');

/**
 * @param {string} root
 * @returns {Release[]}
 */
export function loadReleases(root) {
  if (!exists(toFs(root, RELEASES_DIR))) return [];
  const releases = [];
  for (const dir of readDir(root, RELEASES_DIR, []).filter(isVisibleDir)) {
    const version = dir.name;
    const releaseRel = posix(RELEASES_DIR, version);
    if (!exists(toFs(root, posix(releaseRel, 'README.md')))) continue;
    const base = loadNode(root, releaseRel, version);
    /** @type {Release} */
    const release = {
      version,
      readme: base.readme,
      problems: base.problems,
      initiatives: [],
      fileProblems: [],
      strayStories: [],
    };
    const fileProblem = (full, message) => release.fileProblems.push({ path: full, message });
    const relOf = (full) => full.slice(releaseRel.length + 1);

    /** Reads one story file; returns its Story, or null after recording why not. */
    const readStory = (full, file) => {
      let text;
      try {
        text = fs.readFileSync(toFs(root, full), 'utf8');
      } catch (e) {
        fileProblem(full, `cannot read story file (${e.code})`);
        return null;
      }
      const story = loadStory(text, file, relOf(full));
      if (!story) fileProblem(full, 'story file has no front matter');
      return story;
    };

    // Looks at every entry under the release, dot-folders included. Real stories sit in an epic
    // folder (depth 2, no dot-folder on the way) and are loaded further down; anything else
    // story-like is reported here.
    const walk = (dir, depth, visible) => {
      const inEpic = depth === 2 && visible;
      for (const entry of readDir(root, dir, release.fileProblems)) {
        const full = posix(dir, entry.name);
        const storyLike = STORY_FILE.test(entry.name) || STORY_LOOKALIKE.test(entry.name);
        if (entry.isSymbolicLink()) {
          if (storyLike || inEpic) fileProblem(full, 'symlinks are not followed');
        } else if (entry.isDirectory()) {
          walk(full, depth + 1, visible && !entry.name.startsWith('.'));
        } else if (STORY_FILE.test(entry.name)) {
          if (inEpic) continue;
          fileProblem(full, MISPLACED);
          const story = readStory(full, entry.name);
          if (story) release.strayStories.push(story);
        } else if (STORY_LOOKALIKE.test(entry.name)) {
          fileProblem(full, "name looks like a story file but isn't named T-NNN-<slug>.md");
        }
      }
    };
    walk(releaseRel, 0, true);

    for (const initDir of readDir(root, releaseRel, release.fileProblems).filter(isVisibleDir)) {
      const initRel = posix(releaseRel, initDir.name);
      /** @type {Initiative} */
      const initiative = { ...loadNode(root, initRel, initDir.name), epics: [] };
      for (const epicDir of readDir(root, initRel, release.fileProblems).filter(isVisibleDir)) {
        const epicRel = posix(initRel, epicDir.name);
        /** @type {Epic} */
        const epic = { ...loadNode(root, epicRel, epicDir.name), stories: [] };
        for (const d of readDir(root, epicRel, release.fileProblems)) {
          if (!d.isFile() || !STORY_FILE.test(d.name)) continue;
          const story = readStory(posix(epicRel, d.name), d.name);
          if (story) epic.stories.push(story);
        }
        epic.stories.sort(byId);
        initiative.epics.push(epic);
      }
      initiative.epics.sort(byOrderThenSlug);
      release.initiatives.push(initiative);
    }
    release.initiatives.sort(byOrderThenSlug);
    release.fileProblems.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    releases.push(release);
  }
  return releases;
}

/**
 * Story-named files that sit outside every release: in a folder under `.docs/releases/` with no
 * README.md (or a dot-folder), or directly in `.docs/releases/`.
 * @param {string} root
 * @returns {string[]} errors as "<path>: <message>"
 */
export function findOrphanStories(root) {
  if (!exists(toFs(root, RELEASES_DIR))) return [];
  const errors = [];
  const problems = [];
  const orphan = (full, why) => errors.push(`${full}: ${MISPLACED} (${why})`);
  const scan = (dir, folder) => {
    for (const entry of readDir(root, dir, problems)) {
      const full = posix(dir, entry.name);
      if (entry.isDirectory()) scan(full, folder);
      else if (!entry.isSymbolicLink() && STORY_FILE.test(entry.name)) {
        orphan(full, `${folder} has no README.md, so it is not a release`);
      }
    }
  };
  for (const entry of readDir(root, RELEASES_DIR, problems)) {
    const full = posix(RELEASES_DIR, entry.name);
    if (entry.isDirectory()) {
      if (isVisibleDir(entry) && exists(toFs(root, posix(full, 'README.md')))) continue;
      scan(full, full);
    } else if (!entry.isSymbolicLink() && STORY_FILE.test(entry.name)) {
      orphan(full, 'a story file cannot sit directly in the releases folder');
    }
  }
  return [...errors, ...problems.map((p) => `${p.path}: ${p.message}`)];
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
      err(`pr must be empty, "server#N", "esp#N" or "server#N, esp#N", got "${story.pr}"`);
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
    for (const p of release.fileProblems) errors.push(`${p.path}: ${p.message}`);
  }
  return errors;
}

const escapeCell = (s) => s.replaceAll('|', '\\|');
const escapeLink = (s) => s.replace(/[[\]]/g, '\\$&');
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
    return `| [${escapeCell(escapeLink(e.title))}](${e.slug}/README.md) | ${c.done} | ${c.total - c.done} |`;
  });
  return ['', `**${done} of ${total} stories done**`, '', '| Epic | Done | Open |', '|---|---|---|', ...rows, ''].join('\n');
}

/** @param {Release} release */
export function renderRelease(release) {
  const { done, total } = counts(releaseStories(release));
  const tree = release.initiatives.flatMap((i) => {
    const c = counts(initiativeStories(i));
    return [
      `- [${escapeLink(i.title)}](${i.slug}/README.md): ${c.done} of ${c.total} done`,
      ...i.epics.map((e) => {
        const ec = counts(e.stories);
        return `  - [${escapeLink(e.title)}](${i.slug}/${e.slug}/README.md): ${ec.done} of ${ec.total} done`;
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
 * The block itself is written with LF line endings, even in a CRLF README.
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

/** Text of an optional file: null if it doesn't exist; any other failure is pushed to `errors`. */
function readOptional(root, rel, errors) {
  try {
    return fs.readFileSync(toFs(root, rel), 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') errors.push(`${rel}: cannot read (${e.code})`);
    return null;
  }
}

/**
 * Without `check`, writes the READMEs whose block differs, unless there are validation errors:
 * then nothing is written. `changed` is what would change (or did).
 * @param {{ root: string, check: boolean }} opts
 * @returns {{ changed: string[], errors: string[] }}
 */
export function run({ root, check }) {
  const errors = [];
  if (!exists(toFs(root, RELEASES_DIR))) {
    errors.push(`${RELEASES_DIR}: folder not found (is --root the repo root?)`);
  }
  const releases = loadReleases(root);
  const nextId = (readOptional(root, `${RELEASES_DIR}/next-id`, errors) ?? '').split(/\r?\n/)[0].trim();
  const backlogText = readOptional(root, '.docs/BACKLOG.md', errors);
  errors.push(...validate(releases, { nextId, backlogText }), ...findOrphanStories(root));

  const targets = [];
  for (const release of releases) {
    targets.push([release.readme, renderRelease(release)]);
    for (const initiative of release.initiatives) {
      targets.push([initiative.readme, renderInitiative(initiative)]);
      for (const epic of initiative.epics) targets.push([epic.readme, renderEpic(epic)]);
    }
  }
  const pending = [];
  for (const [rel, inner] of targets) {
    let before;
    let after;
    try {
      before = fs.readFileSync(toFs(root, rel), 'utf8');
      after = replaceBlock(before, inner);
    } catch {
      continue; // unreadable or without markers: validate already reported it
    }
    if (after !== before) pending.push([rel, after]);
  }
  if (!check && errors.length === 0) {
    for (const [rel, after] of pending) fs.writeFileSync(toFs(root, rel), after);
  }
  return { changed: pending.map(([rel]) => rel), errors };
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
  const label = check ? 'out of date' : errors.length > 0 ? 'not written (validation failed)' : 'updated';
  for (const rel of changed) process.stdout.write(`${label}: ${rel}\n`);
  return errors.length > 0 || (check && changed.length > 0) ? 1 : 0;
}

function isEntryPoint() {
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isEntryPoint()) process.exitCode = main(process.argv.slice(2));
