import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const dir = 'docs/roadmap';
const packages = readdirSync(dir).filter(n => /^P\d+.*\.md$/.test(n)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
const rows = packages.map(name => {
  const file = dir + '/' + name;
  const body = readFileSync(file, 'utf8');
  const tasks = [...body.matchAll(/^- \[([ x])\]/gmi)];
  const done = tasks.filter(m => m[1].toLowerCase() === 'x').length;
  return '- [' + body.split(/\r?\n/)[0].slice(2) + '](' + file + ') — ' + done + '/' + tasks.length;
});
const output = ['# Roadmap Brum','','Ubah checklist di docs/roadmap lalu jalankan `npm run roadmap:sync`.','',...rows,''].join('\n');
if (process.argv.includes('--sync')) writeFileSync('ROADMAP.md', output);
else console.log(output);

