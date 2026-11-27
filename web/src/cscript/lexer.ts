/**
 * CScript tokenizer.
 *
 * Line and column are 1-based and every token carries its own, because Doc 7
 * §14.1 wants diagnostics the IDE can put a squiggle under and the board can
 * map to a pad. Comments are dropped here, so the parser never has to think
 * about them; blank lines and trailing commas are not significant.
 */

import type { Diagnostic, Span } from './ast.ts';
import { DIAGNOSTIC } from './ast.ts';

export type TokenKind = 'ident' | 'number' | 'string' | 'punct' | 'eof';

export interface Token {
  kind: TokenKind;
  text: string;
  span: Span;
}

export interface LexResult {
  tokens: Token[];
  diagnostics: Diagnostic[];
}

/** Longest first: `==` must win over `=`. */
const PUNCTUATION = [
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '++',
  '--',
  '+=',
  '-=',
  '*=',
  '/=',
  '=>',
  '->',
  '(',
  ')',
  '{',
  '}',
  '[',
  ']',
  ';',
  ',',
  '.',
  ':',
  '?',
  '+',
  '-',
  '*',
  '/',
  '%',
  '=',
  '<',
  '>',
  '!',
  '&',
  '|',
  '@',
];

const isDigit = (c: string) => c >= '0' && c <= '9';
const isIdentStart = (c: string) =>
  (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';
const isIdentPart = (c: string) => isIdentStart(c) || isDigit(c);

export function tokenize(source: string, file: string): LexResult {
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];

  let index = 0;
  let line = 1;
  let column = 1;

  const here = (): Span => ({ line, column });

  const advance = (count = 1) => {
    for (let i = 0; i < count; i += 1) {
      if (source[index] === '\n') {
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
      index += 1;
    }
  };

  while (index < source.length) {
    const c = source[index];

    // Whitespace.
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') {
      advance();
      continue;
    }

    // Comments: `//` to end of line, `/* … */` across lines.
    if (c === '/' && source[index + 1] === '/') {
      while (index < source.length && source[index] !== '\n') advance();
      continue;
    }
    if (c === '/' && source[index + 1] === '*') {
      const start = here();
      advance(2);
      let closed = false;
      while (index < source.length) {
        if (source[index] === '*' && source[index + 1] === '/') {
          advance(2);
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) {
        diagnostics.push({
          code: DIAGNOSTIC.CSC0001,
          message: 'Unterminated block comment.',
          file,
          line: start.line,
          column: start.column,
          severity: 'error',
        });
      }
      continue;
    }

    // Identifiers and keywords share a token kind; the parser decides which is which.
    if (isIdentStart(c)) {
      const start = here();
      let text = '';
      while (index < source.length && isIdentPart(source[index])) {
        text += source[index];
        advance();
      }
      tokens.push({ kind: 'ident', text, span: start });
      continue;
    }

    // Numbers: decimal only for now. Doc 7 §3 also allows `0x…`; no shipped
    // driver uses it, so it is left for the first module that needs it.
    if (isDigit(c)) {
      const start = here();
      let text = '';
      while (index < source.length && (isDigit(source[index]) || source[index] === '_')) {
        if (source[index] !== '_') text += source[index];
        advance();
      }
      if (source[index] === '.' && isDigit(source[index + 1])) {
        text += '.';
        advance();
        while (index < source.length && isDigit(source[index])) {
          text += source[index];
          advance();
        }
      }
      tokens.push({ kind: 'number', text, span: start });
      continue;
    }

    // Strings: double-quoted, with the usual escapes.
    if (c === '"') {
      const start = here();
      advance();
      let text = '';
      let closed = false;
      while (index < source.length) {
        const ch = source[index];
        if (ch === '"') {
          advance();
          closed = true;
          break;
        }
        if (ch === '\n') break;
        if (ch === '\\') {
          const nextChar = source[index + 1];
          const escapes: Record<string, string> = {
            n: '\n',
            t: '\t',
            r: '\r',
            '"': '"',
            '\\': '\\',
          };
          text += escapes[nextChar] ?? nextChar;
          advance(2);
          continue;
        }
        text += ch;
        advance();
      }
      if (!closed) {
        diagnostics.push({
          code: DIAGNOSTIC.CSC0001,
          message: 'Unterminated string literal.',
          file,
          line: start.line,
          column: start.column,
          severity: 'error',
        });
      }
      tokens.push({ kind: 'string', text, span: start });
      continue;
    }

    // Punctuation, longest match first.
    const matched = PUNCTUATION.find((p) => source.startsWith(p, index));
    if (matched) {
      tokens.push({ kind: 'punct', text: matched, span: here() });
      advance(matched.length);
      continue;
    }

    diagnostics.push({
      code: DIAGNOSTIC.CSC0001,
      message: `Unexpected character '${c}'.`,
      file,
      line,
      column,
      severity: 'error',
    });
    advance();
  }

  tokens.push({ kind: 'eof', text: '', span: here() });
  return { tokens, diagnostics };
}

/** True when the token is one of the reserved words the parser treats specially. */
export const KEYWORDS = new Set([
  'module',
  'public',
  'private',
  'internal',
  'const',
  'var',
  'new',
  'if',
  'else',
  'while',
  'for',
  'return',
  'true',
  'false',
  'null',
  'await',
  'async',
]);
