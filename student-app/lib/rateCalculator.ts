const OPERATORS = ['+', '−', '×', '÷'];

export function isRateOperator(key: string): boolean {
  return OPERATORS.includes(key);
}

export function evaluateRateExpression(tokens: string[]): string | null {
  const first = Number(tokens[0]);
  let total = 0;
  let term = first;
  for (let index = 1; index + 1 < tokens.length; index += 2) {
    const operator = tokens[index];
    const operand = Number(tokens[index + 1]);
    switch (operator) {
      case '×': term *= operand; break;
      case '÷': term /= operand; break;
      case '+': total += term; term = operand; break;
      case '−': total += term; term = -operand; break;
    }
  }
  const result = total + term;
  return Number.isFinite(result) ? String(Number(result.toPrecision(15))) : null;
}

export function editRateExpression(tokens: string[], key: string, replace: boolean): string[] {
  if (key === 'C') return ['0'];
  const next = [...tokens];
  const last = next.length - 1;
  const waiting = isRateOperator(next[last]);
  if (isRateOperator(key)) {
    if (waiting) next[last] = key;
    else next.push(key);
    return next;
  }
  if (key === '⌫') {
    if (waiting) return next.slice(0, -1);
    const shortened = next[last].slice(0, -1);
    next[last] = shortened && Number.isFinite(Number(shortened)) ? shortened : '0';
    return next;
  }
  if (waiting) next.push('0');
  else if (replace) next[last] = '0';
  const index = next.length - 1;
  const value = next[index];
  if (key === '.') {
    if (!value.includes('.') && !/e/i.test(value)) next[index] = value + '.';
  } else if (/^\d+$/.test(key)) {
    if (value === '0') next[index] = key === '00' ? '0' : key;
    else if (!/e/i.test(value) && Number.isFinite(Number(value + key))) next[index] = value + key;
  }
  return next;
}
