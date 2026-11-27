/**
 * CScript runtime values.
 *
 * The specification makes `int` 64-bit and wrapping, `float` binary64, `byte`
 * unsigned 8-bit. JS numbers are binary64, so an `int` is stored as a number
 * that has been put through `wrapInt` at every point it is written: ring,
 * compound assignment, increment, array element. Reading never needs to wrap
 * because only wrapped values are ever stored.
 *
 * `CsArray` is a module-level array value (`new int[32]`). Host objects are the
 * bridge to the rig: `Hardware` and `TransferMode` are host objects, and any
 * member that is a function is a host command the device measures.
 */

import type { Span, TypeRef } from './ast.ts';

export interface CsArray {
  kind: 'array';
  elementType: TypeRef;
  items: Value[];
}

export interface HostObject {
  kind: 'hostObject';
  label: string;
  get(name: string): Binding | undefined;
  /** Names the object exposes, for diagnostics and the inspector. */
  names?(): string[];
}

export interface HostCommand {
  kind: 'command';
  name: string;
  /** `span` is the call site, so a bad argument can point at the right line. */
  invoke(args: Value[], span?: Span): Value;
}

export type Binding = Value | HostCommand;
export type Value = number | boolean | string | null | CsArray | HostObject;

/** Two's-complement wrap to signed 64 bits, as Doc 7 §3 requires. */
export function wrapInt(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const truncated = Math.trunc(value);
  if (truncated >= Number.MIN_SAFE_INTEGER && truncated <= Number.MAX_SAFE_INTEGER) {
    // Fast path: the value already fits a double exactly and cannot have
    // overflowed, so no BigInt round trip is needed.
    if (truncated > -9223372036854775808 && truncated < 9223372036854775807) {
      return truncated;
    }
  }
  return Number(BigInt.asIntN(64, BigInt(truncated)));
}

export function isArray(value: Value): value is CsArray {
  return typeof value === 'object' && value !== null && (value as CsArray).kind === 'array';
}

export function isHostObject(value: Value): value is HostObject {
  return typeof value === 'object' && value !== null && (value as HostObject).kind === 'hostObject';
}

export function isHostCommand(value: Binding | undefined): value is HostCommand {
  return typeof value === 'object' && value !== null && (value as HostCommand).kind === 'command';
}

export function makeArray(elementType: TypeRef, length: number): CsArray {
  const size = Math.max(0, Math.trunc(length));
  return {
    kind: 'array',
    elementType,
    items: new Array<Value>(size).fill(elementType.name === 'int' ? 0 : 0),
  };
}

/** Coerce a stored value into the declared element type of the array. */
export function coerceToType(value: Value, type: TypeRef): Value {
  if (type.array) return value;
  switch (type.name) {
    case 'int':
    case 'long':
      return typeof value === 'number' ? wrapInt(value) : 0;
    case 'byte':
      return typeof value === 'number' ? wrapInt(value) & 0xff : 0;
    case 'float':
      return typeof value === 'number' ? value : 0;
    case 'bool':
      return Boolean(value);
    case 'string':
      return typeof value === 'string' ? value : String(value);
    default:
      return value;
  }
}

export function typeName(type: TypeRef): string {
  return type.array ? `${type.name}[]` : type.name;
}
