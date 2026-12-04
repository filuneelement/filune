import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const [approvedPath, generatedPath] = process.argv.slice(2);
if (!approvedPath || !generatedPath || approvedPath === generatedPath) {
  throw new Error('Provide distinct approved and newly generated manuscript files');
}

const read = async (path) => (await readFile(path, 'utf8')).replace(/\r\n/g, '\n');
const [approved, generated] = await Promise.all([read(approvedPath), read(generatedPath)]);
const hash = (body) => createHash('sha256').update(body).digest('hex');
const exact = approved === generated;
const approvedLines = approved.split('\n');
const candidateLines = generated.split('\n');
const firstDifference = exact ? null : Array.from(
  { length: Math.max(approvedLines.length, candidateLines.length) },
  (_, index) => index,
).find(index => approvedLines[index] !== candidateLines[index]);

console.log(JSON.stringify({
  exact,
  firstDifferentLine: firstDifference === null ? null : firstDifference + 1,
  approvedHash: hash(approved),
  generatedHash: hash(generated),
}));
if (!exact) process.exitCode = 1;
