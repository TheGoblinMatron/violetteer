import { ChoiceButton, FieldInput, FieldSelect } from '../design-system/controls.ts';
import { Button } from '../design-system/index.ts';
import type { ReviewItem, ReviewResult } from '../../shared/api.ts';
import { useEffect, useRef, useState } from 'react';
import { nameLabel, searchKey } from '../../shared/cultivarNames.ts';

const keyOf = (item: ReviewItem) => item.plantId + '-' + item.kind;
const kindLabel = { cyrillic: 'Cyrillic spelling', english: 'English translation' };

function Spelling({ text, other }: { text: string; other: string }) {
  let start = 0;
  let end = text.length;
  let otherEnd = other.length;
  while (start < end && text[start] === other[start]) start++;
  while (end > start && otherEnd > start && text[end - 1] === other[otherEnd - 1]) {
    end--;
    otherEnd--;
  }
  return (
    <>
      {text.slice(0, start)}
      <mark>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

function Editor({
  item,
  save,
  saving,
  reload,
}: {
  item: ReviewItem;
  save: (item: ReviewItem, value: string) => Promise<void>;
  saving: boolean;
  reload: () => void;
}) {
  const spelling = item.kind === 'cyrillic';
  const [draft, setDraft] = useState(item.approved ?? (spelling ? '' : item.options[0]));
  const [error, setError] = useState('');
  const value = draft.trim().normalize('NFC');
  const unchanged = item.approved === value;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !value || unchanged) return;
    setError('');
    try {
      await save(item, value);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section className="review-editor" aria-label="Review proposal">
      <header>
        <small>Catalog listing · Read only</small>
        <h2>
          <a href={`/plant/${item.plantId}`} target="_blank" rel="noreferrer">
            {item.listing} ↗
          </a>
        </h2>
        <div>{[item.regNum && 'AVSA #' + item.regNum, item.hybridizer].filter(Boolean).join(' · ')}</div>
        {item.context && (
          <p>
            {nameLabel(item.context)} · <strong>{item.context.text}</strong>
          </p>
        )}
      </header>
      <form onSubmit={submit}>
        <h3>{kindLabel[item.kind]}</h3>
        {spelling ? (
          <>
            <p>Choose a spelling or enter a correction below.</p>
            <div className="review-options">
              {item.options.map((text, index) => (
                <ChoiceButton
                  key={text}
                  type="button"
                  disabled={saving}
                  aria-pressed={value === text}
                  onClick={() => setDraft(text)}
                >
                  <small>{index === 0 ? 'Stored spelling' : 'Suggested spelling'}</small>
                  <Spelling text={text} other={item.options[1 - index]} />
                </ChoiceButton>
              ))}
            </div>
          </>
        ) : (
          <p>
            Proposed translation · <strong>{item.options[0]}</strong>
          </p>
        )}
        <label htmlFor="grower-value">Name for growers</label>
        <FieldInput
          id="grower-value"
          value={draft}
          required
          maxLength={150}
          disabled={saving}
          placeholder={spelling ? 'Enter a Cyrillic spelling' : 'Enter a translation'}
          onChange={(e) => setDraft(e.target.value)}
        />
        {error && (
          <p role="alert">
            {error}{' '}
            <Button type="button" onClick={reload}>
              Reload queue
            </Button>
          </p>
        )}
        <div className="review-actions">
          {item.approved && !unchanged && (
            <Button type="button" disabled={saving} onClick={() => setDraft(item.approved ?? '')}>
              Reset
            </Button>
          )}
          <Button type="submit" variant="contained" disabled={saving || unchanged || !value}>
            {saving
              ? 'Saving…'
              : unchanged
                ? 'Approved'
                : item.approved || (value && !item.options.includes(value))
                  ? 'Approve correction'
                  : spelling
                    ? 'Approve spelling'
                    : 'Approve translation'}
          </Button>
        </div>
      </form>
      {item.history.length > 0 && (
        <footer>
          <h3>Review history</h3>
          {item.history.map((entry) => (
            <p key={entry.revision}>
              <strong>{entry.value}</strong>
              <small>
                {entry.reviewer} · {new Date(entry.reviewedAt).toLocaleString()}
              </small>
            </p>
          ))}
        </footer>
      )}
    </section>
  );
}

export default function NameReviewQueue({
  initialItems,
  approve,
  onReviewed,
  reload,
}: {
  initialItems: ReviewItem[];
  approve: (item: ReviewItem, value: string) => Promise<ReviewResult>;
  onReviewed: (id: number, names: ReviewResult['names']) => void;
  reload: () => void;
}) {
  const [items, setItems] = useState(initialItems);
  const [reviewed, setReviewed] = useState(false);
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const currentRow = useRef<HTMLButtonElement>(null);
  const pendingCount = items.filter((row) => !row.approved).length;
  const group = items.filter((row) => Boolean(row.approved) === reviewed);
  const key = searchKey(query.replace(/^#/, ''));
  const filtered = group.filter(
    (row) =>
      (!kind || row.kind === kind) &&
      [row.listing, row.regNum, row.hybridizer, row.approved, row.context?.text, ...row.options].some(
        (text) => text && searchKey(text).includes(key),
      ),
  );
  const active = filtered.find((row) => keyOf(row) === selected) ?? filtered[0];
  const activeId = active && keyOf(active);
  useEffect(() => {
    const row = currentRow.current;
    if (row?.parentElement) {
      const list = row.parentElement;
      if (
        row.offsetTop < list.scrollTop ||
        row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight
      ) {
        list.scrollTop = row.offsetTop;
      }
    }
  }, [activeId]);

  async function save(item: ReviewItem, value: string) {
    setSaving(true);
    setNotice('');
    try {
      const result = await approve(item, value);
      const replacements = new Map(result.items.map((row) => [keyOf(row), row]));
      setItems((previous) => previous.map((row) => replacements.get(keyOf(row)) ?? row));
      if (!reviewed) {
        const next = filtered[filtered.indexOf(item) + 1];
        setSelected(next ? keyOf(next) : '');
      }
      setNotice(`Approved “${value}” for ${item.listing}.`);
      onReviewed(item.plantId, result.names);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="review-tools">
        <div className="review-status">
          <Button
            variant="outlined"
            aria-pressed={!reviewed}
            disabled={saving}
            onClick={() => setReviewed(false)}
          >
            Pending {pendingCount}
          </Button>
          <Button
            variant="outlined"
            aria-pressed={reviewed}
            disabled={saving}
            onClick={() => setReviewed(true)}
          >
            Reviewed {items.length - pendingCount}
          </Button>
        </div>
        <FieldSelect
          aria-label="Proposal type"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          disabled={saving}
        >
          <option value="">All proposals ({group.length})</option>
          <option value="cyrillic">
            Cyrillic conflicts ({group.filter((row) => row.kind === 'cyrillic').length})
          </option>
          <option value="english">
            English translations ({group.filter((row) => row.kind === 'english').length})
          </option>
        </FieldSelect>
        <FieldInput
          type="search"
          aria-label="Search proposals"
          placeholder="Name, AVSA # or hybridizer"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          disabled={saving}
        />
      </div>
      {notice && (
        <p className="review-notice" role="status">
          {notice}{' '}
          <Button disabled={saving} onClick={() => setNotice('')}>
            Dismiss
          </Button>
        </p>
      )}
      {active ? (
        <div className="review-body">
          <div className="review-list" aria-label="Proposals">
            {filtered.map((row) => (
              <ChoiceButton
                key={keyOf(row)}
                ref={row === active ? currentRow : null}
                disabled={saving}
                aria-pressed={row === active}
                onClick={() => setSelected(keyOf(row))}
              >
                <strong>{row.listing}</strong>
                <small>
                  {kindLabel[row.kind]} {row.regNum && ' · #' + row.regNum}
                </small>
              </ChoiceButton>
            ))}
          </div>
          <FieldSelect
            className="review-picker"
            aria-label="Choose proposal"
            disabled={saving}
            value={activeId}
            onChange={(e) => setSelected(e.target.value)}
          >
            {filtered.map((row) => (
              <option key={keyOf(row)} value={keyOf(row)}>
                {row.listing} · {kindLabel[row.kind]} {row.regNum && ' · #' + row.regNum}
              </option>
            ))}
          </FieldSelect>
          <Editor
            key={activeId + '-' + active.revision}
            item={active}
            save={save}
            saving={saving}
            reload={reload}
          />
        </div>
      ) : (
        <p role="status">
          {query || kind
            ? 'No proposals match these filters.'
            : reviewed
              ? 'No names reviewed yet.'
              : 'All proposals have been reviewed.'}
        </p>
      )}
    </>
  );
}
