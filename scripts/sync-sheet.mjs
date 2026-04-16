import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import xlsx from 'xlsx';

const sourceArgIndex = process.argv.indexOf('--source');
const source = sourceArgIndex >= 0 ? process.argv[sourceArgIndex + 1] : 'sheet.xlsx';
const workbook = xlsx.readFile(source, {
  cellDates: false,
  cellText: false,
  raw: false,
});

const categories = workbook.SheetNames.map((sheetName, sheetIndex) =>
  normalizeSheet(workbook.Sheets[sheetName], sheetName, sheetIndex),
).filter((category) => category.entries.length);

const payload = {
  generatedAt: new Date().toISOString(),
  source: path.basename(source),
  totalCategories: categories.length,
  totalEntries: categories.reduce((count, category) => count + category.entries.length, 0),
  categories,
};

mkdirSync(path.join('public', 'data'), { recursive: true });
writeFileSync(
  path.join('public', 'data', 'microservice-catalog.json'),
  `${JSON.stringify(payload, null, 2)}\n`,
);

console.log(
  `Catalog generated from ${path.basename(source)} with ${payload.totalCategories} categories and ${payload.totalEntries} records.`,
);

function normalizeSheet(sheet, sheetName, sheetIndex) {
  const rows = xlsx.utils.sheet_to_json(sheet, {
    header: 1,
    raw: false,
    defval: '',
    blankrows: false,
  });

  const headerRowIndex = findHeaderRowIndex(rows);
  const maxWidth = rows.reduce((width, row) => Math.max(width, row.length), 0);
  const headerRow = rows[headerRowIndex] ?? [];
  const dataRows = rows.slice(headerRowIndex + 1).filter((row) => row.some((cell) => normalizeValue(cell)));

  const columns = [];
  for (let columnIndex = 0; columnIndex < maxWidth; columnIndex += 1) {
    const label = normalizeLabel(headerRow[columnIndex], columnIndex);
    columns.push({
      index: columnIndex,
      label,
      key: makeUniqueKey(label, columns.map((column) => column.key)),
    });
  }

  const primaryKey = findPrimaryKey(columns, dataRows);
  const secondaryKeys = findSecondaryKeys(columns, primaryKey);

  const entries = dataRows.map((row, rowIndex) => {
    const fields = columns
      .map((column) => {
        const value = normalizeValue(row[column.index]);
        if (!value) {
          return null;
        }

        const urls = extractUrls(value);
        return {
          key: column.key,
          label: column.label,
          value,
          urls,
        };
      })
      .filter(Boolean);

    const fieldMap = new Map(fields.map((field) => [field.key, field]));
    const titleField = fieldMap.get(primaryKey) ?? fields[0] ?? null;
    const highlights = secondaryKeys
      .map((key) => fieldMap.get(key))
      .filter((field) => field && field.value)
      .slice(0, 4);
    const description = pickDescription(fields, titleField?.key);
    const links = fields.flatMap((field) =>
      field.urls.map((url, urlIndex) => ({
        label: field.urls.length > 1 ? `${field.label} ${urlIndex + 1}` : field.label,
        url,
      })),
    );

    return {
      id: `${slugify(sheetName)}-${rowIndex + 1}`,
      title: titleField?.value || `${sheetName} ${rowIndex + 1}`,
      description,
      highlights,
      links: dedupeLinks(links),
      fields,
      searchText: fields
        .map((field) => `${field.label} ${field.value}`)
        .join(' ')
        .toLowerCase(),
    };
  });

  return {
    id: slugify(sheetName || `sheet-${sheetIndex + 1}`),
    name: sheetName,
    description: buildCategoryDescription(columns, entries.length),
    primaryKey,
    secondaryKeys,
    columns,
    entries,
  };
}

function findHeaderRowIndex(rows) {
  const candidateRows = rows.slice(0, 10);
  let bestIndex = 0;
  let bestScore = -1;

  candidateRows.forEach((row, index) => {
    const score = row.filter((cell) => normalizeValue(cell)).length;
    if (score > bestScore) {
      bestIndex = index;
      bestScore = score;
    }
  });

  return bestIndex;
}

function normalizeLabel(value, columnIndex) {
  const text = normalizeValue(value);
  return text || `Column ${toColumnLabel(columnIndex)}`;
}

function normalizeValue(value) {
  return String(value ?? '')
    .replace(/\r/g, '')
    .replace(/\s+\n/g, '\n')
    .replace(/\n\s+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function makeUniqueKey(label, existingKeys) {
  const baseKey = slugify(label).replace(/-/g, '_') || 'field';
  let key = baseKey;
  let suffix = 2;

  while (existingKeys.includes(key)) {
    key = `${baseKey}_${suffix}`;
    suffix += 1;
  }

  return key;
}

function findPrimaryKey(columns, dataRows) {
  const preferredByLabel = columns.find((column) =>
    /microservice|service|controller|app|application|testcase|name/i.test(column.label),
  );

  if (preferredByLabel && columnLooksDescriptive(preferredByLabel.index, dataRows)) {
    return preferredByLabel.key;
  }

  const candidates = columns
    .map((column) => ({
      column,
      score: scoreColumn(column, dataRows),
    }))
    .sort((left, right) => right.score - left.score);

  return candidates[0]?.column.key ?? columns[0]?.key ?? 'field';
}

function findSecondaryKeys(columns, primaryKey) {
  const priorityMatchers = [
    /status/i,
    /assignee|owner/i,
    /port/i,
    /health/i,
    /qa/i,
    /prod/i,
    /dev/i,
    /url/i,
  ];

  const secondaryKeys = [];
  for (const matcher of priorityMatchers) {
    const match = columns.find((column) => column.key !== primaryKey && matcher.test(column.label));
    if (match && !secondaryKeys.includes(match.key)) {
      secondaryKeys.push(match.key);
    }
  }

  return secondaryKeys;
}

function columnLooksDescriptive(columnIndex, dataRows) {
  const values = dataRows.map((row) => normalizeValue(row[columnIndex])).filter(Boolean).slice(0, 40);
  if (!values.length) {
    return false;
  }

  const descriptiveCount = values.filter(
    (value) => /[a-z]/i.test(value) && !/^https?:\/\//i.test(value) && !/^\d+(\.\d+)?$/.test(value),
  ).length;

  return descriptiveCount / values.length >= 0.45;
}

function scoreColumn(column, dataRows) {
  const values = dataRows.map((row) => normalizeValue(row[column.index])).filter(Boolean).slice(0, 60);
  if (!values.length) {
    return -1;
  }

  let score = 0;
  if (/microservice|service|controller|app|application|testcase|name/i.test(column.label)) {
    score += 10;
  }

  if (/status|assignee|owner|qa|prod|dev|port|url|health/i.test(column.label)) {
    score -= 4;
  }

  for (const value of values) {
    if (/[a-z]/i.test(value)) {
      score += 1.5;
    }
    if (/^https?:\/\//i.test(value)) {
      score -= 2;
    }
    if (/^\d+(\.\d+)?$/.test(value)) {
      score -= 1.5;
    }
    if (value.length > 18) {
      score += 0.4;
    }
  }

  return score;
}

function pickDescription(fields, primaryKey) {
  const descriptionField = fields.find(
    (field) =>
      field.key !== primaryKey &&
      field.value.length > 36 &&
      !field.urls.length &&
      !/status|assignee|port/i.test(field.label),
  );

  if (!descriptionField) {
    return '';
  }

  return truncate(descriptionField.value, 170);
}

function buildCategoryDescription(columns, count) {
  const leadingColumns = columns
    .slice(0, 4)
    .map((column) => column.label)
    .join(', ');

  return `${count} imported rows. Key fields include ${leadingColumns}.`;
}

function extractUrls(value) {
  const matches = value.match(/https?:\/\/.*?(?=https?:\/\/|$)/g) ?? [];
  return Array.from(
    new Set(
      matches
        .map((match) => match.trim())
        .filter(Boolean),
    ),
  );
}

function dedupeLinks(links) {
  const seen = new Set();
  return links.filter((link) => {
    if (seen.has(link.url)) {
      return false;
    }

    seen.add(link.url);
    return true;
  });
}

function truncate(value, limit) {
  if (value.length <= limit) {
    return value;
  }

  return `${value.slice(0, limit - 1).trimEnd()}...`;
}

function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toColumnLabel(index) {
  let value = index + 1;
  let label = '';

  while (value > 0) {
    const remainder = (value - 1) % 26;
    label = `${String.fromCharCode(65 + remainder)}${label}`;
    value = Math.floor((value - 1) / 26);
  }

  return label;
}
