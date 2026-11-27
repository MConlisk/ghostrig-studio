export type Signal =
  | 'execution'
  | 'void'
  | 'integer'
  | 'float'
  | 'boolean'
  | 'string'
  | 'object'
  | 'array'
  | 'task';

export type Severity = 'error' | 'warning' | 'info';

export interface Pin {
  id: string;
  name: string;
  direction: 'in' | 'out';
  signal: Signal;
  typeName: string;
  memberKind: string;
  line: number;
  referenced: boolean;
}

export interface Trace {
  id: string;
  fromPin: string;
  toPin: string;
  signal: Signal;
  kind: string;
  label: string;
}

export interface Fault {
  severity: Severity;
  code: string;
  message: string;
  member?: string;
  file?: string;
  line: number;
}

export interface Metrics {
  steps: number;
  calls: number;
  branches: number;
}

export interface BoardSummary {
  id: string;
  name: string;
  namespace: string;
  project: string;
  kind: string;
  file: string;
  line: number;
  memberCount: number;
  faultCount: number;
  errorCount: number;
  summary: string;
}

export interface AtlasEdge {
  from: string;
  to: string;
  kind: string;
}

export interface Atlas {
  workspacePath: string;
  workspaceName: string;
  loadedFrom: string;
  projects: string[];
  types: BoardSummary[];
  edges: AtlasEdge[];
  faults: Fault[];
  metrics: Metrics;
  loadMilliseconds: number;
}

export interface Board {
  id: string;
  name: string;
  namespace: string;
  project: string;
  kind: string;
  file: string;
  line: number;
  summary: string;
  pins: Pin[];
  traces: Trace[];
  faults: Fault[];
  metrics: Metrics;
}

export interface NetlistEdge {
  target: string;
  label: string;
}

export interface NetlistNode {
  id: string;
  index: number;
  kind: string;
  region: string;
  line: number;
  steps: number;
  calls: number;
  operations: string[];
  outgoing: NetlistEdge[];
  branch?: string;
  isEntry: boolean;
  isExit: boolean;
}

export interface Netlist {
  memberId: string;
  typeId: string;
  typeName: string;
  name: string;
  signature: string;
  returnType: string;
  line: number;
  file: string;
  nodes: NetlistNode[];
  metrics: Metrics;
  faults: Fault[];
  note: string;
}

export interface SourceDoc {
  file: string;
  line: number;
  lines: string[];
  highlightStart: number;
  highlightEnd: number;
}

export interface BuildResult {
  success: boolean;
  exitCode: number;
  project: string;
  output: string[];
  milliseconds: number;
}
