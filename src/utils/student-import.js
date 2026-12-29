import { MAX_IMPORT_ROWS, STUDENT_STATUSES, YEAR_LEVELS } from '../../shared/students.js';

export const IMPORT_COLUMNS = ['Student ID', 'Full Name', 'Program', 'Year Level', 'Status', 'RFID', 'Class', 'Section'];

const fields = {
  id: ['studentid', 'id', 'studentnumber', 'studentno'],
  name: ['fullname', 'name', 'studentname'],
  program: ['program', 'course'],
  yearLevel: ['yearlevel', 'year'],
  status: ['status'],
  rfid: ['rfid'],
  className: ['class', 'classname'],
  section: ['section']
};
const requiredFields = { id: 'Student ID', name: 'Full Name', program: 'Program', yearLevel: 'Year Level' };

// Excel on Windows often saves CSV files in Windows-1252, which would break names such as Peña.
export function decodeCsv(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

function parseCsv(content) {
  const text = content.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const separator = [',', ';', '\t'].reduce((best, item) => firstLine.split(item).length > firstLine.split(best).length ? item : best);
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') cell += character;
      else if (text[index + 1] === '"') { cell += '"'; index += 1; }
      else quoted = false;
    } else if (character === '"' && !cell) quoted = true;
    else if (character === separator) { row.push(cell); cell = ''; }
    else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += character;
  }
  if (quoted) throw new Error('The file has an unclosed quotation mark.');
  rows.push([...row, cell]);
  return rows.map(items => items.map(item => item.trim())).filter(items => items.some(Boolean));
}

const matchOption = (value, options) => options.find(option => option.toLowerCase() === value.toLowerCase()) || value;

export function readStudentCsv(content) {
  const [header = [], ...rows] = parseCsv(content);
  const names = header.map(item => item.toLowerCase().replace(/[^a-z]/g, ''));
  const position = Object.fromEntries(Object.entries(fields).map(([field, aliases]) => [field, names.findIndex(name => aliases.includes(name))]));
  const missing = Object.keys(requiredFields).filter(field => position[field] < 0).map(field => requiredFields[field]);
  if (missing.length) throw new Error(`The first row must have these column names: ${missing.join(', ')}.`);
  if (!rows.length) throw new Error('The file has no students.');
  if (rows.length > MAX_IMPORT_ROWS) throw new Error(`Import up to ${MAX_IMPORT_ROWS} students at a time. This file has ${rows.length}.`);
  return rows.map(row => {
    const value = field => position[field] < 0 ? '' : row[position[field]] || '';
    const year = value('yearLevel');
    return {
      id: value('id'),
      name: value('name'),
      program: value('program'),
      yearLevel: /^[1-5]$/.test(year) ? YEAR_LEVELS[year - 1] : matchOption(year, YEAR_LEVELS),
      status: matchOption(value('status') || 'Active', STUDENT_STATUSES),
      rfid: value('rfid'),
      className: value('className'),
      section: value('section')
    };
  });
}
