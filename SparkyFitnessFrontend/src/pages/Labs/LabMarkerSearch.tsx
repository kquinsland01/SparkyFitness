import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LAB_MARKER_NAME_MAX_LENGTH,
  buildLabPickerOptions,
  labPresetName,
  type LabMarker,
  type LabMarkerLabels,
} from '@workspace/shared';
import { Input } from '@/components/ui/input';

/** A marker picked in the search: a built-in one, one of the user's own, or a new one. */
export type LabMarkerSearchChoice =
  | { kind: 'builtin'; key: string; name: string }
  | { kind: 'custom'; id: string; name: string }
  | { kind: 'new'; name: string };

export function MarkerKind({ kind }: { kind: LabMarkerSearchChoice['kind'] }) {
  const { t } = useTranslation();
  return (
    <span className="ml-2 inline-block rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">
      {kind === 'builtin'
        ? t('labs.report.builtin', 'Built-in')
        : kind === 'new'
          ? t('labs.report.new', 'New custom')
          : t('labs.report.custom', 'Custom')}
    </span>
  );
}

interface LabMarkerSearchProps {
  markers: LabMarker[];
  labels: LabMarkerLabels;
  onChoose: (choice: LabMarkerSearchChoice) => void;
  /** Text the search starts with, such as the name read from a report. */
  initialQuery?: string;
  autoFocus?: boolean;
}

/**
 * Searches the user's own markers and the built-in ones, and offers the typed
 * name as a new marker when no marker has that name.
 */
const LabMarkerSearch = ({
  markers,
  labels,
  onChoose,
  initialQuery = '',
  autoFocus = true,
}: LabMarkerSearchProps) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState(initialQuery);

  const options = useMemo(
    () => buildLabPickerOptions(markers, query, labels),
    [markers, query, labels]
  );

  const nameCounts = new Map<string, number>();
  for (const option of options) {
    const name = (
      option.kind === 'custom'
        ? option.marker.name
        : labPresetName(option.preset, labels)
    ).toLowerCase();
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  const typed = query.trim();
  const canCreate = typed !== '' && !nameCounts.has(typed.toLowerCase());

  return (
    <div className="space-y-2">
      <Input
        autoFocus={autoFocus}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t(
          'labs.searchPlaceholder',
          'Search markers (HbA1c, LDL, ...)'
        )}
        aria-label={t('labs.searchPlaceholder', 'Search markers')}
      />
      <ul className="max-h-56 overflow-y-auto rounded-md border divide-y">
        {options.map((option) => {
          const name =
            option.kind === 'custom'
              ? option.marker.name
              : labPresetName(option.preset, labels);
          return (
            <li
              key={
                option.kind === 'custom' ? option.marker.id : option.preset.key
              }
            >
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-sm hover:bg-accent"
                onClick={() =>
                  onChoose(
                    option.kind === 'custom'
                      ? {
                          kind: 'custom',
                          id: option.marker.markerId as string,
                          name,
                        }
                      : { kind: 'builtin', key: option.preset.key, name }
                  )
                }
              >
                {name}
                <span
                  aria-hidden="true"
                  className="ml-2 text-muted-foreground text-xs"
                >
                  {option.kind === 'custom'
                    ? (option.marker.latest?.unit ?? option.marker.unit)
                    : option.preset.unit}
                </span>
                <span aria-hidden={nameCounts.get(name.toLowerCase()) === 1}>
                  <MarkerKind
                    kind={option.kind === 'custom' ? 'custom' : 'builtin'}
                  />
                </span>
              </button>
            </li>
          );
        })}
        {canCreate && typed.length > LAB_MARKER_NAME_MAX_LENGTH && (
          <li role="alert" className="p-2 text-sm text-destructive">
            {t(
              'labs.report.nameLength',
              'Use at most {{max}} characters for a custom name.',
              { max: LAB_MARKER_NAME_MAX_LENGTH }
            )}
          </li>
        )}
        {canCreate && typed.length <= LAB_MARKER_NAME_MAX_LENGTH && (
          <li>
            <button
              type="button"
              className="w-full px-3 py-2 text-left text-sm font-medium hover:bg-accent"
              onClick={() => onChoose({ kind: 'new', name: typed })}
            >
              {t('labs.createCustom', 'Add "{{name}}" as a new marker', {
                name: typed,
              })}
            </button>
          </li>
        )}
        {options.length === 0 && !canCreate && (
          <li className="px-3 py-2 text-sm text-muted-foreground">
            {t('labs.noMatches', 'No matching markers')}
          </li>
        )}
      </ul>
    </div>
  );
};

export default LabMarkerSearch;
