import { useTranslation } from 'react-i18next';
import type { LabCsvSelection, parseLabCsv } from '@workspace/shared';

type Preview = ReturnType<typeof parseLabCsv>;

const selectClass =
  'w-full min-w-0 h-9 rounded-md border border-input bg-background px-2 text-sm';

export default function LabCsvColumns({
  preview,
  selection,
  onChange,
}: {
  preview: Preview;
  selection: LabCsvSelection;
  onChange: (selection: LabCsvSelection) => void;
}) {
  const { t } = useTranslation();
  const { layout, sections } = preview;
  const { headerLine, headers, columns, preamble } = layout;
  if (!headerLine) return null;
  const example = layout.preview.find(
    ({ line, cells }) =>
      line > headerLine &&
      cells.length === headers.length &&
      cells.filter((cell) => cell.trim()).length > 1
  );
  const labels = [
    t('labs.report.measurementColumn', 'Measurement'),
    t('labs.unit', 'Unit'),
    t('labs.report.optimal', 'Optimal'),
    t('labs.report.good', 'Good'),
    t('labs.report.fair', 'Fair'),
    t('labs.report.valueColumn', 'Actual value'),
  ];
  return (
    <div className="min-w-0 space-y-3 text-sm">
      <details open={layout.needsConfirmation} className="space-y-3">
        <summary className="cursor-pointer font-medium">
          {t('labs.report.csvColumns', 'Column mapping · Row {{line}}', {
            line: headerLine,
          })}
        </summary>
        <label className="grid min-w-0 gap-1">
          {t('labs.report.headerLine', 'Header row')}
          <select
            className={selectClass}
            value={headerLine}
            onChange={(event) =>
              onChange({ headerLine: Number(event.target.value) })
            }
          >
            {layout.preview.map(({ line, cells }) => (
              <option key={line} value={line}>
                {line} · {cells.join(' | ').slice(0, 110)}
              </option>
            ))}
          </select>
        </label>
        {preamble.length > 0 && (
          <details>
            <summary className="cursor-pointer text-muted-foreground">
              {t(
                'labs.report.beforeHeader',
                'View rows before the header ({{count}})',
                { count: preamble.length }
              )}
            </summary>
            {preamble.map(({ line, cells }) => (
              <p key={line} className="break-words">
                {line} · {cells.join(' | ')}
              </p>
            ))}
          </details>
        )}
        <p className="text-muted-foreground">
          {t(
            'labs.report.mapHelp',
            'Choose a different source column for each field. For multiple collections, select one result column. Unselected columns will not be saved.'
          )}
        </p>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          {labels.map((label, i) => (
            <div key={i} className="min-w-0">
              <label className="grid min-w-0 gap-1">
                {label}
                <select
                  className={selectClass}
                  value={columns[i]}
                  onChange={(event) => {
                    const next = columns.slice();
                    next[i] = Number(event.target.value);
                    onChange({ ...selection, columns: next });
                  }}
                >
                  <option value={-1}>
                    {t('labs.report.chooseColumn', 'Choose column')}
                  </option>
                  {headers.map((name, col) => (
                    <option key={col} value={col}>
                      {col + 1} ·{' '}
                      {name || t('labs.report.untitledColumn', 'Untitled')}
                    </option>
                  ))}
                </select>
              </label>
              {example && columns[i] != null && columns[i] >= 0 && (
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {t('labs.report.exampleCell', 'Row {{line}} · {{value}}', {
                    line: example.line,
                    value: example.cells[columns[i]] || '—',
                  })}
                </p>
              )}
            </div>
          ))}
        </div>
      </details>
      {sections.length > 0 && (
        <div className="space-y-1">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={selection.useSections !== false}
              onChange={(e) =>
                onChange({ ...selection, useSections: e.target.checked })
              }
            />
            {t(
              'labs.report.useSections',
              'Use {{count}} name-only rows as section headings during review',
              { count: sections.length }
            )}
          </label>
          <details className="pl-5 text-muted-foreground">
            <summary className="cursor-pointer">
              {t('labs.report.viewSections', 'View name-only rows')}
            </summary>
            {sections.map(({ line, name }) => (
              <p key={line} className="break-words">
                {line} · {name}
              </p>
            ))}
          </details>
        </div>
      )}
    </div>
  );
}
