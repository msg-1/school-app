// Reads what people paste from Excel.

/** Reads rows copied from Excel or a CSV: admission number, first name, last name, phone. */
export function readRows(text: string) {
  return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(l.includes('\t') ? '\t' : ',').map((c) => c.trim().replace(/^"(.*)"$/, '$1')))
    .filter((c, i) => i > 0 || /\d/.test(c[0]!) || !/^(adm|s\.? ?no|serial|roll)/i.test(c[0]!))
    .map(([admissionNo = '', firstName = '', lastName = '', phone = '']) => ({ admissionNo, firstName, lastName, phone }))
}

/** Question, up to six options, the letter of the right one, marks. */
export function readQuestions(text: string) {
  return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => {
    const cells = l.split('\t').map((c) => c.trim().replace(/^"(.*)"$/, '$1').replaceAll('""', '"'))
    while (cells.length > 4 && !cells.at(-1)) cells.pop()
    const marks = Number(cells.pop())
    const letter = (cells.pop() ?? '').toUpperCase()
    const [body = '', ...options] = cells
    while (options.length > 2 && !options.at(-1)) options.pop()
    return { body, options, answer: letter.length === 1 ? letter.charCodeAt(0) - 65 : -1, marks }
  }).filter((x, i) => i > 0 || !(x.answer < 0 && Number.isNaN(x.marks)))
}
