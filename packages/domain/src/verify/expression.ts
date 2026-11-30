import { add, div, fromDecimalString, mul, neg, rational, sub } from "../rational";
import type { Rational } from "../types";

type Token =
  | { readonly type: "num"; readonly value: Rational }
  | { readonly type: "op"; readonly op: "+" | "-" | "*" | "/" }
  | { readonly type: "lparen" }
  | { readonly type: "rparen" };

function parseNumberLiteral(raw: string): Rational | null {
  if (/^\d+$/.test(raw)) {
    if (raw.length > 12) return null;
    return rational(BigInt(raw), 1n);
  }
  if (/^\d+\.\d+$/.test(raw)) {
    const [intPart = "", fracPart = ""] = raw.split(".");
    if (intPart.length > 9 || fracPart.length > 6) return null;
    return fromDecimalString(raw);
  }
  return null;
}

function tokenizeArithmetic(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
      continue;
    }
    if (ch >= "0" && ch <= "9") {
      let j = i;
      let dots = 0;
      while (j < input.length) {
        const c = input[j]!;
        if (c >= "0" && c <= "9") {
          j += 1;
        } else if (c === "." && dots === 0) {
          dots += 1;
          j += 1;
        } else {
          break;
        }
      }
      const val = parseNumberLiteral(input.slice(i, j));
      if (!val) return null;
      tokens.push({ type: "num", value: val });
      i = j;
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/") {
      tokens.push({ type: "op", op: ch });
      i += 1;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i += 1;
      continue;
    }
    return null;
  }
  return tokens;
}

/**
 * Pure BigInt Rational recursive-descent arithmetic evaluator (`digits, + - * / ( )` only).
 * Never uses `eval`, `Function`, or floating point. Returns `null` on invalid syntax or `/ 0`.
 */
export function evaluateArithmeticExpression(expr: string): Rational | null {
  const trimmed = expr.trim();
  if (!trimmed || trimmed.length > 200) return null;
  const tokens = tokenizeArithmetic(trimmed);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;

  function parseExpression(): Rational | null {
    let left = parseTerm();
    if (!left) return null;
    while (pos < tokens!.length) {
      const tok = tokens![pos];
      if (tok?.type === "op" && (tok.op === "+" || tok.op === "-")) {
        pos += 1;
        const right = parseTerm();
        if (!right) return null;
        left = tok.op === "+" ? add(left, right) : sub(left, right);
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): Rational | null {
    let left = parseUnary();
    if (!left) return null;
    while (pos < tokens!.length) {
      const tok = tokens![pos];
      if (tok?.type === "op" && (tok.op === "*" || tok.op === "/")) {
        pos += 1;
        const right = parseUnary();
        if (!right) return null;
        if (tok.op === "/") {
          if (right.n === 0n) return null;
          left = div(left, right);
        } else {
          left = mul(left, right);
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(): Rational | null {
    const tok = tokens![pos];
    if (tok?.type === "op" && tok.op === "+") {
      pos += 1;
      return parseUnary();
    }
    if (tok?.type === "op" && tok.op === "-") {
      pos += 1;
      const inner = parseUnary();
      return inner ? neg(inner) : null;
    }
    return parsePrimary();
  }

  function parsePrimary(): Rational | null {
    const tok = tokens![pos];
    if (!tok) return null;
    if (tok.type === "num") {
      pos += 1;
      return tok.value;
    }
    if (tok.type === "lparen") {
      pos += 1;
      const inner = parseExpression();
      if (!inner) return null;
      const close = tokens![pos];
      if (close?.type !== "rparen") return null;
      pos += 1;
      return inner;
    }
    return null;
  }

  const res = parseExpression();
  if (!res || pos !== tokens.length) return null;
  return res;
}
