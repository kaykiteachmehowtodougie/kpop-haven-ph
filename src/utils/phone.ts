// Mobile numbers are digits only, 11 at most (09XXXXXXXXX). A pasted +63 number becomes 0...
export function phoneDigits(value: string) {
  return value.trim().replace(/^\+63/, '0').replace(/\D/g, '').slice(0, 11)
}
