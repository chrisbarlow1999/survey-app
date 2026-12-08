'use client';

import { useEffect, useState } from 'react';
import { createClient } from './supabaseClient';
import { loadEngineers } from './engineers';

// One fetch per page load, shared by every engineer picker on the page.
let pending = null;

export function useEngineers() {
  const [list, setList] = useState([]);
  useEffect(() => {
    let live = true;
    if (!pending) pending = loadEngineers(createClient());
    pending.then((result) => { if (live) setList(result); });
    return () => { live = false; };
  }, []);
  return list;
}
