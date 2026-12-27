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
const output = [
  '# Roadmap Brum', '',
  'Mulai dari [progres dan tugas berikutnya](PROGRESS.md) · [Panduan pengembang](docs/PANDUAN-DEVELOPER.md) · [Aturan kerja](AGENTS.md)', '',
  '## Paket kerja', '',
  'Angka menunjukkan tugas selesai dibanding total tugas. Nomor paket mengelompokkan pekerjaan. Urutan pengerjaan mengikuti prasyarat di tiap paket.', '',
  ...rows, '',
  '## Memperbarui status', '',
  'Ubah checklist di `docs/roadmap`, jalankan `pnpm roadmap:sync`, lalu periksa `pnpm roadmap`. Berkas ini dibuat otomatis. Catat bukti pengujian dan hambatan di [progres](PROGRESS.md).', '',
].join('\n');
if (process.argv.includes('--sync')) writeFileSync('ROADMAP.md', output);
else console.log(output);
