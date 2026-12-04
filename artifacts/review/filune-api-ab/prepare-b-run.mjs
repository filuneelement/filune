import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { loadCurrentBRequest } from './current-b-request.mjs';

const [referenceArgument, inputPath] = process.argv.slice(2);
if (!inputPath) throw new Error('Usage: prepare-b-run.mjs <now or UTC timestamp> <input JSON path>');
const input = JSON.parse(await readFile(inputPath, 'utf8'));
if (!/^[a-z0-9][a-z0-9-]*$/u.test(input.directory ?? '')) throw new Error('Expected a run directory name');
const vite = await createServer({ appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false } });
try {
  const { buildRouterChart } = await vite.ssrLoadModule('/src/lib/routerFacts/chart.ts');
  const { KOREA_LOCATIONS } = await vite.ssrLoadModule('/src/lib/koreaLocationSearch.ts');
  const { calculateTenGod } = await vite.ssrLoadModule('/src/lib/dayRelationships.ts');
  const { HIDDEN_STEM_ROLE_TABLE } = await vite.ssrLoadModule('/src/lib/hiddenStemRoleTable.ts');
  const { calculateTwelveStage } = await vite.ssrLoadModule('/src/lib/twelveStages.ts');
  const birthplace = KOREA_LOCATIONS.find(({ code }) => code === input.locationCode);
  const birth = { date: input.date, time: { known: true, value: { hour: input.hour, minute: input.minute } },
    gender: input.gender, timeCorrectionMode: 'longitude', birthplace };
  const referenceTime = referenceArgument === 'now' ? new Date().toISOString() : referenceArgument;
  const chart = buildRouterChart(birth, referenceTime);
  const dayMaster = chart.calendar.day.value.stem;
  if (input.expectedDay && chart.calendar.day.value.ganZhi !== input.expectedDay) throw new Error('Unexpected day pillar');
  const describe = (pillar) => ({
    pillar, stemTenGod: calculateTenGod(dayMaster, pillar[0]),
    hiddenStems: HIDDEN_STEM_ROLE_TABLE[pillar[1]].map(({ stem, role }) =>
      ({ stem, role, tenGod: calculateTenGod(dayMaster, stem) })),
    dayMasterStage: calculateTwelveStage(dayMaster, pillar[1]),
  });
  const period = ({ pillar, from, to }) => ({ ...describe(pillar), from, to });
  if (chart.greatLuck.status !== 'available') throw new Error(JSON.stringify(chart.greatLuck));
  const cards = chart.greatLuck.cards;
  const currentIndex = cards.findIndex(({ startInstant, endInstant }) => startInstant <= chart.referenceTime && chart.referenceTime < endInstant);
  if (currentIndex < 0 || !cards[currentIndex + 1]) throw new Error('Current or next great luck unavailable');
  const current = (scope) => chart.current.find((item) => item.scope === scope).period;
  const nextYear = chart.next.find(({ scope }) => scope === 'yearlyLuck').period;
  const customer = {
    locale: 'ko', displayName: input.displayName, gender: birth.gender, dayMaster,
    referenceTime: chart.referenceTime, timezone: chart.timezone,
    natal: Object.fromEntries(['year', 'month', 'day', 'time'].map((position) =>
      [position, describe(chart.calendar[position].value.ganZhi)])),
    greatLuck: { direction: chart.greatLuck.direction, currentStart: cards[currentIndex].startInstant,
      periods: cards.slice(0, currentIndex + 2).map(({ pillar, startInstant, endInstant }) =>
        period({ pillar, from: startInstant, to: endInstant })) },
    yearly: { current: period(current('yearlyLuck')), next: period(nextYear) },
    monthly: period(current('monthlyLuck')), daily: period(current('dailyLuck')),
  };
  const template = await loadCurrentBRequest();
  template.input.find(({ role }) => role === 'user').content = JSON.stringify(customer);
  const directory = new URL(input.directory + '/', import.meta.url);
  await mkdir(directory, { recursive: true });
  const calculation = { birth, timePolicy: chart.timePolicy, uncertainties: chart.uncertainties, customer };
  for (const [name, data] of [['B-request.template.json', template], ['calculation.private.json', calculation]]) {
    await writeFile(new URL(name, directory), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify({ referenceTime, timePolicy: chart.timePolicy,
    natal: Object.values(customer.natal).map(({ pillar }) => pillar),
    currentGreat: cards[currentIndex], nextGreat: cards[currentIndex + 1],
    annual: customer.yearly.current.pillar, monthly: customer.monthly.pillar, daily: customer.daily.pillar }));
} finally {
  await vite.close();
}
