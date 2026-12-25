/**
 * Where one attempt's time goes (Assignment 010D). Pure arithmetic on marks
 * the bench takes at the harness's and the attempt journal's own step
 * boundaries. No thresholds: the figures are evidence, never a pass or fail.
 *
 *   checks       runAttempt() called -> admission starts (guards, launcher hash)
 *   admission    the work root is proven OK (step 4c)
 *   preparation  reservation -> dispatch (folders, contract C, journal)
 *   execution    dispatch -> the provider's exit was reported (includes the
 *                launcher's and the provider's own start)
 *   settlement   exit -> processes proven ended and the attempt closed
 *   inventory    folder proven unchanged, then every entry read
 *   cleanup      proven again, then removed object by object
 *   release      final verdict and eligibility made durable -> result returned
 */
export const PHASES = ['checks', 'admission', 'preparation', 'execution', 'settlement', 'inventory', 'cleanup', 'release'] as const;
export type Phase = (typeof PHASES)[number];

export type Mark = 'called' | 'admit' | 'admitted' | 'dispatched' | 'exited' | 'settled' | 'finish' | 'inventoried' | 'removed' | 'returned';
export type Marks = Partial<Record<Mark, number>>;

export interface ProbeRun {
  at: number;
  ms: number;
}

export interface Sample {
  phases: Record<Phase, number>;
  total: number;
  /** Everything except execution: what isolation and containment add around the provider. */
  overhead: number;
  probes: number;
  probeMs: number;
}

/** null when the attempt did not pass through every boundary (then it is not a timing sample). */
export function sampleOf(m: Marks, probes: readonly ProbeRun[]): Sample | null {
  const { called, admit, admitted, dispatched, exited, settled, finish, inventoried, removed, returned } = m;
  if (called === undefined || admit === undefined || admitted === undefined || dispatched === undefined || exited === undefined || settled === undefined || finish === undefined || inventoried === undefined || removed === undefined || returned === undefined) return null;
  const phases = { checks: admit - called, admission: admitted - admit, preparation: dispatched - admitted, execution: exited - dispatched, settlement: settled - exited, inventory: inventoried - finish, cleanup: removed - inventoried, release: returned - removed };
  // `settled` to `finish` is the suite's own observation work and is not counted.
  const total = PHASES.reduce((s, p) => s + phases[p], 0);
  return { phases, total, overhead: total - phases.execution, probes: probes.length, probeMs: probes.reduce((s, p) => s + p.ms, 0) };
}

export interface Spread {
  /** The middle value (the lower one of two). */
  typical: number;
  worst: number;
  best: number;
}

export function spread(values: readonly number[]): Spread | null {
  if (values.length === 0) return null;
  const v = [...values].sort((a, b) => a - b);
  const r = (x: number): number => Math.round(x);
  return { typical: r(v[Math.floor((v.length - 1) / 2)]!), worst: r(v.at(-1)!), best: r(v[0]!) };
}

export interface TimingReport {
  samples: number;
  phases: Record<Phase, Spread>;
  total: Spread;
  overhead: Spread;
  /** Probe runs (one PowerShell process each) per attempt. */
  probesPerAttempt: Spread;
  /** One probe run. */
  probe: Spread;
  /** Share of the typical overhead spent waiting for probes, in percent. */
  probeShare: number;
}

export function timingReport(samples: readonly Sample[], probes: readonly ProbeRun[]): TimingReport | null {
  if (samples.length === 0 || probes.length === 0) return null;
  const of = (f: (s: Sample) => number): Spread => spread(samples.map(f))!;
  const sum = (f: (s: Sample) => number): number => samples.reduce((t, s) => t + f(s), 0);
  return {
    samples: samples.length,
    phases: Object.fromEntries(PHASES.map((p) => [p, of((s) => s.phases[p])])) as Record<Phase, Spread>,
    total: of((s) => s.total),
    overhead: of((s) => s.overhead),
    probesPerAttempt: of((s) => s.probes),
    probe: spread(probes.map((p) => p.ms))!,
    probeShare: Math.round((100 * sum((s) => s.probeMs)) / Math.max(1, sum((s) => s.overhead))),
  };
}
