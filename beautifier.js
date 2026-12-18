/**
 * Luau / Lua Code Beautifier & Constant-Folding Deobfuscator
 * Supports:
 *  - Full Luau/Lua tokenization (comments, long strings, escapes, hex/bin/underscore numbers)
 *  - Decimal/hex/unicode string escape decoding ("\115\116\114" -> "string")
 *  - Arithmetic, comparison, boolean & string-concat constant folding
 *  - Bitwise / MBA constant folding (bit32 + auto-detected local band/bxor/lshift/rshift/floor)
 *  - Table bracket-to-dot simplification (env["string"] -> env.string)
 *  - Optional obfuscated identifier renaming (Il1lI1l1... -> v1, v2, ...)
 *  - Block-aware Luau formatter / pretty-printer
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LuauBeautifier = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KEYWORDS = new Set([
    'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for',
    'function', 'goto', 'if', 'in', 'local', 'nil', 'not', 'or',
    'repeat', 'return', 'then', 'true', 'until', 'while'
  ]);

  const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

  const MULTI_OPS = [
    '...', '..=', '//=', '+=', '-=', '*=', '/=', '%=', '^=',
    '==', '~=', '<=', '>=', '..', '//', '::', '->'
  ];

  // =========================================================================
  // 1. LEXER
  // =========================================================================
  function tokenize(src) {
    const tokens = [];
    const len = src.length;
    let i = 0;

    function matchLongBracket(pos) {
      if (src[pos] !== '[') return -1;
      let j = pos + 1;
      while (j < len && src[j] === '=') j++;
      if (j < len && src[j] === '[') return j - pos - 1;
      return -1;
    }

    function readLongString(pos, eqCount) {
      const start = pos;
      pos += eqCount + 2;
      const closeSeq = ']' + '='.repeat(eqCount) + ']';
      const endIdx = src.indexOf(closeSeq, pos);
      if (endIdx === -1) {
        return { raw: src.slice(start), next: len };
      }
      return { raw: src.slice(start, endIdx + closeSeq.length), next: endIdx + closeSeq.length };
    }

    while (i < len) {
      const ch = src[i];

      // Whitespace
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
        i++;
        continue;
      }

      // Comments
      if (ch === '-' && src[i + 1] === '-') {
        const eq = matchLongBracket(i + 2);
        if (eq >= 0) {
          const res = readLongString(i + 2, eq);
          tokens.push({ type: 'comment', value: '--' + res.raw, multiline: true });
          i = res.next;
        } else {
          let j = i + 2;
          while (j < len && src[j] !== '\n') j++;
          tokens.push({ type: 'comment', value: src.slice(i, j), multiline: false });
          i = j;
        }
        continue;
      }

      // Long strings [[ ... ]]
      if (ch === '[') {
        const eq = matchLongBracket(i);
        if (eq >= 0) {
          const res = readLongString(i, eq);
          tokens.push({ type: 'string', value: res.raw, long: true });
          i = res.next;
          continue;
        }
      }

      // Quoted strings "..." or '...' or Luau interpolated `...`
      if (ch === '"' || ch === "'" || ch === '`') {
        const quote = ch;
        let j = i + 1;
        while (j < len) {
          if (src[j] === '\\') {
            j += 2;
            continue;
          }
          if (src[j] === quote) {
            j++;
            break;
          }
          j++;
        }
        tokens.push({ type: 'string', value: src.slice(i, j), quote });
        i = j;
        continue;
      }

      // Numbers (decimal, hex, binary, float, exponent, underscores)
      if ((ch >= '0' && ch <= '9') || (ch === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
        let j = i;
        if (src[j] === '0' && (src[j + 1] === 'x' || src[j + 1] === 'X')) {
          j += 2;
          while (j < len && /[0-9a-fA-F_]/.test(src[j])) j++;
        } else if (src[j] === '0' && (src[j + 1] === 'b' || src[j + 1] === 'B')) {
          j += 2;
          while (j < len && /[01_]/.test(src[j])) j++;
        } else {
          while (j < len && /[0-9_]/.test(src[j])) j++;
          if (j < len && src[j] === '.' && src[j + 1] !== '.') {
            j++;
            while (j < len && /[0-9_]/.test(src[j])) j++;
          }
          if (j < len && (src[j] === 'e' || src[j] === 'E')) {
            j++;
            if (j < len && (src[j] === '+' || src[j] === '-')) j++;
            while (j < len && /[0-9_]/.test(src[j])) j++;
          }
        }
        tokens.push({ type: 'number', value: src.slice(i, j) });
        i = j;
        continue;
      }

      // Identifiers & Keywords
      if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
        let j = i + 1;
        while (j < len && /[A-Za-z0-9_]/.test(src[j])) j++;
        const word = src.slice(i, j);
        if (word === 'true' || word === 'false') {
          tokens.push({ type: 'boolean', value: word });
        } else if (word === 'nil') {
          tokens.push({ type: 'nil', value: word });
        } else if (KEYWORDS.has(word)) {
          tokens.push({ type: 'keyword', value: word });
        } else {
          tokens.push({ type: 'ident', value: word });
        }
        i = j;
        continue;
      }

      // Multi-char operators
      let matchedOp = null;
      for (let k = 0; k < MULTI_OPS.length; k++) {
        const op = MULTI_OPS[k];
        if (src.startsWith(op, i)) {
          matchedOp = op;
          break;
        }
      }
      if (matchedOp) {
        tokens.push({ type: 'op', value: matchedOp });
        i += matchedOp.length;
        continue;
      }

      // Single-char punctuation / operators
      tokens.push({ type: 'op', value: ch });
      i++;
    }

    return tokens;
  }

  // =========================================================================
  // 2. STRING ESCAPE DECODER
  // =========================================================================
  function parseLuaNumber(str) {
    const clean = str.replace(/_/g, '');
    if (/^0[xX]/.test(clean)) return parseInt(clean.slice(2), 16);
    if (/^0[bB]/.test(clean)) return parseInt(clean.slice(2), 2);
    return Number(clean);
  }

  function decodeLuaStringLiteral(raw) {
    if (raw.length < 2) return null;
    const quote = raw[0];
    if (quote !== '"' && quote !== "'") return null;
    const body = raw.slice(1, -1);
    const bytes = [];
    let hadEscape = false;

    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (c !== '\\') {
        bytes.push(body.charCodeAt(i));
        continue;
      }
      hadEscape = true;
      i++;
      if (i >= body.length) return null;
      const esc = body[i];
      if (esc >= '0' && esc <= '9') {
        let numStr = esc;
        if (i + 1 < body.length && body[i + 1] >= '0' && body[i + 1] <= '9') {
          numStr += body[++i];
          if (i + 1 < body.length && body[i + 1] >= '0' && body[i + 1] <= '9') {
            numStr += body[++i];
          }
        }
        const code = parseInt(numStr, 10);
        if (code > 255) return null;
        bytes.push(code);
      } else if (esc === 'x' && i + 2 < body.length && /^[0-9a-fA-F]{2}$/.test(body.slice(i + 1, i + 3))) {
        bytes.push(parseInt(body.slice(i + 1, i + 3), 16));
        i += 2;
      } else if (esc === 'n') { bytes.push(10); }
      else if (esc === 'r') { bytes.push(13); }
      else if (esc === 't') { bytes.push(9); }
      else if (esc === '\\') { bytes.push(92); }
      else if (esc === '"') { bytes.push(34); }
      else if (esc === "'") { bytes.push(39); }
      else if (esc === 'a') { bytes.push(7); }
      else if (esc === 'b') { bytes.push(8); }
      else if (esc === 'f') { bytes.push(12); }
      else if (esc === 'v') { bytes.push(11); }
      else {
        return null;
      }
    }

    if (!hadEscape) return null;

    let printableCount = 0;
    for (let k = 0; k < bytes.length; k++) {
      const b = bytes[k];
      if ((b >= 32 && b <= 126) || b === 9 || b === 10 || b === 13) {
        printableCount++;
      } else {
        return null;
      }
    }
    if (bytes.length === 0 || printableCount !== bytes.length) return null;

    let out = quote;
    for (let k = 0; k < bytes.length; k++) {
      const b = bytes[k];
      if (b === 92) out += '\\\\';
      else if (b === 10) out += '\\n';
      else if (b === 13) out += '\\r';
      else if (b === 9) out += '\\t';
      else if (quote === '"' && b === 34) out += '\\"';
      else if (quote === "'" && b === 39) out += "\\'";
      else out += String.fromCharCode(b);
    }
    out += quote;
    return out !== raw ? out : null;
  }

  function decodeStringEscapes(tokens, stats) {
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === 'string' && !t.long && (t.quote === '"' || t.quote === "'")) {
        if (t.value.includes('\\')) {
          const decoded = decodeLuaStringLiteral(t.value);
          if (decoded !== null) {
            t.value = decoded;
            stats.stringsDecoded++;
          }
        }
      }
    }
    return tokens;
  }

  // =========================================================================
  // 3. BITWISE & MATH ALIAS DETECTOR (Handles Aegis V11 & standard bit32)
  // =========================================================================
  function detectBitwiseAliases(tokens) {
    const aliases = new Map();
    const len = tokens.length;

    for (let i = 0; i < len - 3; i++) {
      if (tokens[i].type === 'keyword' && tokens[i].value === 'local' &&
          tokens[i + 1].type === 'ident' &&
          tokens[i + 2].type === 'op' && tokens[i + 2].value === '=') {
        const varName = tokens[i + 1].value;

        let depth = 0;
        let j = i + 3;
        const snippet = [];
        while (j < len && snippet.length < 220) {
          const tok = tokens[j];
          if (tok.type === 'keyword') {
            if (tok.value === 'function' || tok.value === 'if' || tok.value === 'for' || tok.value === 'while' || tok.value === 'repeat') {
              depth++;
            } else if (tok.value === 'end' || tok.value === 'until') {
              depth--;
            } else if (depth === 0 && (tok.value === 'local' || tok.value === 'return')) {
              break;
            }
          }
          if (depth === 0 && tok.type === 'op' && tok.value === ';') {
            break;
          }
          snippet.push(tok);
          j++;
        }

        const text = snippet.map(t => t.value).join(' ');
        const hasMod32 = /4294967296/.test(text);
        const hasMod2 = /% 2\b/.test(text);

        // Match explicit bit32 names OR fallback bitwise implementations (even with obfuscated param names)
        if (/\b(band|"band"|'band')\b/.test(text) ||
            (hasMod2 && /[A-Za-z_][A-Za-z0-9_]* \+ [A-Za-z_][A-Za-z0-9_]* == 2 then/.test(text))) {
          aliases.set(varName, 'band');
        } else if (/\b(bxor|"bxor"|'bxor')\b/.test(text) ||
            (hasMod2 && /[A-Za-z_][A-Za-z0-9_]* ~= [A-Za-z_][A-Za-z0-9_]* then/.test(text))) {
          aliases.set(varName, 'bxor');
        } else if (/\b(bor|"bor"|'bor')\b/.test(text) ||
            (hasMod2 && /[A-Za-z_][A-Za-z0-9_]* \+ [A-Za-z_][A-Za-z0-9_]* > 0 then/.test(text))) {
          aliases.set(varName, 'bor');
        } else if (/\b(bnot|"bnot"|'bnot')\b/.test(text) ||
            (/4294967295 - /.test(text) && snippet.length < 40)) {
          aliases.set(varName, 'bnot');
        } else if (/\b(lshift|"lshift"|'lshift')\b/.test(text) ||
            (hasMod32 && /\* \( 2 \^ [A-Za-z_][A-Za-z0-9_]* \)/.test(text))) {
          aliases.set(varName, 'lshift');
        } else if (/\b(rshift|"rshift"|'rshift')\b/.test(text) ||
            (hasMod32 && /\/ \( 2 \^ [A-Za-z_][A-Za-z0-9_]* \)/.test(text))) {
          aliases.set(varName, 'rshift');
        } else if (/\b(floor|"floor"|'floor')\b/.test(text) && snippet.length < 25) {
          aliases.set(varName, 'floor');
        } else if (/\b(ceil|"ceil"|'ceil')\b/.test(text) && snippet.length < 25) {
          aliases.set(varName, 'ceil');
        } else if (/\b(abs|"abs"|'abs')\b/.test(text) && snippet.length < 25) {
          aliases.set(varName, 'abs');
        }
      }
    }

    return aliases;
  }

  function evalBuiltinFunc(fnName, args) {
    if (args.some(a => typeof a !== 'number' || !Number.isFinite(a))) return null;
    switch (fnName) {
      case 'band':
        if (args.length < 2) return null;
        return args.reduce((acc, v) => (acc & v) >>> 0, args[0] >>> 0) >>> 0;
      case 'bxor':
        if (args.length < 2) return null;
        return args.reduce((acc, v) => (acc ^ v) >>> 0, args[0] >>> 0) >>> 0;
      case 'bor':
        if (args.length < 2) return null;
        return args.reduce((acc, v) => (acc | v) >>> 0, args[0] >>> 0) >>> 0;
      case 'bnot':
        if (args.length !== 1) return null;
        return (~(args[0] >>> 0)) >>> 0;
      case 'lshift':
        if (args.length !== 2) return null;
        if (args[1] < 0 || args[1] >= 32) return 0;
        return ((args[0] >>> 0) << args[1]) >>> 0;
      case 'rshift':
        if (args.length !== 2) return null;
        if (args[1] < 0 || args[1] >= 32) return 0;
        return ((args[0] >>> 0) >>> args[1]) >>> 0;
      case 'floor':
        return args.length === 1 ? Math.floor(args[0]) : null;
      case 'ceil':
        return args.length === 1 ? Math.ceil(args[0]) : null;
      case 'abs':
        return args.length === 1 ? Math.abs(args[0]) : null;
      case 'max':
        return args.length >= 1 ? Math.max(...args) : null;
      case 'min':
        return args.length >= 1 ? Math.min(...args) : null;
      default:
        return null;
    }
  }

  // =========================================================================
  // 4. CONSTANT FOLDER (Arithmetic, Comparisons, Booleans, Bitwise/MBA)
  // =========================================================================
  function isValueTokenBeforeUnary(tok) {
    if (!tok) return false;
    return (
      tok.type === 'number' ||
      tok.type === 'ident' ||
      tok.type === 'string' ||
      tok.type === 'boolean' ||
      tok.type === 'nil' ||
      (tok.type === 'op' && (tok.value === ')' || tok.value === ']' || tok.value === '}'))
    );
  }

  function formatNumber(n) {
    if (Object.is(n, -0)) return '0';
    if (Number.isInteger(n)) return String(n);
    return Number(n.toPrecision(12)).toString();
  }

  function numberToTokens(n) {
    if (n < 0) {
      return [
        { type: 'op', value: '-' },
        { type: 'number', value: formatNumber(-n) }
      ];
    }
    return [{ type: 'number', value: formatNumber(n) }];
  }

  function foldConstants(tokens, options, stats) {
    const aliases = options.foldBitwise ? detectBitwiseAliases(tokens) : new Map();
    const MAX_PASSES = 12;

    for (let pass = 0; pass < MAX_PASSES; pass++) {
      let changed = false;

      // Pass A: Fold constant bitwise / math calls: fn(num, num) or bit32.bxor(num, num)
      if (options.foldBitwise) {
        const next = [];
        for (let i = 0; i < tokens.length; i++) {
          let fnName = null;
          let openParenIdx = -1;

          if (tokens[i].type === 'ident' && aliases.has(tokens[i].value) &&
              tokens[i + 1] && tokens[i + 1].type === 'op' && tokens[i + 1].value === '(') {
            const prev = next[next.length - 1];
            const isDefOrMember = prev && (
              (prev.type === 'keyword' && prev.value === 'function') ||
              (prev.type === 'op' && (prev.value === '.' || prev.value === ':'))
            );
            if (!isDefOrMember) {
              fnName = aliases.get(tokens[i].value);
              openParenIdx = i + 1;
            }
          } else if (tokens[i].type === 'ident' && (tokens[i].value === 'bit32' || tokens[i].value === 'math') &&
                     tokens[i + 1] && tokens[i + 1].type === 'op' && tokens[i + 1].value === '.' &&
                     tokens[i + 2] && tokens[i + 2].type === 'ident' &&
                     tokens[i + 3] && tokens[i + 3].type === 'op' && tokens[i + 3].value === '(') {
            fnName = tokens[i + 2].value;
            openParenIdx = i + 3;
          }

          if (fnName && openParenIdx !== -1) {
            const args = [];
            let j = openParenIdx + 1;
            let valid = true;
            while (j < tokens.length && !(tokens[j].type === 'op' && tokens[j].value === ')')) {
              let sign = 1;
              if (tokens[j].type === 'op' && tokens[j].value === '-') {
                sign = -1;
                j++;
              }
              if (j < tokens.length && tokens[j].type === 'number') {
                args.push(sign * parseLuaNumber(tokens[j].value));
                j++;
              } else {
                valid = false;
                break;
              }
              if (j < tokens.length && tokens[j].type === 'op' && tokens[j].value === ',') {
                j++;
              } else if (j < tokens.length && tokens[j].type === 'op' && tokens[j].value === ')') {
                break;
              } else {
                valid = false;
                break;
              }
            }
            if (valid && j < tokens.length && tokens[j].type === 'op' && tokens[j].value === ')') {
              const res = evalBuiltinFunc(fnName, args);
              if (res !== null && Number.isFinite(res)) {
                const resToks = numberToTokens(res);
                for (const rt of resToks) next.push(rt);
                i = j;
                stats.bitwiseFolded++;
                changed = true;
                continue;
              }
            }
          }

          next.push(tokens[i]);
        }
        tokens = next;
      }

      // Pass B: Fold constant arithmetic, comparisons, booleans & redundant parens
      if (options.foldMath) {
        const res = foldMathPass(tokens, stats);
        tokens = res.tokens;
        if (res.changed) changed = true;
      }

      if (!changed) break;
    }

    return tokens;
  }

  function foldMathPass(tokens, stats) {
    let changed = false;

    function readConstNum(arr, idx) {
      if (idx >= arr.length) return null;
      if (arr[idx].type === 'number') {
        const val = parseLuaNumber(arr[idx].value);
        return Number.isFinite(val) ? { value: val, start: idx, end: idx } : null;
      }
      if (arr[idx].type === 'op' && arr[idx].value === '-' &&
          idx + 1 < arr.length && arr[idx + 1].type === 'number') {
        const prev = idx > 0 ? arr[idx - 1] : null;
        if (!isValueTokenBeforeUnary(prev)) {
          const val = -parseLuaNumber(arr[idx + 1].value);
          return Number.isFinite(val) ? { value: val, start: idx, end: idx + 1 } : null;
        }
      }
      return null;
    }

    function precOf(tok) {
      if (!tok) return 0;
      if (tok.type === 'keyword') {
        if (tok.value === 'or') return 1;
        if (tok.value === 'and') return 2;
        if (tok.value === 'not') return 8;
        return 0;
      }
      if (tok.type !== 'op') return 0;
      switch (tok.value) {
        case '<': case '>': case '<=': case '>=': case '~=': case '==': return 3;
        case '..': return 4;
        case '+': case '-': return 5;
        case '*': case '/': case '//': case '%': return 6;
        case '^': return 9;
        default: return 0;
      }
    }

    function applyBinaryNum(op, a, b) {
      let r;
      switch (op) {
        case '+': r = a + b; break;
        case '-': r = a - b; break;
        case '*': r = a * b; break;
        case '/':
          if (b === 0) return null;
          r = a / b;
          if (!Number.isInteger(r) && String(r).length > 10) return null;
          break;
        case '//':
          if (b === 0) return null;
          r = Math.floor(a / b);
          break;
        case '%':
          if (b === 0) return null;
          r = a - Math.floor(a / b) * b;
          break;
        case '^':
          if (Math.abs(b) > 53) return null;
          r = Math.pow(a, b);
          break;
        default:
          return null;
      }
      if (!Number.isFinite(r) || Math.abs(r) > Number.MAX_SAFE_INTEGER) return null;
      return r;
    }

    // Step B1: Binary arithmetic folding respecting left/right neighbor precedence
    const out1 = [];
    for (let i = 0; i < tokens.length; i++) {
      const left = readConstNum(tokens, i);
      if (left) {
        const opIdx = left.end + 1;
        const opTok = tokens[opIdx];
        const opPrec = opTok && opTok.type === 'op' && ['+', '-', '*', '/', '//', '%', '^'].includes(opTok.value)
          ? precOf(opTok) : 0;

        if (opPrec > 0) {
          const prevTok = out1[out1.length - 1];
          const prevPrec = precOf(prevTok);
          const leftSafe = prevPrec === 0 || prevPrec < opPrec ||
            (prevPrec === opPrec && opTok.value !== '^' && !(prevTok.type === 'op' && (prevTok.value === '-' || prevTok.value === '/' || prevTok.value === '//' || prevTok.value === '%')));

          const right = readConstNum(tokens, opIdx + 1);
          if (leftSafe && right) {
            const nextTok = tokens[right.end + 1];
            const nextPrec = precOf(nextTok);
            const rightSafe = nextPrec === 0 || nextPrec < opPrec || (nextPrec === opPrec && opTok.value !== '^');

            if (rightSafe && !(opTok.value === '^' && left.start !== left.end)) {
              const res = applyBinaryNum(opTok.value, left.value, right.value);
              if (res !== null) {
                const resToks = numberToTokens(res);
                if (res < 0 && prevTok && prevTok.type === 'op' && prevTok.value === '-') {
                  out1[out1.length - 1] = { type: 'op', value: '+' };
                  out1.push({ type: 'number', value: formatNumber(-res) });
                } else if (res < 0 && prevTok && prevTok.type === 'op' && prevTok.value === '+') {
                  out1[out1.length - 1] = { type: 'op', value: '-' };
                  out1.push({ type: 'number', value: formatNumber(-res) });
                } else {
                  for (const rt of resToks) out1.push(rt);
                }
                i = right.end;
                stats.mathFolded++;
                changed = true;
                continue;
              }
            }
          }
        }
      }
      out1.push(tokens[i]);
    }

    // Step B2: Constant comparisons & boolean folding
    const out2 = [];
    for (let i = 0; i < out1.length; i++) {
      const left = readConstNum(out1, i);
      if (left) {
        const opIdx = left.end + 1;
        const opTok = out1[opIdx];
        if (opTok && opTok.type === 'op' && ['==', '~=', '<', '<=', '>', '>='].includes(opTok.value)) {
          const prevTok = out2[out2.length - 1];
          const prevPrec = precOf(prevTok);
          const right = readConstNum(out1, opIdx + 1);
          if (prevPrec < 3 && right) {
            const nextTok = out1[right.end + 1];
            const nextPrec = precOf(nextTok);
            if (nextPrec < 3) {
              let bVal;
              switch (opTok.value) {
                case '==': bVal = left.value === right.value; break;
                case '~=': bVal = left.value !== right.value; break;
                case '<': bVal = left.value < right.value; break;
                case '<=': bVal = left.value <= right.value; break;
                case '>': bVal = left.value > right.value; break;
                case '>=': bVal = left.value >= right.value; break;
              }
              out2.push({ type: 'boolean', value: bVal ? 'true' : 'false' });
              i = right.end;
              stats.mathFolded++;
              changed = true;
              continue;
            }
          }
        }
      }
      if (out1[i].type === 'keyword' && out1[i].value === 'not' &&
          out1[i + 1] && out1[i + 1].type === 'boolean') {
        out2.push({ type: 'boolean', value: out1[i + 1].value === 'true' ? 'false' : 'true' });
        i += 1;
        stats.mathFolded++;
        changed = true;
        continue;
      }
      out2.push(out1[i]);
    }

    // Step B3: Unwrap redundant parentheses around single constant literals
    const out3 = [];
    for (let i = 0; i < out2.length; i++) {
      if (out2[i].type === 'op' && out2[i].value === '(') {
        const prev = out3[out3.length - 1];
        const isCallParen = prev && (
          prev.type === 'ident' ||
          (prev.type === 'op' && (prev.value === ')' || prev.value === ']'))
        );

        if (!isCallParen) {
          if (i + 2 < out2.length &&
              (out2[i + 1].type === 'number' || out2[i + 1].type === 'boolean' || out2[i + 1].type === 'nil') &&
              out2[i + 2].type === 'op' && out2[i + 2].value === ')') {
            out3.push(out2[i + 1]);
            i += 2;
            changed = true;
            continue;
          }
          if (i + 3 < out2.length &&
              out2[i + 1].type === 'op' && out2[i + 1].value === '-' &&
              out2[i + 2].type === 'number' &&
              out2[i + 3].type === 'op' && out2[i + 3].value === ')') {
            const after = out2[i + 4];
            const afterIsPow = after && after.type === 'op' && after.value === '^';
            if (!afterIsPow) {
              if (prev && prev.type === 'op' && prev.value === '-') {
                out3[out3.length - 1] = { type: 'op', value: '+' };
                out3.push(out2[i + 2]);
              } else if (prev && prev.type === 'op' && prev.value === '+') {
                out3[out3.length - 1] = { type: 'op', value: '-' };
                out3.push(out2[i + 2]);
              } else {
                out3.push(out2[i + 1]);
                out3.push(out2[i + 2]);
              }
              i += 3;
              changed = true;
              continue;
            }
          }
        }
      }
      out3.push(out2[i]);
    }

    return { tokens: out3, changed };
  }

  // =========================================================================
  // 5. BRACKET-TO-DOT TABLE KEY SIMPLIFIER: env["string"] -> env.string
  // =========================================================================
  function simplifyTableKeys(tokens, stats) {
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const prev = out[out.length - 1];
      const canDot = prev && (
        prev.type === 'ident' ||
        (prev.type === 'op' && (prev.value === ')' || prev.value === ']'))
      );

      if (canDot &&
          tokens[i].type === 'op' && tokens[i].value === '[' &&
          tokens[i + 1] && tokens[i + 1].type === 'string' && !tokens[i + 1].long &&
          tokens[i + 2] && tokens[i + 2].type === 'op' && tokens[i + 2].value === ']') {
        const strVal = tokens[i + 1].value.slice(1, -1);
        if (IDENT_RE.test(strVal) && !KEYWORDS.has(strVal) && strVal !== 'true' && strVal !== 'false' && strVal !== 'nil') {
          out.push({ type: 'op', value: '.' });
          out.push({ type: 'ident', value: strVal });
          i += 2;
          stats.keysSimplified++;
          continue;
        }
      }
      out.push(tokens[i]);
    }
    return out;
  }

  // =========================================================================
  // 6. OBFUSCATED IDENTIFIER RENAMER (Il1lI1l1... -> v1, v2, ...)
  // =========================================================================
  function isObfuscatedName(name) {
    if (name.length < 6) return false;
    if (/^[Il1_]+$/.test(name) && name.length >= 6) return true;
    if (/^[O0_]+$/.test(name) && name.length >= 6) return true;
    if (/^_[0-9a-fA-F]{6,}$/.test(name)) return true;
    return false;
  }

  function renameObfuscatedVars(tokens, stats) {
    const map = new Map();
    let counter = 1;

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type === 'ident' && isObfuscatedName(tok.value)) {
        const prev = i > 0 ? tokens[i - 1] : null;
        const isProp = prev && prev.type === 'op' && (prev.value === '.' || prev.value === ':');
        if (!isProp && !map.has(tok.value)) {
          map.set(tok.value, 'v' + counter++);
        }
      }
    }

    if (map.size === 0) return tokens;

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type === 'ident' && map.has(tok.value)) {
        const prev = i > 0 ? tokens[i - 1] : null;
        const isProp = prev && prev.type === 'op' && (prev.value === '.' || prev.value === ':');
        if (!isProp) {
          tok.value = map.get(tok.value);
        }
      }
    }

    stats.varsRenamed = map.size;
    return tokens;
  }

  // =========================================================================
  // 7. BLOCK-AWARE LUAU PRETTY-PRINTER / FORMATTER
  // =========================================================================
  function formatTokens(tokens, options) {
    const indentUnit = options.indent === 'tab' ? '\t' : ' '.repeat(Number(options.indent) || 4);
    const lines = [];
    let current = '';
    let indent = 0;

    // Track paren/bracket/table depth per block scope so `;` splits statements
    // cleanly inside `pcall(function() ... end)` and `return (function(...) ... end)`!
    const scopeStack = [{ parenDepth: 0, bracketDepth: 0, tableDepth: 0 }];
    const pendingFuncParenDepths = [];
    const tableStack = []; // { multiline: bool }

    function curScope() {
      return scopeStack[scopeStack.length - 1];
    }

    function pushScope() {
      scopeStack.push({ parenDepth: 0, bracketDepth: 0, tableDepth: 0 });
    }

    function popScope() {
      if (scopeStack.length > 1) scopeStack.pop();
    }

    function flushLine() {
      const trimmed = current.replace(/[ \t]+$/, '');
      if (trimmed.length > 0) {
        lines.push(indentUnit.repeat(Math.max(0, indent)) + trimmed);
      }
      current = '';
    }

    function append(str) {
      current += str;
    }

    function isShortTable(startIdx) {
      let depth = 0;
      let charCount = 0;
      for (let k = startIdx; k < tokens.length && k < startIdx + 35; k++) {
        const t = tokens[k];
        if (t.type === 'comment') return false;
        if (t.type === 'keyword' && t.value === 'function') return false;
        if (t.type === 'op' && t.value === '{') depth++;
        else if (t.type === 'op' && t.value === '}') {
          depth--;
          if (depth === 0) return charCount < 70;
        }
        charCount += t.value.length + 1;
        if (charCount >= 70) return false;
      }
      return false;
    }

    function needsSpaceBetween(prev, curr) {
      if (!prev) return false;
      const pv = prev.value;
      const cv = curr.value;

      if (pv === '.' || cv === '.' || pv === ':' || cv === ':') return false;
      if (pv === '::' || cv === '::') return false;
      if (pv === '(' || pv === '[' || cv === ')' || cv === ']') return false;
      if (cv === ',' || cv === ';') return false;
      if (pv === ',') return true;

      if (cv === '(' && (prev.type === 'ident' || pv === ')' || pv === ']' || (prev.type === 'keyword' && pv === 'function'))) {
        return false;
      }
      if (cv === '[' && (prev.type === 'ident' || pv === ')' || pv === ']')) {
        return false;
      }

      if (pv === '#') return false;
      if (pv === '-' && prev._unary) return false;

      if (pv === '{' && cv === '}') return false;
      if (pv === '{' || cv === '}') return true;

      if (prev.type === 'op' || curr.type === 'op') {
        if (pv === '^' || cv === '^') return false;
        return true;
      }

      return true;
    }

    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type === 'op' && tokens[i].value === '-') {
        const prev = i > 0 ? tokens[i - 1] : null;
        tokens[i]._unary = !isValueTokenBeforeUnary(prev);
      }
    }

    let prevEmit = null;

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const next = tokens[i + 1];
      const sc = curScope();

      // Comments
      if (tok.type === 'comment') {
        if (current.length > 0) flushLine();
        lines.push(indentUnit.repeat(Math.max(0, indent)) + tok.value);
        prevEmit = null;
        continue;
      }

      // Semicolons act as statement separators whenever we're at statement level in the current block
      if (tok.type === 'op' && tok.value === ';') {
        const inInlineTable = sc.tableDepth > 0 && tableStack.length > 0 && !tableStack[tableStack.length - 1].multiline;
        if (sc.parenDepth === 0 && sc.bracketDepth === 0 && !inInlineTable) {
          flushLine();
          prevEmit = null;
          continue;
        }
      }

      // Track parens & brackets in current scope
      if (tok.type === 'op' && tok.value === '(') {
        sc.parenDepth++;
        if (needsSpaceBetween(prevEmit, tok)) append(' ');
        append('(');
        prevEmit = tok;
        continue;
      }
      if (tok.type === 'op' && tok.value === ')') {
        sc.parenDepth = Math.max(0, sc.parenDepth - 1);
        append(')');
        prevEmit = tok;
        if (pendingFuncParenDepths.length > 0 &&
            pendingFuncParenDepths[pendingFuncParenDepths.length - 1] === sc.parenDepth) {
          pendingFuncParenDepths.pop();
          pushScope();
          if (!(next && next.type === 'keyword' && next.value === 'end')) {
            flushLine();
            indent++;
            prevEmit = null;
          } else {
            indent++;
          }
        }
        continue;
      }
      if (tok.type === 'op' && tok.value === '[') {
        sc.bracketDepth++;
        if (needsSpaceBetween(prevEmit, tok)) append(' ');
        append('[');
        prevEmit = tok;
        continue;
      }
      if (tok.type === 'op' && tok.value === ']') {
        sc.bracketDepth = Math.max(0, sc.bracketDepth - 1);
        append(']');
        prevEmit = tok;
        continue;
      }

      // Tables `{ ... }`
      if (tok.type === 'op' && tok.value === '{') {
        const multiline = !isShortTable(i);
        tableStack.push({ multiline });
        sc.tableDepth++;
        if (needsSpaceBetween(prevEmit, tok)) append(' ');
        append('{');
        if (multiline) {
          flushLine();
          indent++;
          prevEmit = null;
        } else {
          prevEmit = tok;
        }
        continue;
      }
      if (tok.type === 'op' && tok.value === '}') {
        const tbl = tableStack.pop() || { multiline: false };
        sc.tableDepth = Math.max(0, sc.tableDepth - 1);
        if (tbl.multiline) {
          flushLine();
          indent = Math.max(0, indent - 1);
          append('}');
          prevEmit = tok;
        } else {
          if (needsSpaceBetween(prevEmit, tok)) append(' ');
          append('}');
          prevEmit = tok;
        }
        continue;
      }

      // Comma inside multiline table -> newline
      if (tok.type === 'op' && tok.value === ',' &&
          sc.parenDepth === 0 && sc.bracketDepth === 0 &&
          sc.tableDepth > 0 && tableStack.length > 0 && tableStack[tableStack.length - 1].multiline) {
        append(',');
        flushLine();
        prevEmit = null;
        continue;
      }

      // Keywords that control blocks & indentation
      if (tok.type === 'keyword') {
        const kw = tok.value;

        if (kw === 'end') {
          flushLine();
          popScope();
          indent = Math.max(0, indent - 1);
          append('end');
          if (!next || !(next.type === 'op' && [')', ',', '}', '.', ':'].includes(next.value))) {
            flushLine();
            prevEmit = null;
          } else {
            prevEmit = tok;
          }
          continue;
        }

        if (kw === 'else') {
          flushLine();
          indent = Math.max(0, indent - 1);
          append('else');
          flushLine();
          indent++;
          prevEmit = null;
          continue;
        }

        if (kw === 'elseif') {
          flushLine();
          indent = Math.max(0, indent - 1);
          append('elseif');
          prevEmit = tok;
          continue;
        }

        if (kw === 'until') {
          flushLine();
          popScope();
          indent = Math.max(0, indent - 1);
          append('until');
          prevEmit = tok;
          continue;
        }

        if (kw === 'then' || kw === 'do') {
          if (needsSpaceBetween(prevEmit, tok)) append(' ');
          append(kw);
          flushLine();
          // Only pushScope on new blocks (not elseif ... then, which stays in the same if scope)
          if (kw === 'do' || !current.trim().startsWith('elseif')) {
            // Note: `current` was already flushed, so track via `then` after `if` vs `elseif`
          }
          pushScope();
          indent++;
          prevEmit = null;
          continue;
        }

        if (kw === 'repeat') {
          if (current.length > 0) flushLine();
          append('repeat');
          flushLine();
          pushScope();
          indent++;
          prevEmit = null;
          continue;
        }

        if (kw === 'function') {
          pendingFuncParenDepths.push(sc.parenDepth);
          if (needsSpaceBetween(prevEmit, tok)) append(' ');
          append('function');
          prevEmit = tok;
          continue;
        }

        if ((kw === 'local' || kw === 'if' || kw === 'for' || kw === 'while' || kw === 'return' || kw === 'break') &&
            sc.parenDepth === 0 && sc.bracketDepth === 0 && sc.tableDepth === 0 && current.length > 0) {
          const prevIsAssignOrExpr = prevEmit && (
            (prevEmit.type === 'op' && ['=', '(', ',', '[', '{', '+', '-', '*', '/', '..', '==', '~=', '<', '>', '<=', '>='].includes(prevEmit.value)) ||
            (prevEmit.type === 'keyword' && ['return', 'and', 'or', 'not', 'else', 'elseif'].includes(prevEmit.value))
          );
          if (!prevIsAssignOrExpr) {
            flushLine();
            prevEmit = null;
          }
        }
      }

      if (needsSpaceBetween(prevEmit, tok)) append(' ');
      append(tok.value);
      prevEmit = tok;
    }

    flushLine();
    return lines.join('\n') + '\n';
  }

  // =========================================================================
  // 8. PUBLIC API
  // =========================================================================
  function beautify(source, userOptions) {
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const options = Object.assign({
      foldMath: true,
      foldBitwise: true,
      decodeStrings: true,
      simplifyKeys: true,
      renameVars: false,
      indent: '4'
    }, userOptions || {});

    const stats = {
      mathFolded: 0,
      bitwiseFolded: 0,
      stringsDecoded: 0,
      keysSimplified: 0,
      varsRenamed: 0,
      inputLines: source ? source.split(/\r?\n/).length : 0,
      outputLines: 0,
      elapsedMs: 0
    };

    if (!source || !source.trim()) {
      return { code: '', stats };
    }

    let tokens = tokenize(source);

    if (options.decodeStrings) {
      tokens = decodeStringEscapes(tokens, stats);
    }

    if (options.simplifyKeys) {
      tokens = simplifyTableKeys(tokens, stats);
    }

    if (options.foldMath || options.foldBitwise) {
      tokens = foldConstants(tokens, options, stats);
    }

    if (options.renameVars) {
      tokens = renameObfuscatedVars(tokens, stats);
    }

    const code = formatTokens(tokens, options);
    const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    stats.outputLines = code.split('\n').length;
    stats.elapsedMs = Math.max(0.1, Number((t1 - t0).toFixed(1)));

    return { code, stats };
  }

  return {
    beautify,
    tokenize
  };
}));
