import { useDeferredValue, useEffect, useState } from 'react';

function App() {
  const [catalog, setCatalog] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [activeCategoryId, setActiveCategoryId] = useState('overview');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search.trim().toLowerCase());
  const [selectedRecordId, setSelectedRecordId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    async function loadCatalog() {
      try {
        const response = await fetch('/data/microservice-catalog.json');
        if (!response.ok) throw new Error(`Unable to load catalog (${response.status})`);
        const payload = await response.json();
        if (!cancelled) setCatalog(payload);
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : 'Unable to load catalog');
      }
    }
    loadCatalog();
    return () => { cancelled = true; };
  }, []);

  const categories = catalog?.categories ?? [];
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const activeCategory = activeCategoryId === 'overview' ? null : (categoryMap.get(activeCategoryId) ?? null);

  const hasSearch = deferredSearch.length > 0;
  const browseCategories = activeCategory ? [activeCategory] : categories;
  const allResults = [];

  for (const category of browseCategories) {
    for (const entry of category.entries) {
      if (!hasSearch || entry.searchText.includes(deferredSearch)) {
        allResults.push({
          ...entry,
          categoryId: category.id,
          categoryName: category.name,
          primaryKey: category.primaryKey,
          secondaryKeys: category.secondaryKeys,
        });
      }
    }
  }

  allResults.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));

  useEffect(() => {
    if (!allResults.length) { setSelectedRecordId(null); return; }
    if (!allResults.some((e) => e.id === selectedRecordId)) setSelectedRecordId(allResults[0].id);
  }, [allResults, selectedRecordId]);

  const selectedRecord = allResults.find((e) => e.id === selectedRecordId) ?? null;
  const totalEntries = categories.reduce((n, c) => n + c.entries.length, 0);
  const totalLinks = categories.reduce((n, c) => n + c.entries.reduce((m, e) => m + e.links.length, 0), 0);

  const assignees = new Set();
  for (const category of categories) {
    for (const entry of category.entries) {
      for (const field of entry.fields) {
        if (/assign|owner/i.test(field.label) && field.value) {
          field.value.split(/[,\n/]/).map(v => v.trim()).filter(Boolean).forEach(v => assignees.add(v));
        }
      }
    }
  }

  const overviewMode = !activeCategory && !hasSearch;
  const tableColumns = activeCategory ? activeCategory.columns : null;
  const showDetail = !!selectedRecord && !overviewMode;

  if (loadError) {
    return (
      <div className="status-screen">
        <div className="status-card">
          <p className="eyebrow">Error</p>
          <h1>Data could not be loaded</h1>
          <p>{loadError}</p>
        </div>
      </div>
    );
  }

  if (!catalog) {
    return (
      <div className="status-screen">
        <div className="status-card">
          <p className="eyebrow">Loading…</p>
          <h1>Preparing the catalog</h1>
          <p>Loading data from the imported spreadsheet.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">

      {/* ── Top toolbar ─────────────────────────────── */}
      <header className="sheets-header">
        <div className="header-brand">
          <svg className="sheets-logo" viewBox="0 0 40 40" fill="none">
            <rect width="40" height="40" rx="4" fill="#0F9D58"/>
            <rect x="9" y="9" width="22" height="22" rx="1" fill="white" fillOpacity="0.15"/>
            <line x1="9" y1="17" x2="31" y2="17" stroke="white" strokeWidth="1.5"/>
            <line x1="9" y1="24" x2="31" y2="24" stroke="white" strokeWidth="1.5"/>
            <line x1="18" y1="9" x2="18" y2="31" stroke="white" strokeWidth="1.5"/>
          </svg>
          <div className="brand-text">
            <h1>SVN Spreadsheet</h1>
            <p>Worksheet-driven catalog</p>
          </div>
        </div>

        <label className="search-box">
          <svg viewBox="0 0 20 20" fill="none">
            <circle cx="8.5" cy="8.5" r="5.75" stroke="#9aa0a6" strokeWidth="1.6"/>
            <path d="M13 13L17.5 17.5" stroke="#9aa0a6" strokeWidth="1.6" strokeLinecap="round"/>
          </svg>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search across all sheets…"
          />
        </label>

        <div className="header-stats">
          <div className="stat-chip"><strong>{categories.length}</strong><span>Sheets</span></div>
          <div className="stat-chip"><strong>{totalEntries}</strong><span>Rows</span></div>
          <div className="stat-chip"><strong>{totalLinks}</strong><span>Links</span></div>
          <div className="stat-chip"><strong>{assignees.size}</strong><span>Owners</span></div>
        </div>
      </header>

      {/* ── Body ────────────────────────────────────── */}
      <div className={`sheets-body${showDetail ? ' has-detail' : ''}`}>

        {/* Spreadsheet area */}
        <div className="spreadsheet-area">
          {overviewMode ? (

            /* ── Overview cards ── */
            <div className="overview-wrap">
              <div className="overview-heading">
                <h2>All Sheets</h2>
                <span>{categories.length} categories &middot; {totalEntries} total records</span>
              </div>
              <div className="overview-grid">
                {categories.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    className="category-card"
                    onClick={() => setActiveCategoryId(category.id)}
                  >
                    <div className="card-top">
                      <svg viewBox="0 0 16 16" fill="none">
                        <rect width="16" height="16" rx="2" fill="#0F9D58"/>
                        <line x1="4" y1="6" x2="12" y2="6" stroke="white" strokeWidth="1.2"/>
                        <line x1="4" y1="9" x2="12" y2="9" stroke="white" strokeWidth="1.2"/>
                        <line x1="4" y1="12" x2="9" y2="12" stroke="white" strokeWidth="1.2"/>
                      </svg>
                      <span className="entry-count">{category.entries.length} rows</span>
                    </div>
                    <h3>{category.name}</h3>
                    {category.description && <p>{category.description}</p>}
                    <div className="col-chips">
                      {category.columns.slice(0, 5).map((col) => (
                        <span key={col.key} className="col-chip">{col.label}</span>
                      ))}
                    </div>
                  </button>
                ))}
              </div>
            </div>

          ) : (

            /* ── Spreadsheet table ── */
            <div className="table-wrapper">
              {hasSearch && !activeCategory && (
                <div className="search-banner">
                  Showing <strong>{allResults.length}</strong> result{allResults.length !== 1 ? 's' : ''} for &ldquo;{search}&rdquo; across all sheets
                </div>
              )}
              <table className="sheet-table">
                <thead>
                  <tr>
                    <th className="row-num-col">&nbsp;</th>
                    {tableColumns ? (
                      tableColumns.map((col) => <th key={col.key}>{col.label}</th>)
                    ) : (
                      <>
                        <th>Sheet</th>
                        <th>Name</th>
                        <th>Key info</th>
                        <th>Links</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {allResults.length ? (
                    allResults.map((entry, index) => (
                      <tr
                        key={entry.id}
                        className={selectedRecordId === entry.id ? 'row-selected' : ''}
                        onClick={() => setSelectedRecordId(entry.id)}
                      >
                        <td className="row-num-col">{index + 1}</td>
                        {tableColumns ? (
                          tableColumns.map((col) => {
                            const field = entry.fields.find((f) => f.key === col.key);
                            return (
                              <td key={col.key}>
                                {field?.urls?.length ? (
                                  <div className="cell-links">
                                    {field.urls.slice(0, 2).map((url) => (
                                      <a key={url} href={url} target="_blank" rel="noreferrer"
                                         onClick={(e) => e.stopPropagation()}>
                                        {url}
                                      </a>
                                    ))}
                                    {field.urls.length > 2 && (
                                      <span className="more-count">+{field.urls.length - 2} more</span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="cell-text">{field?.value ?? ''}</span>
                                )}
                              </td>
                            );
                          })
                        ) : (
                          <>
                            <td><span className="sheet-badge">{entry.categoryName}</span></td>
                            <td><span className="cell-title">{entry.title}</span></td>
                            <td>
                              <div className="highlight-chips">
                                {entry.highlights.map((h) => (
                                  <span key={h.key} className="highlight-chip">
                                    <strong>{h.label}:</strong> {h.value}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td>
                              <div className="cell-links">
                                {entry.links.slice(0, 2).map((link) => (
                                  <a key={link.url} href={link.url} target="_blank" rel="noreferrer"
                                     onClick={(e) => e.stopPropagation()}>
                                    {link.label}
                                  </a>
                                ))}
                              </div>
                            </td>
                          </>
                        )}
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={tableColumns ? tableColumns.length + 1 : 5} className="empty-cell">
                        No records match your search. Try a different term.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ── Detail panel ── */}
        {showDetail && (
          <aside className="detail-panel">
            <div className="detail-header">
              <span className="sheet-badge">{selectedRecord.categoryName}</span>
              <h3>{selectedRecord.title}</h3>
              {selectedRecord.description && <p>{selectedRecord.description}</p>}
            </div>

            {selectedRecord.links.length > 0 && (
              <section className="detail-section">
                <h4>Quick links</h4>
                <div className="detail-link-list">
                  {selectedRecord.links.map((link) => (
                    <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
                      <span>{link.label}</span>
                      <small>{link.url}</small>
                    </a>
                  ))}
                </div>
              </section>
            )}

            <section className="detail-section">
              <h4>All fields</h4>
              <div className="detail-field-list">
                {selectedRecord.fields.map((field) => (
                  <div key={field.key} className="detail-field">
                    <span>{field.label}</span>
                    <FieldValue field={field} />
                  </div>
                ))}
              </div>
            </section>
          </aside>
        )}
      </div>

      {/* ── Sheet tabs ──────────────────────────────── */}
      <footer className="sheet-tabs">
        <div className="tabs-scroll">
          <button
            type="button"
            className={`sheet-tab${activeCategoryId === 'overview' ? ' active' : ''}`}
            onClick={() => setActiveCategoryId('overview')}
          >
            Overview
          </button>
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              className={`sheet-tab${activeCategoryId === category.id ? ' active' : ''}`}
              onClick={() => setActiveCategoryId(category.id)}
            >
              {category.name}
              <em>{category.entries.length}</em>
            </button>
          ))}
        </div>
        <div className="tabs-right">
          {!overviewMode && (
            <span className="row-count">
              {allResults.length} row{allResults.length !== 1 ? 's' : ''}{hasSearch ? ' (filtered)' : ''}
            </span>
          )}
        </div>
      </footer>
    </div>
  );
}

function FieldValue({ field }) {
  if (field.urls.length) {
    return (
      <div className="field-url-list">
        {field.urls.map((url) => (
          <a key={url} href={url} target="_blank" rel="noreferrer">{url}</a>
        ))}
      </div>
    );
  }
  return <p>{field.value || <span className="empty-field">—</span>}</p>;
}

export default App;
