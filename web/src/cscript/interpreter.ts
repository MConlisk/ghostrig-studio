/**
 * CScript interpreter.
 *
 * Doc 7 §8.4 fixes the execution contract the game depends on: one step per
 * language operation, a per-entry-point budget (500,000 steps, or 2,000,000
 * with `@Budget`), and `cycles = steps × 1000 / ipc_milli`. This interpreter
 * counts steps the same way, so the numbers the profiler shows are the numbers
 * the runtime produced.
 *
 * It runs the module as written: no source rewriting, no peephole pass. The
 * hardware is a host object, so every `Hardware.*` call is a measured command
 * on the simulated bus rather than a stub. Drivers are synchronous by
 * construction — there is no `await` in the tree, so a driver cannot yield,
 * and the only thing it can do with time is structure commands.
 */

import type { Expr, FunctionDecl, ModuleDecl, Span, Stmt, TypeRef } from './ast.ts';
import { DIAGNOSTIC } from './ast.ts';
import {
  coerceToType,
  isArray,
  isHostCommand,
  isHostObject,
  makeArray,
  typeName,
  wrapInt,
  type Binding,
  type CsArray,
  type HostCommand,
  type Value,
} from './values.ts';

export class CscriptError extends Error {
  readonly code: string;
  readonly span: Span;

  constructor(code: string, message: string, span: Span) {
    super(message);
    this.name = 'CscriptError';
    this.code = code;
    this.span = span;
  }
}

class ReturnSignal {
  readonly value: Value;

  constructor(value: Value) {
    this.value = value;
  }
}

interface ScopeEntry {
  value: Value;
  isConst: boolean;
}

class Scope {
  readonly vars = new Map<string, ScopeEntry>();
  readonly parent: Scope | null;

  constructor(parent: Scope | null) {
    this.parent = parent;
  }

  declare(name: string, value: Value, isConst: boolean): void {
    this.vars.set(name, { value, isConst });
  }

  find(name: string): ScopeEntry | undefined {
    if (this.vars.has(name)) return this.vars.get(name);
    return this.parent?.find(name);
  }

  set(name: string, value: Value): boolean {
    const entry = this.find(name);
    if (!entry) return false;
    entry.value = value;
    return true;
  }
}

export interface HostGlobals {
  [name: string]: Binding;
}

export interface InterpreterOptions {
  /** Path the module came from, used in diagnostics. */
  file: string;
  /** Host objects exposed to every module: `Hardware`, `TransferMode`, … */
  host: HostGlobals;
  /** Doc 7's `ipc_milli`: cycles = steps × 1000 / ipc_milli. */
  ipcMilli?: number;
}

export interface InvocationResult {
  value: Value;
  steps: number;
  cycles: number;
}

const DEFAULT_ENTRY_BUDGET = 500_000;

export class Interpreter {
  readonly globals: Scope;
  readonly functions = new Map<string, FunctionDecl>();

  private steps = 0;
  /** The budget of the entry point currently running; nested calls share it. */
  private activeBudget = DEFAULT_ENTRY_BUDGET;
  private ipcMilli: number;
  readonly module: ModuleDecl;
  readonly options: InterpreterOptions;

  constructor(module: ModuleDecl, options: InterpreterOptions) {
    this.module = module;
    this.options = options;
    this.ipcMilli = options.ipcMilli ?? 1000;
    this.globals = new Scope(null);

    for (const [name, binding] of Object.entries(options.host)) {
      if (isHostCommand(binding)) continue;
      this.globals.declare(name, binding, true);
    }

    for (const fn of module.functions) {
      this.functions.set(fn.name, fn);
    }

    // Field initialisers run at install time. They are not part of any entry
    // point's budget: a module pays to be loaded, not to be called.
    for (const field of module.fields) {
      const value = field.init
        ? this.evalValue(field.init, this.globals)
        : defaultValue(field.type ?? { name: 'int', array: false });
      // `var cacheTag = new int[32]` has no declared type: its initialiser
      // decides, and coercing it to `int` would throw the array away.
      const stored = field.type ? this.coerce(value, field.type) : value;
      this.globals.declare(field.name, stored, field.isConst);
    }
    this.steps = 0;
  }

  /** Names of fields marked `@Persist` — these survive a hot-swap. */
  get persistFields(): string[] {
    return this.module.fields
      .filter((field) => field.attributes.some((a) => a.name === 'Persist'))
      .map((field) => field.name);
  }

  snapshotPersisted(): Map<string, Value> {
    const snapshot = new Map<string, Value>();
    for (const name of this.persistFields) {
      const entry = this.globals.find(name);
      if (entry) snapshot.set(name, entry.value);
    }
    return snapshot;
  }

  applyPersisted(snapshot: Map<string, Value>): void {
    for (const name of this.persistFields) {
      const value = snapshot.get(name);
      if (value !== undefined) this.globals.set(name, value);
    }
  }

  /** Step budget for an entry point, from `@Budget(n)` or the 500,000 default. */
  budgetFor(functionName: string): number {
    const fn = this.functions.get(functionName);
    if (!fn) return DEFAULT_ENTRY_BUDGET;
    const attribute = fn.attributes.find((a) => a.name === 'Budget');
    const argument = attribute?.args[0];
    if (argument && argument.kind === 'int') return argument.value;
    return DEFAULT_ENTRY_BUDGET;
  }

  entryPoints(): FunctionDecl[] {
    return this.module.functions.filter((fn) => fn.isPublic);
  }

  invoke(functionName: string, args: Value[]): InvocationResult {
    const fn = this.functions.get(functionName);
    if (!fn) {
      throw new CscriptError(
        DIAGNOSTIC.CSC0300,
        `Module '${this.module.name}' has no function '${functionName}'.`,
        { line: 1, column: 1 },
      );
    }

    this.steps = 0;
    this.activeBudget = this.budgetFor(functionName);
    const value = this.callUserFunction(fn, args);

    return {
      value,
      steps: this.steps,
      cycles: Math.trunc((this.steps * 1000) / this.ipcMilli),
    };
  }

  private callUserFunction(fn: FunctionDecl, args: Value[]): Value {
    const scope = new Scope(this.globals);

    fn.params.forEach((param, index) => {
      const supplied = args[index] ?? defaultValue(param.type);
      scope.declare(param.name, this.coerce(supplied, param.type), false);
    });

    try {
      this.execBlock(fn.body, scope);
    } catch (signal) {
      if (signal instanceof ReturnSignal) return signal.value;
      throw signal;
    }

    return null;
  }

  private step(span: Span): void {
    this.steps += 1;
    if (this.steps > this.activeBudget) {
      throw new CscriptError(
        DIAGNOSTIC.CSC0400,
        `Entry point exceeded its budget of ${this.activeBudget.toLocaleString('en-US')} steps.`,
        span,
      );
    }
  }

  private execBlock(body: Stmt[], scope: Scope): void {
    for (const statement of body) {
      this.exec(statement, scope);
    }
  }

  private exec(statement: Stmt, scope: Scope): void {
    this.step(statement.span);

    switch (statement.kind) {
      case 'empty':
        return;

      case 'block':
        this.execBlock(statement.body, new Scope(scope));
        return;

      case 'var': {
        const declaredType: TypeRef = statement.type ?? { name: 'int', array: false };
        const value = statement.init
          ? this.coerce(this.evalValue(statement.init, scope), declaredType)
          : defaultValue(declaredType);
        scope.declare(statement.name, value, statement.isConst);
        return;
      }

      case 'expr':
        this.evalExpr(statement.expr, scope);
        return;

      case 'if': {
        const condition = this.truthy(this.evalValue(statement.cond, scope));
        if (condition) this.execBlock(statement.then, new Scope(scope));
        else if (statement.otherwise) this.execBlock(statement.otherwise, new Scope(scope));
        return;
      }

      case 'while': {
        while (this.truthy(this.evalValue(statement.cond, scope))) {
          this.step(statement.span);
          this.execBlock(statement.body, new Scope(scope));
        }
        return;
      }

      case 'for': {
        const loopScope = new Scope(scope);
        if (statement.init) this.exec(statement.init, loopScope);
        while (statement.cond === null || this.truthy(this.evalValue(statement.cond, loopScope))) {
          this.step(statement.span);
          this.execBlock(statement.body, new Scope(loopScope));
          if (statement.step) this.exec(statement.step, loopScope);
        }
        return;
      }

      case 'return': {
        const value = statement.value ? this.evalValue(statement.value, scope) : null;
        throw new ReturnSignal(value);
      }

      default: {
        const unreachable: never = statement;
        throw new Error(`Unhandled statement ${JSON.stringify(unreachable)}`);
      }
    }
  }

  private evalExpr(expression: Expr, scope: Scope): Binding {
    this.step(expression.span);

    switch (expression.kind) {
      case 'int':
        return wrapInt(expression.value);

      case 'bool':
      case 'string':
        return expression.value;

      case 'null':
        return null;

      case 'ident': {
        const entry = scope.find(expression.name);
        if (!entry) {
          throw new CscriptError(
            DIAGNOSTIC.CSC0300,
            `Unknown name '${expression.name}'.`,
            expression.span,
          );
        }
        return entry.value;
      }

      case 'member': {
        const target = this.asValue(this.evalExpr(expression.target, scope));

        if (isArray(target)) {
          if (expression.name === 'Length') return target.items.length;
          throw new CscriptError(
            DIAGNOSTIC.CSC0301,
            `'${typeName(target.elementType)}[]' has no member '${expression.name}'.`,
            expression.span,
          );
        }

        if (isHostObject(target)) {
          const binding = target.get(expression.name);
          if (binding === undefined) {
            throw new CscriptError(
              DIAGNOSTIC.CSC0300,
              `'${target.label}' has no member '${expression.name}'.`,
              expression.span,
            );
          }
          return binding;
        }

        if (typeof target === 'string' && expression.name === 'Length') {
          return target.length;
        }

        throw new CscriptError(
          DIAGNOSTIC.CSC0301,
          `Cannot read member '${expression.name}' of a non-object value.`,
          expression.span,
        );
      }

      case 'index': {
        const target = this.asValue(this.evalExpr(expression.target, scope));
        const index = Number(this.asValue(this.evalExpr(expression.index, scope)));

        if (!isArray(target)) {
          throw new CscriptError(
            DIAGNOSTIC.CSC0301,
            'Indexing is only defined on arrays.',
            expression.span,
          );
        }
        if (!Number.isFinite(index) || index < 0 || index >= target.items.length) {
          throw new CscriptError(
            DIAGNOSTIC.CSC0301,
            `Index ${index} is outside the array (length ${target.items.length}).`,
            expression.span,
          );
        }
        return target.items[Math.trunc(index)];
      }

      case 'call':
        return this.evalCall(expression, scope);

      case 'newArray': {
        const size = Number(this.evalValue(expression.size, scope));
        return makeArray(expression.element, size);
      }

      case 'unary': {
        const operand = this.evalValue(expression.operand, scope);
        if (expression.op === '!') return !this.truthy(operand);
        return wrapInt(-toNumber(operand));
      }

      case 'incdec': {
        const current = toNumber(this.evalValue(expression.target, scope));
        const next = wrapInt(expression.op === '++' ? current + 1 : current - 1);
        this.assignTo(expression.target, next, scope);
        return expression.prefix ? next : current;
      }

      case 'assign': {
        const value = this.evalValue(expression.value, scope);
        const assigned =
          expression.op === '='
            ? value
            : this.applyCompound(expression.op, this.evalValue(expression.target, scope), value, expression.span);
        this.assignTo(expression.target, assigned, scope);
        return assigned;
      }

      case 'binary':
        return this.evalBinary(expression, scope);

      default: {
        const unreachable: never = expression;
        throw new Error(`Unhandled expression ${JSON.stringify(unreachable)}`);
      }
    }
  }

  private evalCall(
    expression: Extract<Expr, { kind: 'call' }>,
    scope: Scope,
  ): Binding {
    // A call to a module function resolves statically, by name.
    if (expression.callee.kind === 'ident') {
      const fn = this.functions.get(expression.callee.name);
      if (fn) {
        const args = expression.args.map((arg) => this.evalValue(arg, scope));
        return this.callUserFunction(fn, args);
      }
    }

    const callee = this.evalExpr(expression.callee, scope);
    if (!isHostCommand(callee)) {
      throw new CscriptError(
        DIAGNOSTIC.CSC0301,
        'This expression is not callable.',
        expression.span,
      );
    }

    const args = expression.args.map((arg) => this.evalValue(arg, scope));
    return callee.invoke(args, expression.span);
  }

  private evalBinary(
    expression: Extract<Expr, { kind: 'binary' }>,
    scope: Scope,
  ): Value {
    if (expression.op === '&&') {
      const left = this.evalValue(expression.left, scope);
      if (!this.truthy(left)) return false;
      return this.truthy(this.evalValue(expression.right, scope));
    }
    if (expression.op === '||') {
      const left = this.evalValue(expression.left, scope);
      if (this.truthy(left)) return true;
      return this.truthy(this.evalValue(expression.right, scope));
    }

    const left = this.evalValue(expression.left, scope);
    const right = this.evalValue(expression.right, scope);

    switch (expression.op) {
      case '+':
        if (typeof left === 'string' || typeof right === 'string') {
          return String(left) + String(right);
        }
        return wrapInt(toNumber(left) + toNumber(right));
      case '-':
        return wrapInt(toNumber(left) - toNumber(right));
      case '*':
        return wrapInt(toNumber(left) * toNumber(right));
      case '/': {
        const divisor = toNumber(right);
        if (divisor === 0) {
          throw new CscriptError(DIAGNOSTIC.CSC0301, 'Division by zero.', expression.span);
        }
        return wrapInt(Math.trunc(toNumber(left) / divisor));
      }
      case '%': {
        const divisor = toNumber(right);
        if (divisor === 0) {
          throw new CscriptError(DIAGNOSTIC.CSC0301, 'Division by zero.', expression.span);
        }
        return wrapInt(toNumber(left) % divisor);
      }
      case '==':
        return this.equal(left, right);
      case '!=':
        return !this.equal(left, right);
      case '<':
        return compare(left, right, expression.span) < 0;
      case '>':
        return compare(left, right, expression.span) > 0;
      case '<=':
        return compare(left, right, expression.span) <= 0;
      case '>=':
        return compare(left, right, expression.span) >= 0;
      default:
        throw new CscriptError(
          DIAGNOSTIC.CSC0301,
          `Operator '${expression.op}' is not supported.`,
          expression.span,
        );
    }
  }

  private applyCompound(op: '+=' | '-=', left: Value, right: Value, span: Span): Value {
    if (op === '+=' && (typeof left === 'string' || typeof right === 'string')) {
      return String(left) + String(right);
    }
    const delta = toNumber(right);
    return wrapInt(op === '+=' ? toNumber(left) + delta : toNumber(left) - delta);
  }

  private assignTo(target: Expr, value: Value, scope: Scope): void {
    if (target.kind === 'ident') {
      const entry = scope.find(target.name);
      if (!entry) {
        throw new CscriptError(
          DIAGNOSTIC.CSC0300,
          `Unknown name '${target.name}'.`,
          target.span,
        );
      }
      if (entry.isConst) {
        throw new CscriptError(
          DIAGNOSTIC.CSC0301,
          `'${target.name}' is const and cannot be assigned.`,
          target.span,
        );
      }
      entry.value = value;
      return;
    }

    if (target.kind === 'index') {
      const array = this.asValue(this.evalExpr(target.target, scope));
      const index = Number(this.evalValue(target.index, scope));
      if (!isArray(array)) {
        throw new CscriptError(
          DIAGNOSTIC.CSC0301,
          'Only arrays can be assigned by index.',
          target.span,
        );
      }
      if (!Number.isFinite(index) || index < 0 || index >= array.items.length) {
        throw new CscriptError(
          DIAGNOSTIC.CSC0301,
          `Index ${index} is outside the array (length ${array.items.length}).`,
          target.span,
        );
      }
      array.items[Math.trunc(index)] = coerceToType(value, array.elementType);
      return;
    }

    throw new CscriptError(
      DIAGNOSTIC.CSC0301,
      'This expression cannot be assigned to.',
      target.span,
    );
  }

  private evalValue(expression: Expr, scope: Scope): Value {
    return this.asValue(this.evalExpr(expression, scope));
  }

  private asValue(binding: Binding): Value {
    if (isHostCommand(binding)) {
      throw new CscriptError(
        DIAGNOSTIC.CSC0301,
        `'${binding.name}' is a command and has to be called.`,
        { line: 1, column: 1 },
      );
    }
    return binding;
  }

  private coerce(value: Value, type: TypeRef): Value {
    if (type.array) {
      if (!isArray(value)) {
        // An uninitialised array parameter is an empty array of its type, not
        // an error: it keeps a driver callable while its data is not loaded.
        return makeArray({ name: type.name, array: false }, 0);
      }
      return value;
    }
    return coerceToType(value, type);
  }

  private truthy(value: Value): boolean {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    if (typeof value === 'string') return value.length > 0;
    return value !== null;
  }

  private equal(left: Value, right: Value): boolean {
    if (isArray(left) && isArray(right)) return left === right;
    if (isHostObject(left) && isHostObject(right)) return left === right;
    if (typeof left === 'number' && typeof right === 'number') return left === right;
    return left === right;
  }
}

function defaultValue(type: TypeRef): Value {
  if (type.array) return makeArray({ name: type.name, array: false }, 0);
  switch (type.name) {
    case 'int':
    case 'long':
    case 'byte':
      return 0;
    case 'float':
      return 0;
    case 'bool':
      return false;
    case 'string':
      return '';
    default:
      return null;
  }
}

function toNumber(value: Value): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null) return 0;
  if (isArray(value)) {
    throw new CscriptError(
      DIAGNOSTIC.CSC0301,
      'An array has no numeric value.',
      { line: 1, column: 1 },
    );
  }
  return 0;
}

function compare(left: Value, right: Value, span: Span): number {
  if (typeof left === 'number' && typeof right === 'number') {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  if (typeof left === 'string' && typeof right === 'string') {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  throw new CscriptError(
    DIAGNOSTIC.CSC0301,
    'Values of these types cannot be ordered.',
    span,
  );
}

export type { CsArray, HostCommand };
