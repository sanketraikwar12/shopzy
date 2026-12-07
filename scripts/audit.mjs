#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { evaluateAudit } from './audit-report.mjs';

const level = process.argv.find((arg) => arg.startsWith('--level='))?.slice(8) ?? 'low';
const production = process.argv.includes('--production');

try {
  const args = ['audit', '--json', ...(production ? ['--omit=dev'] : [])];
  let output;
  try {
    output = execFileSync('npm', args, { encoding: 'utf8', shell: process.platform === 'win32', timeout: 120_000 });
  } catch (error) {
    // Registry errors can also use stdout; validate the result before passing.
    if (!error.stdout) throw error;
    output = error.stdout;
  }
  const { blocking, total } = evaluateAudit(JSON.parse(output), level);
  console.log(`${production ? 'Production' : 'All'} dependencies: ${total} reported findings; ${blocking.length} at or above ${level}.`);
  for (const finding of blocking) console.error(`  [${finding.severity}] ${finding.name}: ${finding.range}`);
  process.exitCode = blocking.length ? 1 : 0;
} catch (error) {
  console.error(`Dependency audit could not be verified: ${error.message}`);
  process.exitCode = 1;
}
