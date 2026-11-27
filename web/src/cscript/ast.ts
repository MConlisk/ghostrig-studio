/**
 * CScript syntax tree.
 *
 * Doc 7 §2 fixes the module header (`module Name;` must match the filename) and
 * the kind attributes (`@App`, `@Driver`, `@Page`, `@Test`). §7 fixes the shape
 * of declarations: C#-family, statically typed, `var` allowed, public by
 * default, 64-bit wrapping `int`, string and `bool` as primitives.
 *
 * This tree covers the subset the shipped Act I drivers use, plus the
 * declarations the kernel and the standard library will need in phase 2. It is
 * deliberately a plain data structure: the parser produces it, the interpreter
 * walks it, and the IDE will read line/column straight off it for diagnostics.
 */

export interface Span {
  line: number;
  column: number;
}

/** A type reference. `Packet[]` is `{ name: 'Packet', array: true }`. */
export interface TypeRef {
  name: string;
  array: boolean;
}

export type Expr =
  | { kind: 'int'; value: number; span: Span }
  | { kind: 'bool'; value: boolean; span: Span }
  | { kind: 'string'; value: string; span: Span }
  | { kind: 'null'; span: Span }
  | { kind: 'ident'; name: string; span: Span }
  | { kind: 'member'; target: Expr; name: string; span: Span }
  | { kind: 'index'; target: Expr; index: Expr; span: Span }
  | { kind: 'call'; callee: Expr; args: Expr[]; span: Span }
  | { kind: 'newArray'; element: TypeRef; size: Expr; span: Span }
  | { kind: 'unary'; op: '!' | '-'; operand: Expr; span: Span }
  | { kind: 'binary'; op: string; left: Expr; right: Expr; span: Span }
  | { kind: 'incdec'; op: '++' | '--'; target: Expr; prefix: boolean; span: Span }
  | {
      kind: 'assign';
      op: '=' | '+=' | '-=';
      target: Expr;
      value: Expr;
      span: Span;
    };

export type Stmt =
  | {
      kind: 'var';
      name: string;
      type: TypeRef | null;
      init: Expr | null;
      isConst: boolean;
      span: Span;
    }
  | { kind: 'expr'; expr: Expr; span: Span }
  | { kind: 'if'; cond: Expr; then: Stmt[]; otherwise: Stmt[] | null; span: Span }
  | { kind: 'while'; cond: Expr; body: Stmt[]; span: Span }
  | {
      kind: 'for';
      init: Stmt | null;
      cond: Expr | null;
      step: Stmt | null;
      body: Stmt[];
      span: Span;
    }
  | { kind: 'return'; value: Expr | null; span: Span }
  | { kind: 'block'; body: Stmt[]; span: Span }
  | { kind: 'empty'; span: Span };

export interface Attribute {
  name: string;
  args: Expr[];
  span: Span;
}

export interface Param {
  name: string;
  type: TypeRef;
  span: Span;
}

export interface FunctionDecl {
  kind: 'function';
  name: string;
  returnType: TypeRef;
  params: Param[];
  body: Stmt[];
  attributes: Attribute[];
  isPublic: boolean;
  span: Span;
}

export interface FieldDecl {
  kind: 'field';
  name: string;
  /** `null` when declared with `var` and inferred from the initialiser. */
  type: TypeRef | null;
  init: Expr | null;
  attributes: Attribute[];
  isConst: boolean;
  isPublic: boolean;
  span: Span;
}

export interface ModuleDecl {
  name: string;
  attributes: Attribute[];
  fields: FieldDecl[];
  functions: FunctionDecl[];
  file: string;
  source: string;
}

export type Severity = 'error' | 'warning' | 'info';

/**
 * Doc 7 §14.1 defines the compiler's own diagnostic series, `CSC####`. These are
 * the codes this front end can raise so far; the numbering is ours until the
 * specification fixes the exact table, so each code is listed in one place here
 * and quoted in the message that raises it.
 */
export const DIAGNOSTIC = {
  /** Lexical error. */
  CSC0001: 'CSC0001',
  /** Syntax error. */
  CSC0100: 'CSC0100',
  /** `module Name;` does not match the filename. */
  CSC0200: 'CSC0200',
  /** A driver module declares no `@Driver` entry point. */
  CSC0201: 'CSC0201',
  /** `@Budget` attached to something that is not an entry point. */
  CSC0202: 'CSC0202',
  /** Unknown identifier at run time. */
  CSC0300: 'CSC0300',
  /** Type mismatch or unsupported operation at run time. */
  CSC0301: 'CSC0301',
  /** Entry point exceeded its step budget. */
  CSC0400: 'CSC0400',
  /** Driver tried to do something drivers may not do (await, block, I/O). */
  CSC0500: 'CSC0500',
} as const;

export interface Diagnostic {
  code: string;
  message: string;
  file: string;
  line: number;
  column: number;
  severity: Severity;
}
