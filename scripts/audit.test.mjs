import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateAudit } from './audit-report.mjs';

const report = (vulnerabilities) => ({ auditReportVersion: 2, vulnerabilities, metadata: { vulnerabilities: { total: Object.keys(vulnerabilities).length } } });

test('registry errors and incomplete output never count as a clean audit', () => {
  for (const value of [null, {}, { error: { code: 'ENOTFOUND' } }, { vulnerabilities: {} }]) assert.throws(() => evaluateAudit(value));
});
test('a complete empty report passes', () => {
  assert.deepEqual(evaluateAudit(report({})), { blocking: [], total: 0 });
});
test('transitive findings with string-only via entries still fail the gate', () => {
  const vuln = { name: 'parent', severity: 'high', range: '*', via: ['child'] };
  assert.deepEqual(evaluateAudit(report({ parent: vuln })).blocking, [vuln]);
});
test('strict production threshold includes low findings and rejects invalid levels', () => {
  const input = report({ tool: { name: 'tool', severity: 'low' } });
  assert.equal(evaluateAudit(input, 'high').blocking.length, 0);
  assert.equal(evaluateAudit(input, 'low').blocking.length, 1);
  assert.throws(() => evaluateAudit(input, 'unknown'));
});
test('inconsistent totals and unknown severities fail closed', () => {
  assert.throws(() => evaluateAudit({ ...report({}), metadata: { vulnerabilities: { total: 1 } } }));
  assert.throws(() => evaluateAudit(report({ tool: { name: 'tool', severity: 'unknown' } })));
});
