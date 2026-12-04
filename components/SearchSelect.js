'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';

// A drop-down you can type into. Used wherever the list keeps growing —
// projects and clients — so finding one means typing a few letters rather than
// scrolling a list of hundreds.
//
//   options     [{ value, label, hint?, keywords? }]; hint is a second line
//               (a reference, a site), keywords extra text to match on
//   value       the chosen value ('' for none). Leave it out and pass
//               defaultValue instead to use it inside a plain GET filter form.
//   onChange    called with the new value
//   emptyLabel  what "nothing chosen" is called ("All Clients", "Not linked")
//   name        submits the value with a surrounding <form> (filter bars)
//
// Keyboard: type to filter, up/down to move, Enter to pick, Escape to close.
export function SearchSelect({
  options,
  value,
  defaultValue = '',
  onChange,
  emptyLabel = 'Please select',
  placeholder = 'Type to search…',
  name,
  disabled,
  id,
  className = '',
  ariaLabel,
}) {
  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue || '');
  const current = controlled ? value || '' : inner;
  // In a filter form, "Clear" reloads the page with a new defaultValue while
  // this component stays mounted; follow it.
  useEffect(() => { if (!controlled) setInner(defaultValue || ''); }, [defaultValue, controlled]);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const listId = useId();

  const selected = options.find((o) => String(o.value) === String(current));

  // Every word typed must appear somewhere in the label, hint or keywords.
  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = words.length
      ? options.filter((o) => {
          const hay = `${o.label} ${o.hint || ''} ${o.keywords || ''}`.toLowerCase();
          return words.every((w) => hay.includes(w));
        })
      : options;
    return [{ value: '', label: emptyLabel, empty: true }, ...list];
  }, [options, query, emptyLabel]);

  useEffect(() => { setActive(0); }, [query, open]);

  // A click anywhere else closes it without changing anything.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) close(); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Keep the highlighted row in view while arrowing through a long list.
  useEffect(() => {
    if (!open || !listRef.current) return;
    listRef.current.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]);

  function close() {
    setOpen(false);
    setQuery('');
  }

  function pick(option) {
    const v = option.value === '' ? '' : option.value;
    if (!controlled) setInner(v);
    if (String(v) !== String(current)) onChange?.(v);
    close();
    inputRef.current?.blur();
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((a) => Math.min(matches.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      if (open) {
        e.preventDefault();
        if (matches[active]) pick(matches[active]);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        close();
      }
    } else if (e.key === 'Tab') {
      close();
    }
  }

  return (
    <div className={`search-select ${className}`} ref={wrapRef}>
      {name && <input type="hidden" name={name} value={current} />}
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        autoComplete="off"
        disabled={disabled}
        className="search-select-input"
        // Closed, it reads like a drop-down showing the choice; open, it's a
        // search box.
        value={open ? query : selected ? selected.label : ''}
        placeholder={open ? placeholder : emptyLabel}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={onKeyDown}
      />
      <span className="search-select-caret" aria-hidden="true">▾</span>
      {open && (
        <ul className="search-select-list" id={listId} role="listbox" ref={listRef}>
          {matches.map((o, i) => (
            <li
              key={o.empty ? '__empty' : o.value}
              role="option"
              aria-selected={String(o.value) === String(current)}
              className={`search-select-option${i === active ? ' active' : ''}${o.empty ? ' empty' : ''}${String(o.value) === String(current) ? ' chosen' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }}
              onMouseEnter={() => setActive(i)}
            >
              <span>{o.label}</span>
              {o.hint && <span className="search-select-hint">{o.hint}</span>}
            </li>
          ))}
          {matches.length === 1 && query && <li className="search-select-none">Nothing matches “{query}”</li>}
        </ul>
      )}
    </div>
  );
}
