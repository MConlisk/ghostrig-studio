/**
 * Compilation and installation: source text in, callable module out.
 *
 * Compiling is deliberately separate from running, because both the BIOS and
 * the IDE need the diagnostics without executing anything. Installing is where
 * the hot-swap rule from Doc 7 §8.7 lives: replacing a module carries `@Persist`
 * state across, so a storage driver that has filled its cache keeps the cache
 * when the player swaps in the fixed build.
 */

import type { Diagnostic, ModuleDecl } from './ast.ts';
import { DIAGNOSTIC } from './ast.ts';
import { parseModule } from './parser.ts';
import {
  Interpreter,
  type HostGlobals,
  type InvocationResult,
} from './interpreter.ts';
import type { Value } from './values.ts';

export interface CompiledModule {
  /** Module name when the header parsed, otherwise the filename stem. */
  name: string;
  module: ModuleDecl | null;
  diagnostics: Diagnostic[];
}

/** `/sys/drivers/net/NetCardDriver.drv` → `NetCardDriver`. */
export function moduleNameFromFile(file: string): string {
  const base = file.split(/[\\/]/).pop() ?? file;
  return base.replace(/\.[^.]+$/, '');
}

export function compileModule(source: string, file: string): CompiledModule {
  const expected = moduleNameFromFile(file);
  const parsed = parseModule(source, file);
  if (!parsed.module) {
    return { name: expected, module: null, diagnostics: parsed.diagnostics };
  }

  const diagnostics: Diagnostic[] = [...parsed.diagnostics];
  const module = parsed.module;

  if (module.name !== expected) {
    diagnostics.push({
      code: DIAGNOSTIC.CSC0200,
      message: `Module '${module.name}' does not match the file name '${expected}'.`,
      file,
      line: 1,
      column: 1,
      severity: 'error',
    });
  }

  if (file.endsWith('.drv') && !module.attributes.some((a) => a.name === 'Driver')) {
    diagnostics.push({
      code: DIAGNOSTIC.CSC0201,
      message: 'A .drv module must declare @Driver.',
      file,
      line: 1,
      column: 1,
      severity: 'error',
    });
  }

  for (const field of module.fields) {
    const budget = field.attributes.find((a) => a.name === 'Budget');
    if (budget) {
      diagnostics.push({
        code: DIAGNOSTIC.CSC0202,
        message: '@Budget applies to entry points, not fields.',
        file,
        line: budget.span.line,
        column: budget.span.column,
        severity: 'error',
      });
    }
  }

  if (module.attributes.some((a) => a.name === 'Driver') && module.functions.length === 0) {
    diagnostics.push({
      code: DIAGNOSTIC.CSC0201,
      message: 'A driver module must declare at least one entry point.',
      file,
      line: 1,
      column: 1,
      severity: 'error',
    });
  }

  return { name: module.name, module, diagnostics };
}

export interface Installation {
  name: string;
  module: ModuleDecl;
  diagnostics: Diagnostic[];
  entryPoints: string[];
}

export class ModuleHost {
  private readonly host: HostGlobals;
  private readonly ipcMilli: number;
  private readonly interpreters = new Map<string, Interpreter>();
  private readonly persisted = new Map<string, Map<string, Value>>();

  constructor(host: HostGlobals, ipcMilli = 1000) {
    this.host = host;
    this.ipcMilli = ipcMilli;
  }

  /** Install or hot-swap a module. Returns diagnostics; errors do not install. */
  install(source: string, file: string): Installation {
    const compiled = compileModule(source, file);
    const errors = compiled.diagnostics.filter((d) => d.severity === 'error');

    if (!compiled.module || errors.length > 0) {
      return {
        name: compiled.name,
        module: compiled.module ?? emptyModule(compiled.name, file, source),
        diagnostics: compiled.diagnostics,
        entryPoints: [],
      };
    }

    const previous = this.interpreters.get(compiled.name);
    const carried = previous ? previous.snapshotPersisted() : this.persisted.get(compiled.name);

    const interpreter = new Interpreter(compiled.module, {
      file,
      host: this.host,
      ipcMilli: this.ipcMilli,
    });

    if (carried && carried.size > 0) {
      interpreter.applyPersisted(carried);
      this.persisted.set(compiled.name, carried);
    }

    this.interpreters.set(compiled.name, interpreter);

    return {
      name: compiled.name,
      module: compiled.module,
      diagnostics: compiled.diagnostics,
      entryPoints: interpreter.entryPoints().map((fn) => fn.name),
    };
  }

  /** Snapshot `@Persist` state before a swap, so it can be re-applied by hand. */
  snapshot(name: string): Map<string, Value> {
    return this.interpreters.get(name)?.snapshotPersisted() ?? new Map();
  }

  has(name: string): boolean {
    return this.interpreters.has(name);
  }

  interpreter(name: string): Interpreter | undefined {
    return this.interpreters.get(name);
  }

  invoke(moduleName: string, functionName: string, args: Value[]): InvocationResult {
    const interpreter = this.interpreters.get(moduleName);
    if (!interpreter) {
      throw new Error(`Module '${moduleName}' is not installed.`);
    }
    return interpreter.invoke(functionName, args);
  }

  uninstall(name: string): void {
    const interpreter = this.interpreters.get(name);
    if (interpreter) this.persisted.set(name, interpreter.snapshotPersisted());
    this.interpreters.delete(name);
  }

  installedNames(): string[] {
    return [...this.interpreters.keys()].sort();
  }
}

function emptyModule(name: string, file: string, source: string): ModuleDecl {
  return {
    name,
    attributes: [],
    fields: [],
    functions: [],
    file,
    source,
  };
}
