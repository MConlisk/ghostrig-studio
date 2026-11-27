/**
 * CScript parser: tokens to `ModuleDecl`.
 *
 * One module per file, exactly as the specification says (`module Name;` must
 * match the filename, Doc 7 §2). The parser is hand-written and recursive
 * descent because the language is small and because every construct needs to
 * carry a line and column for the IDE's diagnostics.
 *
 * Errors are collected rather than thrown at the caller: `parseModule` returns
 * the module it managed to build plus the diagnostics found, so the IDE can
 * show a half-typed file without losing the tree.
 */

import type {
  Attribute,
  Diagnostic,
  Expr,
  FieldDecl,
  FunctionDecl,
  ModuleDecl,
  Param,
  Span,
  Stmt,
  TypeRef,
} from './ast.ts';
import { DIAGNOSTIC } from './ast.ts';
import { KEYWORDS, tokenize, type Token } from './lexer.ts';

export interface ParseResult {
  module: ModuleDecl | null;
  diagnostics: Diagnostic[];
}

class ParseError extends Error {
  readonly diagnostic: Diagnostic;

  constructor(diagnostic: Diagnostic) {
    super(diagnostic.message);
    this.name = 'ParseError';
    this.diagnostic = diagnostic;
  }
}

const BINARY_PRECEDENCE: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '<': 4,
  '>': 4,
  '<=': 4,
  '>=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
};

/** Type names the parser accepts in a declaration position. */
const PRIMITIVE_TYPES = new Set([
  'int',
  'float',
  'bool',
  'byte',
  'string',
  'void',
  'long',
]);

class Parser {
  private index = 0;
  private readonly tokens: Token[];
  private readonly file: string;
  private readonly source: string;

  constructor(tokens: Token[], file: string, source: string) {
    this.tokens = tokens;
    this.file = file;
    this.source = source;
  }

  private peek(offset = 0): Token {
    const at = Math.min(this.index + offset, this.tokens.length - 1);
    return this.tokens[at];
  }

  private at(text: string): boolean {
    return this.peek().text === text;
  }

  private atEnd(): boolean {
    return this.peek().kind === 'eof';
  }

  private advance(): Token {
    const token = this.peek();
    if (!this.atEnd()) this.index += 1;
    return token;
  }

  private expect(text: string): Token {
    if (!this.at(text)) {
      this.fail(`Expected '${text}' but found '${this.describe(this.peek())}'.`);
    }
    return this.advance();
  }

  private expectIdent(): Token {
    const token = this.peek();
    if (token.kind !== 'ident' || KEYWORDS.has(token.text)) {
      this.fail(`Expected a name but found '${this.describe(token)}'.`);
    }
    return this.advance();
  }

  private describe(token: Token): string {
    return token.kind === 'eof' ? 'end of file' : token.text;
  }

  private fail(message: string): never {
    const token = this.peek();
    throw new ParseError({
      code: DIAGNOSTIC.CSC0100,
      message,
      file: this.file,
      line: token.span.line,
      column: token.span.column,
      severity: 'error',
    });
  }

  parseModule(): ModuleDecl {
    const attributes = this.parseAttributes();

    const moduleToken = this.expect('module');
    const nameToken = this.expectIdent();
    this.expect(';');

    const fields: FieldDecl[] = [];
    const functions: FunctionDecl[] = [];

    while (!this.atEnd()) {
      const memberAttributes = this.parseAttributes();
      if (this.atEnd()) break;
      this.parseMember(memberAttributes, fields, functions);
    }

    return {
      name: nameToken.text,
      attributes,
      fields,
      functions,
      file: this.file,
      source: this.source,
    };
  }

  private parseMember(
    attributes: Attribute[],
    fields: FieldDecl[],
    functions: FunctionDecl[],
  ): void {
    const start = this.peek().span;

    let isPublic = true;
    let isConst = false;
    for (;;) {
      if (this.at('public')) {
        isPublic = true;
        this.advance();
      } else if (this.at('private') || this.at('internal')) {
        isPublic = false;
        this.advance();
      } else if (this.at('const')) {
        isConst = true;
        this.advance();
      } else {
        break;
      }
    }

    // `var name = …` — a field whose type is inferred from its initialiser.
    if (this.at('var')) {
      this.advance();
      const nameToken = this.expectIdent();
      this.expect('=');
      const init = this.parseExpression();
      this.expect(';');
      fields.push({
        kind: 'field',
        name: nameToken.text,
        type: null,
        init,
        attributes,
        isConst,
        isPublic,
        span: start,
      });
      return;
    }

    const type = this.parseType();
    const nameToken = this.expectIdent();

    if (this.at('(')) {
      const params = this.parseParams();
      const body = this.parseBlock();
      functions.push({
        kind: 'function',
        name: nameToken.text,
        returnType: type,
        params,
        body,
        attributes,
        isPublic,
        span: start,
      });
      return;
    }

    let init: Expr | null = null;
    if (this.at('=')) {
      this.advance();
      init = this.parseExpression();
    }
    this.expect(';');
    fields.push({
      kind: 'field',
      name: nameToken.text,
      type,
      init,
      attributes,
      isConst,
      isPublic,
      span: start,
    });
  }

  private parseAttributes(): Attribute[] {
    const attributes: Attribute[] = [];
    while (this.at('@')) {
      const span = this.peek().span;
      this.advance();
      const nameToken = this.expectIdent();
      const args: Expr[] = [];
      if (this.at('(')) {
        this.advance();
        while (!this.at(')')) {
          args.push(this.parseExpression());
          if (this.at(',')) this.advance();
          else break;
        }
        this.expect(')');
      }
      attributes.push({ name: nameToken.text, args, span });
    }
    return attributes;
  }

  private parseType(): TypeRef {
    const token = this.peek();

    if (token.kind !== 'ident') {
      this.fail(`Expected a type but found '${this.describe(token)}'.`);
    }
    if (!PRIMITIVE_TYPES.has(token.text) && KEYWORDS.has(token.text)) {
      this.fail(`'${token.text}' cannot be used as a type.`);
    }
    this.advance();

    let array = false;
    if (this.at('[')) {
      this.advance();
      this.expect(']');
      array = true;
    }

    return { name: token.text, array };
  }

  /** A bare type name, with no array suffix. Used by `new T[n]`. */
  private parseElementType(): TypeRef {
    const token = this.peek();
    if (token.kind !== 'ident') {
      this.fail(`Expected a type but found '${this.describe(token)}'.`);
    }
    if (!PRIMITIVE_TYPES.has(token.text) && KEYWORDS.has(token.text)) {
      this.fail(`'${token.text}' cannot be used as a type.`);
    }
    this.advance();
    return { name: token.text, array: false };
  }

  private parseParams(): Param[] {
    this.expect('(');
    const params: Param[] = [];
    while (!this.at(')')) {
      const span = this.peek().span;
      const type = this.parseType();
      const nameToken = this.expectIdent();
      params.push({ name: nameToken.text, type, span });
      if (this.at(',')) this.advance();
      else break;
    }
    this.expect(')');
    return params;
  }

  private parseBlock(): Stmt[] {
    const start = this.expect('{').span;
    void start;
    const body: Stmt[] = [];
    while (!this.at('}') && !this.atEnd()) {
      body.push(this.parseStatement());
    }
    this.expect('}');
    return body;
  }

  private parseStatement(): Stmt {
    const span = this.peek().span;

    if (this.at('{')) {
      return { kind: 'block', body: this.parseBlock(), span };
    }

    if (this.at('if')) {
      this.advance();
      this.expect('(');
      const cond = this.parseExpression();
      this.expect(')');
      const then = this.parseStatementBody();
      let otherwise: Stmt[] | null = null;
      if (this.at('else')) {
        this.advance();
        otherwise =
          this.at('if') ? [this.parseStatement()] : this.parseStatementBody();
      }
      return { kind: 'if', cond, then, otherwise, span };
    }

    if (this.at('while')) {
      this.advance();
      this.expect('(');
      const cond = this.parseExpression();
      this.expect(')');
      const body = this.parseStatementBody();
      return { kind: 'while', cond, body, span };
    }

    if (this.at('for')) {
      this.advance();
      this.expect('(');

      let init: Stmt | null = null;
      if (!this.at(';')) {
        if (this.at('var') || this.at('const')) {
          init = this.parseLocalDeclaration(false);
        } else {
          const exprSpan = this.peek().span;
          init = { kind: 'expr', expr: this.parseExpression(), span: exprSpan };
        }
      }
      this.expect(';');

      const cond = this.at(';') ? null : this.parseExpression();
      this.expect(';');

      let step: Stmt | null = null;
      if (!this.at(')')) {
        const stepSpan = this.peek().span;
        step = { kind: 'expr', expr: this.parseExpression(), span: stepSpan };
      }
      this.expect(')');

      const body = this.parseStatementBody();
      return { kind: 'for', init, cond, step, body, span };
    }

    if (this.at('return')) {
      this.advance();
      const value = this.at(';') ? null : this.parseExpression();
      this.expect(';');
      return { kind: 'return', value, span };
    }

    if (this.at('var') || this.at('const')) {
      return this.parseLocalDeclaration(true);
    }

    if (this.at(';')) {
      this.advance();
      return { kind: 'empty', span };
    }

    // Statement-level assignment or call.
    const expression = this.parseExpression();
    if (this.at('=') || this.at('+=') || this.at('-=')) {
      const op = this.advance().text as '=' | '+=' | '-=';
      const value = this.parseExpression();
      this.expect(';');
      return {
        kind: 'expr',
        expr: { kind: 'assign', op, target: expression, value, span },
        span,
      };
    }
    this.expect(';');
    return { kind: 'expr', expr: expression, span };
  }

  /** A statement body is either a block or one plain statement. */
  private parseStatementBody(): Stmt[] {
    return this.at('{') ? this.parseBlock() : [this.parseStatement()];
  }

  private parseLocalDeclaration(consumeSemicolon: boolean): Stmt {
    const span = this.peek().span;
    const isConst = this.at('const');
    if (isConst) this.advance();

    let type: TypeRef | null = null;
    let name: string;

    if (this.at('var')) {
      this.advance();
      name = this.expectIdent().text;
    } else {
      type = this.parseType();
      name = this.expectIdent().text;
    }

    let init: Expr | null = null;
    if (this.at('=')) {
      this.advance();
      init = this.parseExpression();
    }

    if (consumeSemicolon) this.expect(';');
    return { kind: 'var', name, type, init, isConst, span };
  }

  parseExpression(): Expr {
    return this.parseBinary(1);
  }

  private parseBinary(minPrecedence: number): Expr {
    let left = this.parseUnary();

    for (;;) {
      const token = this.peek();
      const precedence = BINARY_PRECEDENCE[token.text];
      if (precedence === undefined || precedence < minPrecedence) break;
      this.advance();
      const right = this.parseBinary(precedence + 1);
      left = {
        kind: 'binary',
        op: token.text,
        left,
        right,
        span: token.span,
      };
    }

    return left;
  }

  private parseUnary(): Expr {
    const token = this.peek();

    if (token.text === '!' || token.text === '-') {
      this.advance();
      return {
        kind: 'unary',
        op: token.text,
        operand: this.parseUnary(),
        span: token.span,
      };
    }

    if (token.text === '++' || token.text === '--') {
      this.advance();
      return {
        kind: 'incdec',
        op: token.text,
        target: this.parseUnary(),
        prefix: true,
        span: token.span,
      };
    }

    return this.parsePostfix();
  }

  private parsePostfix(): Expr {
    let expression = this.parsePrimary();

    for (;;) {
      if (this.at('.')) {
        const span = this.peek().span;
        this.advance();
        const name = this.expectIdent().text;
        expression = { kind: 'member', target: expression, name, span };
        continue;
      }
      if (this.at('[')) {
        const span = this.peek().span;
        this.advance();
        const index = this.parseExpression();
        this.expect(']');
        expression = { kind: 'index', target: expression, index, span };
        continue;
      }
      if (this.at('(')) {
        const span = this.peek().span;
        this.advance();
        const args: Expr[] = [];
        while (!this.at(')')) {
          args.push(this.parseExpression());
          if (this.at(',')) this.advance();
          else break;
        }
        this.expect(')');
        expression = { kind: 'call', callee: expression, args, span };
        continue;
      }
      if (this.at('++') || this.at('--')) {
        const token = this.advance();
        expression = {
          kind: 'incdec',
          op: token.text as '++' | '--',
          target: expression,
          prefix: false,
          span: token.span,
        };
        continue;
      }
      break;
    }

    return expression;
  }

  private parsePrimary(): Expr {
    const token = this.peek();

    if (token.kind === 'number') {
      this.advance();
      return { kind: 'int', value: Number(token.text), span: token.span };
    }

    if (token.kind === 'string') {
      this.advance();
      return { kind: 'string', value: token.text, span: token.span };
    }

    if (this.at('true') || this.at('false')) {
      this.advance();
      return { kind: 'bool', value: token.text === 'true', span: token.span };
    }

    if (this.at('null')) {
      this.advance();
      return { kind: 'null', span: token.span };
    }

    if (this.at('new')) {
      const span = this.peek().span;
      this.advance();
      // `new byte[512]` names the *element* type: the bracket that follows is
      // the size, not the array suffix, so it must not be consumed here.
      const element = this.parseElementType();
      this.expect('[');
      const size = this.parseExpression();
      this.expect(']');
      return { kind: 'newArray', element, size, span };
    }

    if (this.at('(')) {
      this.advance();
      const inner = this.parseExpression();
      this.expect(')');
      return inner;
    }

    if (token.kind === 'ident') {
      this.advance();
      return { kind: 'ident', name: token.text, span: token.span };
    }

    this.fail(`Expected an expression but found '${this.describe(token)}'.`);
  }
}

export function parseModule(source: string, file: string): ParseResult {
  const { tokens, diagnostics } = tokenize(source, file);
  if (diagnostics.length > 0) {
    return { module: null, diagnostics };
  }

  const parser = new Parser(tokens, file, source);
  try {
    return { module: parser.parseModule(), diagnostics: [] };
  } catch (error) {
    if (error instanceof ParseError) {
      return { module: null, diagnostics: [error.diagnostic] };
    }
    throw error;
  }
}

/** A span's 1-based line, used by every caller that reports a location. */
export function lineOf(span: Span): number {
  return span.line;
}
