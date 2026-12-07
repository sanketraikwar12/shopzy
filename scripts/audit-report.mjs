const ranks = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };

/** Fail closed on registry failures, invalid reports and unknown severity levels. */
export function evaluateAudit(report, level = 'high') {
  if (!Object.hasOwn(ranks, level)) throw new Error(`Invalid audit level: ${level}`);
  if (!report || report.error || report.auditReportVersion !== 2 ||
      !report.vulnerabilities || Array.isArray(report.vulnerabilities) ||
      !Number.isSafeInteger(report.metadata?.vulnerabilities?.total)) {
    throw new Error('npm did not return a complete vulnerability report');
  }
  const findings = Object.values(report.vulnerabilities);
  if (report.metadata.vulnerabilities.total !== findings.length) throw new Error('Inconsistent audit totals');
  for (const finding of findings) {
    if (!finding || !Object.hasOwn(ranks, finding.severity) || typeof finding.name !== 'string') {
      throw new Error('Invalid vulnerability entry');
    }
  }
  // Propagated findings count even when `via` holds only dependency names.
  return { blocking: findings.filter((finding) => ranks[finding.severity] >= ranks[level]), total: findings.length };
}
