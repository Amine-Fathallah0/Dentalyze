import { useId, useState, type KeyboardEvent } from 'react';
import { findPatients, type LoadState } from '../lib/dashboard';
import type { ActivePatientDto } from '../lib/backendApi';

interface PatientSearchProps {
  patients: ActivePatientDto[];
  state: LoadState;
  onOpen: (patient: ActivePatientDto) => void;
}

/** The top bar's search: type a name, pick a patient with the mouse or the arrow keys. */
const PatientSearch = ({ patients, state, onOpen }: PatientSearchProps) => {
  const id = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const results = findPatients(query, patients);
  const showPanel = open && query.trim() !== '';
  const message = state === 'loading' ? 'Loading patients…'
    : state === 'failed' ? 'Patients could not be loaded.'
    : results.length === 0 ? `No patient matches “${query.trim()}”.`
    : results.length === 1 ? '1 patient found' : `${results.length} patients found`;
  const showResults = showPanel && state === 'ready' && results.length > 0;

  const choose = (patient: ActivePatientDto) => {
    setQuery('');
    setOpen(false);
    onOpen(patient);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setQuery('');
      setOpen(false);
      return;
    }
    if (!showResults) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((active + step + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(results[active]);
    }
  };

  return (
    <div className="dashboard-topbar__search" role="search">
      <svg className="dashboard-topbar__search-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <circle cx="11" cy="11" r="8"/>
        <line x1="21" y1="21" x2="16.65" y2="16.65"/>
      </svg>
      <input
        className="dashboard-topbar__search-input"
        type="search"
        placeholder="Find a patient"
        aria-label="Find a patient"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showResults}
        aria-controls={showResults ? `${id}-list` : undefined}
        aria-activedescendant={showResults ? `${id}-${active}` : undefined}
        autoComplete="off"
        value={query}
        onChange={(event) => { setQuery(event.target.value); setActive(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
      />
      <span className="visually-hidden" role="status">{showPanel ? message : ''}</span>
      {showPanel && (
        // Keeps the focus in the field, so a click lands before the panel closes.
        <div className="patient-search__panel" onMouseDown={(event) => event.preventDefault()}>
          {showResults ? (
            <ul className="patient-search__list" role="listbox" id={`${id}-list`} aria-label="Patients">
              {results.map((patient, index) => (
                <li
                  key={patient.id}
                  id={`${id}-${index}`}
                  className="patient-search__option"
                  role="option"
                  aria-selected={index === active}
                  onMouseMove={() => setActive(index)}
                  onClick={() => choose(patient)}
                >
                  <span className="patient-search__name">{patient.patient_name}</span>
                  <span className="patient-search__email">{patient.patient_email}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="patient-search__message" aria-hidden="true">{message}</p>
          )}
        </div>
      )}
    </div>
  );
};

export default PatientSearch;
