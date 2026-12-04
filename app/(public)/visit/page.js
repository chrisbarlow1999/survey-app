'use client';

import { companyOptions, OTHER_COMPANY, resolveCompany } from '../../../lib/engineerCompanies';
import { useEngineerCompanies } from '../../../lib/useEngineerCompanies';

import { useEffect, useState } from 'react';
import { SearchSelect } from '../../../components/SearchSelect';
import { clientOptions } from '../../../lib/searchOptions';
import { createClient } from '../../../lib/supabaseClient';
import { VisitIssueCard } from '../../../components/VisitIssueCard';
import { SignaturePad } from '../../../components/SignaturePad';
import { AttachmentPicker } from '../../../components/AttachmentPicker';
import { uploadAttachments, newAttachmentItems } from '../../../lib/uploadAttachments';
import { compressImage } from '../../../lib/compressImage';
import { SiteNameField } from '../../../components/SiteNameField';
import { DraftBanner } from '../../../components/DraftBanner';
import { loadDraft, clearDraft, useDraftAutosave } from '../../../lib/formDraft';

const DRAFT_KEY = 'visit';

// Photos can't live in a draft (see lib/formDraft.js).
function issueToDraft(issue) {
  const { problemFile, problemPreview, workingFile, workingPreview, ...rest } = issue;
  return rest;
}
function issueFromDraft(issue) {
  return { ...freshIssue(), ...issue, problemFile: null, problemPreview: null, workingFile: null, workingPreview: null };
}

function freshIssue() {
  return {
    id: 'issue_' + Math.random().toString(36).slice(2, 9),
    title: '',
    problemFile: null,
    problemPreview: null,
    fix: '',
    workingFile: null,
    workingPreview: null,
    resolved: '',
  };
}

export default function NewVisitPage() {
  const supabase = createClient();
  const companies = useEngineerCompanies();
  const [form, setForm] = useState({
    engFirst: '', engLast: '', phone: '', date: '', siteLocation: '', address: '', siteContact: '', clientId: '',
    engCompany: '', engCompanyOther: '',
    additionalInfo: '',
  });
  const [clients, setClients] = useState([]);
  const [issues, setIssues] = useState([freshIssue()]);
  const [signatureBlob, setSignatureBlob] = useState(null);
  const [attachments, setAttachments] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [draft, setDraft] = useState(null);

  useEffect(() => {
    supabase.from('clients').select('id, name').order('name').then(({ data }) => {
      if (data) setClients(data);
    });
  }, []);

  useEffect(() => { setDraft(loadDraft(DRAFT_KEY)); }, []);

  useDraftAutosave(
    DRAFT_KEY,
    {
      form,
      issues: issues.map(issueToDraft),
      hadPhotos: issues.some((i) => i.problemFile || i.workingFile),
    },
    !done
  );

  function restoreDraft() {
    setForm(draft.data.form);
    setIssues((draft.data.issues || []).map(issueFromDraft));
    setDraft(null);
  }
  function discardDraft() {
    clearDraft(DRAFT_KEY);
    setDraft(null);
  }

  function setField(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }
  function setIssueField(id, key, value) {
    setIssues((list) => list.map((x) => (x.id === id ? { ...x, [key]: value } : x)));
  }
  function addIssue() {
    setIssues((list) => [...list, freshIssue()]);
  }
  function removeIssue(id) {
    setIssues((list) => list.filter((x) => x.id !== id));
  }
  async function handlePhoto(id, which, file) {
    if (!file) return;
    file = await compressImage(file);
    const fileKey = which === 'problem' ? 'problemFile' : 'workingFile';
    const previewKey = which === 'problem' ? 'problemPreview' : 'workingPreview';
    setIssues((list) => list.map((x) => (
      x.id === id ? { ...x, [fileKey]: file, [previewKey]: URL.createObjectURL(file) } : x
    )));
  }

  async function uploadPhoto(file) {
    const safeName = file.name.replace(/[^\w.\-]/g, '_');
    const path = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;
    const { error: upErr } = await supabase.storage.from('survey-photos').upload(path, file);
    if (upErr) throw upErr;
    return path;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!form.engFirst || !form.engLast || !form.phone || !form.date || !form.siteLocation || !form.clientId || !resolveCompany(form.engCompany, form.engCompanyOther)) {
      setError('Please complete engineer details, phone, date, site name and client.');
      return;
    }
    if (!signatureBlob) {
      setError('Please sign in the box above to confirm the visit before submitting.');
      return;
    }
    setSubmitting(true);
    try {
      // Two photos per issue, uploaded one at a time — a multi-issue visit on
      // site signal can be a lot of uploads, so show progress rather than a
      // silent spinner.
      const photoCount = issues.reduce((n, i) => n + (i.problemFile ? 1 : 0) + (i.workingFile ? 1 : 0), 0);
      let uploaded = 0;
      const nextProgress = () => {
        uploaded += 1;
        setProgress(`Uploading photo ${uploaded} of ${photoCount}…`);
      };

      const savedIssues = [];
      for (const issue of issues) {
        let problemPath = null;
        if (issue.problemFile) {
          nextProgress();
          problemPath = await uploadPhoto(issue.problemFile);
        }
        let workingPath = null;
        if (issue.workingFile) {
          nextProgress();
          workingPath = await uploadPhoto(issue.workingFile);
        }
        savedIssues.push({
          title: issue.title,
          problem_photo_path: problemPath,
          fix: issue.fix,
          working_photo_path: workingPath,
          resolved: issue.resolved,
        });
      }

      setProgress('Uploading attachments…');
      const savedAttachments = await uploadAttachments(supabase, attachments);

      setProgress('Saving…');
      const signaturePath = `signatures/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`;
      const { error: sigErr } = await supabase.storage
        .from('survey-photos')
        .upload(signaturePath, signatureBlob, { contentType: 'image/png' });
      if (sigErr) throw sigErr;

      const { error: insertErr } = await supabase.from('visits').insert({
        engineer_first: form.engFirst,
        engineer_company: resolveCompany(form.engCompany, form.engCompanyOther),
        engineer_last: form.engLast,
        phone: form.phone,
        visit_date: form.date,
        site_location: form.siteLocation,
        client_id: form.clientId,
        address: form.address,
        site_contact: form.siteContact,
        issues: savedIssues,
        additional_info: form.additionalInfo,
        attachments: savedAttachments,
        signature_path: signaturePath,
      });
      if (insertErr) throw insertErr;

      clearDraft(DRAFT_KEY);
      setDone(true);
    } catch (err) {
      console.error(err);
      setError('Something went wrong submitting the visit. Please try again.');
    }
    setProgress('');
    setSubmitting(false);
  }

  if (done) {
    return (
      <main>
        <div className="panel success-panel">
          <h2>Engineer visit submitted</h2>
          <p className="hint">Thanks — this has been sent through to the project team.</p>
          <button className="btn btn-ghost" onClick={() => window.location.reload()}>Submit another</button>
        </div>
      </main>
    );
  }

  return (
    <main>
      {draft && (
        <DraftBanner savedAt={draft.at} hadPhotos={draft.data?.hadPhotos} onRestore={restoreDraft} onDiscard={discardDraft} />
      )}
      <form onSubmit={handleSubmit}>
        <div className="panel">
          <h2>Engineer Details</h2>
          <div className="field-row">
            <div className="field"><label className="req">First Name</label><input value={form.engFirst} onChange={(e) => setField('engFirst', e.target.value)} /></div>
            <div className="field"><label className="req">Last Name</label><input value={form.engLast} onChange={(e) => setField('engLast', e.target.value)} /></div>
            <div className="field"><label className="req">Phone Number</label><input type="tel" value={form.phone} onChange={(e) => setField('phone', e.target.value)} /></div>
            <div className="field">
              <label className="req">Engineering Company</label>
              <select value={form.engCompany} onChange={(e) => setField('engCompany', e.target.value)}>
                <option value="">Choose…</option>
                {companyOptions(companies, form.engCompany).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            {form.engCompany === OTHER_COMPANY && (
              <div className="field">
                <label className="req">Company Name</label>
                <input value={form.engCompanyOther} onChange={(e) => setField('engCompanyOther', e.target.value)} maxLength={80} />
              </div>
            )}
            <div className="field"><label className="req">Visit Date</label><input type="date" min="2000-01-01" max="2100-12-31" value={form.date} onChange={(e) => setField('date', e.target.value)} /></div>
          </div>
          <div className="field-row">
            <div className="field" style={{ flex: 2, minWidth: 240 }}>
              <SiteNameField
                value={form.siteLocation}
                onChange={(v) => setField("siteLocation", v)}
                clientId={form.clientId}
              />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 200 }}>
              <label className="req">Client</label>
              <SearchSelect ariaLabel="Client" value={form.clientId} onChange={(v) => setField('clientId', v)} options={clientOptions(clients)} placeholder="Type the client's name…" />
            </div>
          </div>
          <div className="field-row">
            <div className="field" style={{ flex: 3, minWidth: 240 }}><label>Address</label><input value={form.address} onChange={(e) => setField('address', e.target.value)} /></div>
            <div className="field" style={{ flex: 2, minWidth: 240 }}><label>Site Contact Info</label><input value={form.siteContact} onChange={(e) => setField('siteContact', e.target.value)} /></div>
          </div>
        </div>

        <div className="panel">
          <h2>Issues</h2>
          <p className="hint">Add one entry per fault — a photo of the problem, what you did, and a photo of the screen working.</p>
          {issues.map((issue, i) => (
            <VisitIssueCard
              key={issue.id}
              issue={issue}
              index={i}
              showRemove={i > 0}
              onRemove={() => removeIssue(issue.id)}
              onChange={(key, value) => setIssueField(issue.id, key, value)}
              onPhotoChange={(which, file) => handlePhoto(issue.id, which, file)}
            />
          ))}
          <button type="button" className="btn-add" onClick={addIssue}>+ Add Issue</button>
        </div>

        <div className="panel">
          <h2>Engineer Sign-Off</h2>
          <p className="hint">Sign below to confirm the work above was carried out.</p>
          <SignaturePad onChange={setSignatureBlob} />
        </div>

        <div className="panel">
          <h2>Attachments</h2>
          <p className="hint">Parts lists, reports, or any other supporting files.</p>
          <div className="field-row">
            <AttachmentPicker
              attachments={attachments}
              onAdd={(files) => setAttachments((a) => [...a, ...newAttachmentItems(files)])}
              onRemove={(key) => setAttachments((a) => a.filter((x) => x.key !== key))}
              label="Files"
              hint="PDFs, images, spreadsheets — up to 10MB each."
            />
          </div>
        </div>

        <div className="panel">
          <h2>Additional Information</h2>
          <textarea value={form.additionalInfo} onChange={(e) => setField('additionalInfo', e.target.value)} />
        </div>

        {error && <p className="error-text">{error}</p>}
        {submitting && progress && <p className="hint">{progress}</p>}
        <div className="actions-row">
          <button className="btn btn-primary" type="submit" disabled={submitting}>{submitting ? 'Submitting…' : 'Submit Visit'}</button>
        </div>
      </form>
    </main>
  );
}
