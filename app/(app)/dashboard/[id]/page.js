import { createClient } from '../../../../lib/supabaseServer';
import { currentRole, fromRecords } from '../../../../lib/recordSource';
import { loadHardware, screenInfo, screenDims } from '../../../../lib/hardware';
import { BlueprintDiagram } from '../../../../components/BlueprintDiagram';
import { PhotoWithOverlay } from '../../../../components/PhotoWithOverlay';
import { DeleteSurveyButton } from '../../../../components/DeleteSurveyButton';
import { PrintButton, ClientPrintButton } from '../../../../components/PrintButton';
import { ReportCoverPage } from '../../../../components/ReportCoverPage';
import { ArchiveButton } from '../../../../components/ArchiveButton';
import { formatBytes } from '../../../../lib/formatBytes';
import { formatDate, formatDateTime } from '../../../../lib/formatDate';
import { ProjectLinkPicker } from '../../../../components/ProjectLinkPicker';
import { SurveyApprovalPanel } from '../../../../components/SurveyApprovalPanel';
import { CreateCostSheetButton } from '../../../../components/CreateCostSheetButton';
import { costSheetLabel, costSheetTone } from '../../../../lib/costSheetStatus';
import { formatGBP } from '../../../../lib/money';
import { describeSelfSurveyArea } from '../../../../lib/selfSurveyGuide';
import { SurveyChargePanel } from '../../../../components/SurveyChargePanel';
import { canEditRole } from '../../../../lib/roles';
import { BrandBanner } from '../../../../components/BrandBanner';

export const dynamic = 'force-dynamic';

function pill(val) {
  if (val === 'Yes') return <span className="status-pill status-yes">Yes</span>;
  if (val === 'No') return <span className="status-pill status-no">No</span>;
  return <span className="status-pill">—</span>;
}

export default async function ReportPage({ params }) {
  const { id } = await params;
  const supabase = await createClient();
  // Client viewers read client_surveys, with internal fields blank (061).
  const viewerRole = await currentRole(supabase);
  const { data: survey, error } = await fromRecords(supabase, 'surveys', viewerRole)
    .select('*, clients(name)')
    .eq('id', id)
    .single();

  if (error || !survey) {
    return (
      <main>
        <div className="empty-state">Survey not found, or you don't have access to view it.</div>
      </main>
    );
  }

  const { data: { user } } = await supabase.auth.getUser();
  const { data: myProfile } = await supabase.from('profiles').select('full_name, email, role').eq('id', user.id).single();
  const canEdit = canEditRole(myProfile?.role);
  const hw = await loadHardware(supabase);
  const actorName = myProfile?.full_name || myProfile?.email || 'Unknown user';

  // Only same-client projects are offered by the link picker below.
  const { data: linkableProjects } = canEdit && survey.client_id
    ? await supabase.from('projects').select('id, title, reference, site_location, status').eq('kind', 'screens').eq('client_id', survey.client_id).is('archived_at', null).order('created_at', { ascending: false })
    : { data: [] };

  // Signed URLs for photos — the bucket is private, so each photo needs a short-lived link.
  const locationsWithUrls = await Promise.all(
    (survey.locations || []).map(async (loc) => {
      let photoUrl = null;
      if (loc.photo_path) {
        const { data } = await supabase.storage
          .from('survey-photos')
          .createSignedUrl(loc.photo_path, 60 * 60); // 1 hour
        photoUrl = data?.signedUrl || null;
      }
      // Paired with the path so a self survey can caption each photo
      // ("Nearest power socket") from self_survey.photo_labels.
      const additionalPhotos = (
        await Promise.all(
          (loc.additional_photos || []).map(async (path) => {
            const { data } = await supabase.storage.from('survey-photos').createSignedUrl(path, 60 * 60);
            return { path, url: data?.signedUrl || null };
          })
        )
      ).filter((p) => p.url);
      const additionalPhotoUrls = additionalPhotos.map((p) => p.url);
      return { ...loc, photoUrl, additionalPhotoUrls, additionalPhotos };
    })
  );

  // Quotes built from this survey. Archived ones still show here so a
  // withdrawn quote doesn't look like it never existed.
  const { data: costSheets } = await supabase
    .from('cost_sheets')
    .select('id, reference, title, total_price, approval_status, created_at, archived_at')
    .eq('survey_id', id)
    .order('created_at', { ascending: false });

  // Billable because it hasn't gone ahead in 16 weeks (migration 056).
  // Errors, and so shows nothing, until that migration has run.
  const { data: chargeFlag } = canEdit
    ? await supabase.from('survey_charge_flags').select('survey_id, chargeable_from').eq('survey_id', id).maybeSingle()
    : { data: null };

  const attachments = await Promise.all(
    (survey.attachments || []).map(async (a) => {
      const { data } = await supabase.storage.from('survey-photos').createSignedUrl(a.path, 60 * 60);
      return { ...a, url: data?.signedUrl || null };
    })
  );

  return (
    <main>
      <BrandBanner inPage />
      <a className="back-link" href="/dashboard">&larr; Back to Dashboard</a>
      <div className="toolbar no-print">
        {canEdit && <a className="btn btn-ghost" href={`/dashboard/${survey.id}/edit`}>Edit Survey</a>}
        <ClientPrintButton />
        <PrintButton label="Internal PDF" />
        {canEdit && <ArchiveButton table="surveys" recordId={survey.id} archived={Boolean(survey.archived_at)} />}
        {canEdit && (
          <DeleteSurveyButton
            surveyId={survey.id}
            photoPaths={[
              ...(survey.locations || []).map((l) => l.photo_path).filter(Boolean),
              ...(survey.locations || []).flatMap((l) => l.additional_photos || []),
              ...(survey.attachments || []).map((a) => a.path).filter(Boolean),
            ]}
          />
        )}
      </div>

      {survey.archived_at && (
        <div className="archived-banner no-print">
          This survey is archived — it's hidden from the main list. Use Restore to bring it back.
        </div>
      )}

      {survey.survey_kind === 'self' && (
        <div className="self-survey-banner no-print">
          <strong>Client self survey.</strong> Filled in by the client from their tracking link, not by an
          engineer — measurements and wall types are their own. Check the photos before quoting or booking,
          and fill in model, mount type and resourcing via Edit Survey.
        </div>
      )}

      {canEdit && (chargeFlag || survey.charge_status) && (
        <SurveyChargePanel survey={survey} flag={chargeFlag} actorName={actorName} />
      )}

      <ReportCoverPage
        title={survey.survey_kind === 'self' ? 'Site Survey Report (client self survey)' : 'Site Survey Report'}
        siteName={survey.site_location}
        clientName={survey.clients?.name}
        stats={[
          { label: 'Survey date', value: formatDate(survey.survey_date) },
          { label: locationsWithUrls.length === 1 ? 'Screen area' : 'Screen areas', value: locationsWithUrls.length },
          { label: 'Screens', value: locationsWithUrls.reduce((n, a) => n + (Array.isArray(a.screens) ? a.screens.length : 1), 0) },
        ]}
        contents={{
          heading: 'In this report',
          items: locationsWithUrls.map((a, i) => {
            const n = Array.isArray(a.screens) ? a.screens.length : 1;
            const size = screenInfo(hw, a.screen_size)?.label;
            return {
              title: a.area_name || `Area ${i + 1}`,
              detail: [`${n} screen${n === 1 ? '' : 's'}`, size, a.orientation].filter(Boolean).join(' · '),
            };
          }),
        }}
      >
      <div className="panel report-summary" style={{ marginTop: 14 }}>
        <h2 style={{ fontSize: 20 }}>{survey.site_location}{survey.clients?.name ? <span className="client-badge" style={{ marginLeft: 10, verticalAlign: 'middle' }}>{survey.clients.name}</span> : null}</h2>
        <div className="kv-grid" style={{ marginTop: 12 }}>
          <div className="kv internal-only"><div className="k">Engineer</div><div className="v">{survey.engineer_first} {survey.engineer_last}</div></div>
          <div className="kv internal-only"><div className="k">Phone</div><div className="v">{survey.phone}</div></div>
          <div className="kv internal-only"><div className="k">Engineering Company</div><div className="v">{survey.engineer_company || '—'}</div></div>
          <div className="kv"><div className="k">Survey Date</div><div className="v">{formatDate(survey.survey_date)}</div></div>
          <div className="kv"><div className="k">Site Contact</div><div className="v">{survey.site_contact || '—'}</div></div>
          <div className="kv"><div className="k">Address</div><div className="v">{survey.address || '—'}</div></div>
          <div className="kv"><div className="k">Screen Areas</div><div className="v">{locationsWithUrls.length}</div></div>
          <div className="kv internal-only"><div className="k">Engineer Hours (est.)</div><div className="v">{survey.engineer_hours != null ? `${survey.engineer_hours} hr${Number(survey.engineer_hours) === 1 ? '' : 's'}` : '—'}</div></div>
          <div className="kv internal-only"><div className="k">Engineers Required</div><div className="v">{survey.engineer_count || '—'}</div></div>
        </div>
        {survey.additional_info && (
          <div className="kv internal-only" style={{ borderColor: 'var(--accent-cyan)' }}>
            <div className="k">Additional Information</div>
            <div className="v">{survey.additional_info}</div>
          </div>
        )}
        {attachments.length > 0 && (
          <div className="kv" style={{ borderColor: 'var(--accent-cyan)' }}>
            <div className="k">Attachments</div>
            <div className="attachment-list" style={{ marginTop: 6 }}>
              {attachments.map((a, i) => (
                <div className="attachment-row" key={i}>
                  {a.url ? (
                    <a className="attachment-name" href={a.url} target="_blank" rel="noreferrer">{a.name}</a>
                  ) : (
                    <span className="attachment-name">{a.name}</span>
                  )}
                  <span className="attachment-size">{formatBytes(a.size)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {canEdit && (
          <ProjectLinkPicker
            table="surveys"
            recordId={survey.id}
            currentProjectId={survey.project_id}
            currentSiteId={survey.project_site_id}
            projects={linkableProjects || []}
            actorName={actorName}
            recordLabel={`Survey — ${survey.site_location || "Untitled site"}`}
          />
        )}
        {canEdit && survey.edit_history && survey.edit_history.length > 0 && (
          <div className="edit-history no-print">
            <div className="k">Edit History</div>
            <ul>
              {[...survey.edit_history].reverse().map((e, i) => (
                <li key={i}>{e.name} — {formatDateTime(e.edited_at)}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      </ReportCoverPage>

      <SurveyApprovalPanel survey={survey} canEdit={canEdit} />

      <div className="panel no-print">
        <h2>
          Cost sheets
          {(costSheets || []).length > 0 && <span className="panel-count">{costSheets.length}</span>}
        </h2>
        <p className="hint">
          Quotes built from this survey: the areas and screens above come across as priced lines,
          and you adjust them. Cost and margin stay internal — the client only ever sees the price.
        </p>
        {(!costSheets || costSheets.length === 0) && (
          <div className="empty-state">No cost sheet yet.</div>
        )}
        {(costSheets || []).map((cs) => (
          <a className="sub-row" key={cs.id} href={`/cost-sheets/${cs.id}`}>
            <div>
              <div className="site">
                {cs.title || 'Cost sheet'}
                {cs.archived_at ? <span className="client-badge archived-badge">Archived</span> : null}
              </div>
              <div className="meta">
                {cs.reference ? `${cs.reference} · ` : ''}Raised {formatDate(cs.created_at)}
              </div>
            </div>
            <div className="count">
              <span className={`status-pill status-${costSheetTone(cs.approval_status)}`}>
                {costSheetLabel(cs.approval_status)}
              </span>
              <span className="schedule-screens">{formatGBP(cs.total_price)}</span>
            </div>
          </a>
        ))}
        {canEdit && (
          <div className="toolbar" style={{ marginTop: 10, marginBottom: 0 }}>
            <CreateCostSheetButton survey={survey} userId={user.id} />
          </div>
        )}
      </div>

      <h2 className="section-heading" style={{ fontFamily: 'var(--font-display)', fontSize: 15, margin: '20px 0 10px' }}>
        Screen Areas ({locationsWithUrls.length})
      </h2>
      {locationsWithUrls.map((area, i) => {
        const sizeInfo = screenInfo(hw, area.screen_size);
        const { wmm, hmm } = screenDims(hw, area.screen_size, area.custom_w, area.custom_h);
        const screens = area.screens || [];
        return (
          <div className="report-loc" key={i}>
            <div className="print-only print-header">
              <span>{survey.site_location}</span>
              <span>{formatDate(survey.survey_date)}</span>
            </div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, marginBottom: 12 }}>
              Area #{i + 1}{area.area_name ? ' — ' + area.area_name : ''}
              <span className="area-screen-count">{screens.length} screen{screens.length !== 1 ? 's' : ''}{sizeInfo ? ' · ' + sizeInfo.label : ''}</span>
            </div>
            <div className="loc-body">
              <div>
                <div className="kv-grid">
                  <div className="kv"><div className="k">Orientation</div><div className="v">{area.orientation}</div></div>
                  <div className="kv"><div className="k">Model</div><div className="v">{sizeInfo ? sizeInfo.model : '—'}</div></div>
                  <div className="kv"><div className="k">Mount Type</div><div className="v">{area.mount_type === 'Other' ? (area.mount_type_other || 'Other') : (area.mount_type || '—')}</div></div>
                </div>
                <div className="kv"><div className="k">Measurements</div><div className="v">{area.measurements || '—'}</div></div>
                {area.photoUrl && (
                  <PhotoWithOverlay photoSrc={area.photoUrl} overlays={area.screen_overlays} readOnly />
                )}
                {screens.length > 0 && (
                  <div className="report-screens">
                    {screens.map((s, si) => (
                      <div className="report-screen" key={si}>
                        <div className="report-screen-num">Screen {si + 1}</div>
                        <div className="kv-grid">
                          <div className="kv"><div className="k">Power Available</div><div className="v">{pill(s.power)}</div></div>
                          <div className="kv"><div className="k">Data / 4G Available</div><div className="v">{pill(s.data_port)}</div></div>
                        </div>
                        {s.notes && (
                          <div className="kv" style={{ borderColor: 'var(--accent-cyan)' }}>
                            <div className="k">Notes</div>
                            <div className="v">{s.notes}</div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {area.self_survey && (
                  <div className="kv self-survey-details" style={{ borderColor: 'var(--caution)' }}>
                    <div className="k">From the client&apos;s self survey</div>
                    <dl className="intake-answer-list">
                      {describeSelfSurveyArea(area.self_survey).map(([label, value]) => (
                        <div className="intake-answer" key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
                {area.additionalPhotos && area.additionalPhotos.length > 0 && (
                  <>
                    <div className="k" style={{ marginTop: 14, marginBottom: 6 }}>Additional Photos</div>
                    <div className="additional-photos-grid">
                      {area.additionalPhotos.map(({ path, url }, idx) => {
                        const caption = area.self_survey?.photo_labels?.[path];
                        return (
                          <a href={url} target="_blank" rel="noreferrer" key={idx} className="additional-photo-thumb static" title={caption || undefined}>
                            <img src={url} alt={caption || `Additional photo ${idx + 1}`} />
                            {caption && <span className="photo-caption">{caption}</span>}
                          </a>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
              <BlueprintDiagram wmm={wmm} hmm={hmm} orientation={area.orientation} />
            </div>
          </div>
        );
      })}
    </main>
  );
}
