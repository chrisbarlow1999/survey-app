'use client';

import { use, useEffect, useState } from 'react';
import { createClient } from '../../../../../lib/supabaseClient';
import { AttachmentPicker } from '../../../../../components/AttachmentPicker';
import { uploadAttachments, newAttachmentItems } from '../../../../../lib/uploadAttachments';
import { DraftBanner } from '../../../../../components/DraftBanner';
import { loadDraft, clearDraft, useDraftAutosave } from '../../../../../lib/formDraft';
import { CONTENT_TYPES } from '../../../../../lib/projectStatus';

// The client's content request form (migration 068): new artwork, menus,
// promos or video for screens they already have. Separate from the project
// request form at /request/<slug>, and switched on separately, in
// Admin → Request Links.
//
// Everything goes in through submit_content_request(), which only works while
// this client's content form is open and creates one content job at Brief
// Received. Same bot deterrents as the project form; the real backstop is the
// hourly request limit (migration 026).
export default function ContentRequestPage({ params }) {
  const { slug } = use(params);
  const supabase = createClient();

  const [client, setClient] = useState(null);
  const [lookupDone, setLookupDone] = useState(false);
  const [form, setForm] = useState({
    title: '', contentType: '', description: '', whereShown: '', occasion: '',
    dueDate: '', requestedBy: '', requesterEmail: '',
  });
  const [attachments, setAttachments] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [draft, setDraft] = useState(null);
  const [trap, setTrap] = useState('');
  const [openedAt] = useState(() => Date.now());

  const draftKey = `content-request-${slug}`;

  useEffect(() => {
    supabase
      .rpc('get_content_intake_client', { p_slug: slug })
      .then(({ data }) => {
        setClient((Array.isArray(data) ? data[0] : data) || null);
        setLookupDone(true);
      });
  }, [slug]);

  useEffect(() => { setDraft(loadDraft(draftKey)); }, [draftKey]);
  useDraftAutosave(draftKey, { form }, !done);

  function setField(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!form.title.trim() || !form.requestedBy.trim()) {
      setError('Please say what you need and tell us who to contact.');
      return;
    }
    if (trap || Date.now() - openedAt < 3000) {
      setDone(true);
      return;
    }
    setSubmitting(true);
    try {
      const savedAttachments = await uploadAttachments(supabase, attachments);
      const { error: rpcErr } = await supabase.rpc('submit_content_request', {
        p_slug: slug,
        p_request: {
          title: form.title,
          content_type: form.contentType,
          description: form.description,
          where_shown: form.whereShown,
          occasion: form.occasion,
          due_date: form.dueDate || null,
          requested_by: form.requestedBy,
          requester_email: form.requesterEmail,
          attachments: savedAttachments,
        },
      });
      if (rpcErr) throw rpcErr;
      clearDraft(draftKey);
      setDone(true);
    } catch (err) {
      console.error(err);
      setError(
        /too many requests/i.test(err?.message || '')
          ? 'A lot of requests have come in for this account in the last hour. Please try again a little later.'
          : 'Something went wrong sending your request. Please try again.'
      );
    }
    setSubmitting(false);
  }

  if (!lookupDone) {
    return <main><div className="panel"><p className="hint">Loading…</p></div></main>;
  }

  // An unknown link and a closed one look the same.
  if (!client) {
    return (
      <main>
        <div className="panel">
          <h2>Request form unavailable</h2>
          <p className="hint">
            This link isn&apos;t active. Please check the address, or get in touch with your Linney contact
            for an up-to-date one.
          </p>
        </div>
      </main>
    );
  }

  if (done) {
    return (
      <main>
        <div className="panel success-panel">
          <h2>Thank you — your content request has been sent</h2>
          <p className="hint">
            It&apos;s gone through to the content team, who&apos;ll be in touch. When there&apos;s something to
            look at, we&apos;ll send you a link where you can see each piece and approve it.
          </p>
          <button className="btn btn-ghost" onClick={() => window.location.reload()}>Send another request</button>
        </div>
      </main>
    );
  }

  return (
    <main>
      {draft && (
        <DraftBanner
          savedAt={draft.at}
          onRestore={() => { setForm((f) => ({ ...f, ...(draft.data?.form || {}) })); setDraft(null); }}
          onDiscard={() => { clearDraft(draftKey); setDraft(null); }}
        />
      )}
      <form onSubmit={handleSubmit}>
        <div className="honeypot" aria-hidden="true">
          <label htmlFor="company-website">Company website</label>
          <input
            id="company-website"
            type="text"
            name="company_website"
            tabIndex={-1}
            autoComplete="off"
            value={trap}
            onChange={(e) => setTrap(e.target.value)}
          />
        </div>

        <div className="panel">
          <h2>New Content Request — {client.name}</h2>
          <p className="hint">
            Menus, promotions, artwork or video for your screens. Tell us what you need and we&apos;ll come
            back to you. Nothing here needs an account.
          </p>
          <div className="field-row">
            <div className="field" style={{ flex: '3 1 260px' }}>
              <label className="req" htmlFor="creq-title">What do you need?</label>
              <input id="creq-title" value={form.title} onChange={(e) => setField('title', e.target.value)} maxLength={300} placeholder="e.g. Winter menu boards for all stores" />
            </div>
            <div className="field" style={{ flex: '1 1 180px' }}>
              <label htmlFor="creq-type">Type of Content</label>
              <select id="creq-type" value={form.contentType} onChange={(e) => setField('contentType', e.target.value)}>
                <option value="">Not sure</option>
                {CONTENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="field" style={{ flex: '1 1 170px' }}>
              <label htmlFor="creq-due">Needed Live By</label>
              <input id="creq-due" type="date" min="2000-01-01" max="2100-12-31" value={form.dueDate} onChange={(e) => setField('dueDate', e.target.value)} />
            </div>
          </div>
          <div className="field-row">
            <div className="field" style={{ flex: '1 1 100%' }}>
              <label htmlFor="creq-details">The Brief</label>
              <textarea
                id="creq-details"
                value={form.description}
                onChange={(e) => setField('description', e.target.value)}
                maxLength={5000}
                placeholder="What should it say and show? Prices, products, wording, the look you're after."
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field" style={{ flex: '1 1 260px' }}>
              <label htmlFor="creq-where">Where Will It Be Shown?</label>
              <input id="creq-where" value={form.whereShown} onChange={(e) => setField('whereShown', e.target.value)} maxLength={1000} placeholder="e.g. All menu screens in the Leeds and York stores" />
            </div>
            <div className="field" style={{ flex: '1 1 220px' }}>
              <label htmlFor="creq-occasion">Is It For an Event or Campaign?</label>
              <input id="creq-occasion" value={form.occasion} onChange={(e) => setField('occasion', e.target.value)} maxLength={300} placeholder="e.g. Christmas, a race day, a product launch" />
            </div>
          </div>
        </div>

        <div className="panel">
          <h2>Your Details</h2>
          <div className="field-row">
            <div className="field"><label className="req" htmlFor="creq-name">Your Name</label><input id="creq-name" value={form.requestedBy} onChange={(e) => setField('requestedBy', e.target.value)} maxLength={200} /></div>
            <div className="field"><label htmlFor="creq-email">Your Email</label><input id="creq-email" type="email" value={form.requesterEmail} onChange={(e) => setField('requesterEmail', e.target.value)} maxLength={200} /></div>
          </div>
        </div>

        <div className="panel">
          <h2>Files</h2>
          <p className="hint">Logos, brand guidelines, photos, a price list, an example you like — anything that helps.</p>
          <div className="field-row">
            <AttachmentPicker
              attachments={attachments}
              onAdd={(files) => setAttachments((a) => [...a, ...newAttachmentItems(files)])}
              onRemove={(key) => setAttachments((a) => a.filter((x) => x.key !== key))}
              label="Files"
              hint="Up to 10 files, 10MB each."
            />
          </div>
        </div>

        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="actions-row">
          <button className="btn btn-primary" type="submit" disabled={submitting}>
            {submitting ? 'Sending…' : 'Send Content Request'}
          </button>
        </div>
      </form>
    </main>
  );
}
