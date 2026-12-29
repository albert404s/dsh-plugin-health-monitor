// Node 24. No npm installation, API calls or writes. See docs/BASELINE.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const details = args.at(-1) === '--details';
if (details) args.pop();
assert(args.length <= 1 && !args[0]?.startsWith('-'),
  'Usage: node scripts/verify-baseline.mjs [data-directory] [--details]');
const dir = resolve(args[0] ?? 'data-store');
const read = (base, file) => readFileSync(join(base, file), 'utf8').replaceAll('\r\n', '\n');
const lock = JSON.parse(read(root, 'docs/baselines/2026-10-23.json'));

function verify(base, files) {
  for (const [file, digest] of Object.entries(files)) {
    const actual = createHash('sha256').update(read(base, file)).digest('hex');
    assert.equal(actual, digest, 'Baseline input changed: ' + file);
  }
}
verify(root, lock.sourceFiles);
verify(dir, lock.dataFiles);

// Only these local imports omit .ts in the Vite source. Leave all others alone.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (['./types', './data-quality', './format'].includes(specifier)) {
      return next(specifier + '.ts', context);
    }
    return next(specifier, context);
  },
});
const { computeStats, scorePlugins, hasQuadrantData } = await import('../src/lib/scoring.ts');
const { rankPlugins, DEFAULT_FILTER_STATE } = await import('../src/lib/filters.ts');
const { categoryLabel } = await import('../src/lib/types.ts');
const { findPlatformGapDates } = await import('../src/lib/downloads.ts');
const { compareScores } = await import('../src/lib/comparison.ts');
const { recentChanges } = await import('../src/lib/insights.ts');
hooks.deregister();

const json = file => JSON.parse(read(dir, file));
const latest = json('latest.json');
const history = json('history.json');
const status = json('status.json');
const report = json('collection-report.json');
const catalog = json('catalog.json').plugins;
const seeds = JSON.parse(read(root, 'config/plugins.json')).plugins;
const previous = json('snapshots/2026-10-23T08-18-04-986Z.json');
const plugins = latest.plugins;
const index = rows => new Map(rows.map(p => [p.id, p]));
const byId = index(plugins);
const catalogIndex = index(catalog);
const when = new Date(latest.generatedAt);
const withoutScores = ({ scores, ...rest }) => rest;
assert.equal(status.runId, latest.runId);
assert.equal(history.updatedAt, latest.generatedAt);
assert.equal(report.startedAt, latest.generatedAt);
assert.equal(byId.size, plugins.length);
assert.equal(catalogIndex.size, catalog.length);
assert(plugins.every(p => catalogIndex.get(p.id)?.repo.toLowerCase() === p.repo.toLowerCase()));
assert.deepEqual(scorePlugins(plugins.map(withoutScores), when), plugins);
assert.deepEqual(computeStats(plugins), latest.stats);

// Known-item diagnostic. Leave punctuation in documents untouched.
function search(query, rows = plugins, category = 'all') {
  return rankPlugins(rows, { ...DEFAULT_FILTER_STATE, query, category }).items.map(p => p.id);
}
function probe(p, query) {
  const ids = search(query);
  return { id: p.id, query, count: ids.length, rank: ids.indexOf(p.id) + 1 || null, ids };
}
function summarize(rows) {
  return {
    n: rows.length, first: rows.filter(r => r.rank === 1).length,
    found: rows.filter(r => r.rank !== null).length,
    empty: rows.filter(r => r.count === 0).length,
    nonemptyMiss: rows.filter(r => r.count && r.rank === null).length,
  };
}
const exact = plugins.map(p => probe(p, p.name));
const spaced = plugins.filter(p => /[-_]/.test(p.name)).map(p => probe(p, p.name.replace(/[-_]/g, ' ')));
const cases = Object.fromEntries(['会话', '归档', '会话 归档', '多智能体', 'vision router', 'vision-router',
  'agent teams', 'dsh web'].map(q => [q, search(q)]));
const categories = [...new Set(plugins.map(p => p.category))].sort().map(key => ({
  key, label: categoryLabel(key), members: search('', plugins, key).length,
  hitsInside: search(categoryLabel(key), plugins, key).length,
}));
const fieldProbes = [['web', 'installCommand'], ['profile', 'installCommand'], ['bundle', 'curatorNote']]
  .map(([query, field]) => ({ query, field, hits: search(query).length,
    withoutField: search(query, plugins.map(p => ({ ...p, [field]: '' }))).length }));

// Hold time and all raw measurements constant and change only the reference set.
const subset = previous.plugins.map(p => byId.get(p.id));
assert(subset.every(Boolean));
assert.deepEqual(scorePlugins(previous.plugins.map(withoutScores), new Date(previous.generatedAt)), previous.plugins);
for (const p of previous.plugins) {
  const points = history.plugins[p.id].slice(-2).map(({ t, popularity }) => [t, popularity]);
  assert.deepEqual(points, [[previous.generatedAt, p.scores.popularity.score],
    [latest.generatedAt, byId.get(p.id).scores.popularity.score]]);
}
const fixed = index(scorePlugins(subset.map(withoutScores), when));
const pop = p => p.scores.popularity.score;
const diff = (a, b) => Number((pop(a) - pop(b)).toFixed(1));
const changes = previous.plugins.map(old => {
  const p = byId.get(old.id), same = fixed.get(old.id);
  assert([p, same, old].every(v => Number.isFinite(pop(v))));
  return { id: p.id, before: pop(old), fixed: pop(same), expanded: pop(p),
    timeEffectFixedPool: diff(same, old), poolEffect: diff(p, same),
    stars: [old.github.stars, p.github.stars], downloads: [old.npm.downloads30d, p.npm.downloads30d] };
});
const largest = key => Math.max(...changes.map(row => Math.abs(row[key])));
const pairs = plugins.flatMap((p, i) => plugins.slice(i + 1).map(other => [p, other]));
const comparable = kind => pairs.filter(([p, q]) =>
  p.dataStatus !== 'stale' && q.dataStatus !== 'stale' &&
  Date.parse(p.lastUpdatedAt) === Date.parse(q.lastUpdatedAt) &&
  compareScores(p.scores[kind], q.scores[kind]).comparable).length;
const verified = plugins.filter(p => p.npm.status === 'verified');
const checked = plugins.filter(p => p.security.status === 'checked');
const result = {
  code: lock.code, data: lock.data, at: latest.generatedAt, outcome: status.outcome,
  counts: { seeds: seeds.length, candidates: report.discovery.candidatesChecked,
    added: report.discovery.added, catalog: catalog.length, published: plugins.length,
    unpublished: catalog.filter(p => !byId.has(p.id)).map(p => p.repo),
    other: plugins.filter(p => p.category === 'other').length,
    oneHistoryPoint: plugins.filter(p => history.plugins[p.id]?.length === 1).length,
    npmVerified: verified.length, weeklyAvailable: verified.filter(p => p.npm.weeklyChangePct !== null).length,
    suspectedGaps: [...findPlatformGapDates(verified.map(p => p.npm))].sort(),
    osvChecked: checked.length, withAdvisories: checked.filter(p => p.security.vulnerabilities.length).length,
    sevenDomains: plugins.filter(p => p.scores.completeness.available === 7).length,
    quadrant: plugins.filter(hasQuadrantData).length,
    atReleasePageSize: plugins.filter(p => p.github.releases90d === 100).map(p => p.id) },
  replay: { matched: plugins.length, stats: latest.stats },
  retrieval: { exact: summarize(exact), spaced: summarize(spaced), cases, fieldProbes,
    labelWithoutOwnHit: categories.filter(c => c.hitsInside === 0).length, categories: categories.length },
  comparability: { pairs: pairs.length, popularity: comparable('popularity'), maintenance: comparable('maintenance') },
  referenceSet: { from: previous.generatedAt, common: changes.length,
    maxWithFixedPool: largest('timeEffectFixedPool'), maxPoolEffect: largest('poolEffect'),
    poolShiftAtLeast3: changes.filter(r => Math.abs(r.poolEffect) >= 3).length,
    home: recentChanges(plugins, history, 3).map(({plugin, title, detail}) => ({id: plugin.id, title, detail})) },
};
if (details) result.details = { exact, spaced, categories, changes };
console.log(JSON.stringify(result, null, 2));
