import { readFileSync, writeFileSync } from 'node:fs';

const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const packages = Object.entries(lock.packages)
  .filter(([path]) => path.includes('node_modules/'))
  .map(([path, info]) => ({
    name: info.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length),
    version: info.version ?? 'unknown',
    license: Array.isArray(info.license) ? info.license.join(' OR ') : typeof info.license === 'string' ? info.license : 'UNVERIFIED',
    resolved: info.resolved ?? ''
  }))
  .sort((left, right) => left.name.localeCompare(right.name));

const rows = packages.map((item) => `| ${item.name} | ${item.version} | ${item.license} | ${item.resolved ? `[package](${item.resolved})` : 'not listed'} |`);
const unknown = packages.filter((item) => item.license === 'UNVERIFIED');
const document = [
  '# Third-party notices',
  '',
  `Generated from the locked dependency metadata in package-lock.json on ${new Date().toISOString().slice(0, 10)}.`,
  '',
  'This table includes production and development dependencies, including transitive packages. License identifiers are copied from npm package metadata recorded in the lockfile; confirm the package license file before redistributing a modified package.',
  '',
  `Packages: ${packages.length}. Entries without license metadata: ${unknown.length}.`,
  '',
  '| Package | Version | License metadata | Registry source |',
  '| --- | --- | --- | --- |',
  ...rows,
  '',
  'Packages with missing license metadata are not eligible for redistribution until manually reviewed:',
  ...(unknown.length ? unknown.map((item) => `- ${item.name}@${item.version}`) : ['- None.']),
  ''
].join('\n');

writeFileSync(new URL('../THIRD_PARTY_NOTICES.md', import.meta.url), document, 'utf8');
console.log(`Wrote ${packages.length} dependency entries; ${unknown.length} require license review.`);
