import { createClient } from '../../../lib/supabaseServer';
import { BirthdayForm } from '../../../components/BirthdayForm';

export const dynamic = 'force-dynamic';

// The signed-in person's own account. For now just their birthday, which
// marks the schedule calendar and the office screen (migration 059).
export default async function AccountPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { data: me } = await supabase.from('profiles').select('full_name, email, role').eq('id', user.id).single();
  // Separate, so the page still opens before migration 059 is run.
  const { data: bday, error: bdayErr } = await supabase
    .from('profiles').select('birth_month, birth_day').eq('id', user.id).single();

  const isClient = me?.role === 'client_viewer';

  return (
    <main>
      <h1>My account</h1>
      <div className="panel">
        <h2>{me?.full_name || 'Unnamed'}</h2>
        <p className="hint" style={{ margin: 0 }}>{me?.email || user.email}</p>
      </div>

      {!isClient && (
        <div className="panel">
          <h2>Birthday</h2>
          <p className="hint">
            Add yours and it appears on the team schedule and the office screen&apos;s calendar,
            with your first name only. Day and month only: no year, so no ages. Leave it blank
            if you&apos;d rather it wasn&apos;t shown.
          </p>
          {bdayErr ? (
            <p className="error-text">Birthdays aren&apos;t switched on yet: migration 059 needs running in Supabase.</p>
          ) : (
            <BirthdayForm initialMonth={bday?.birth_month} initialDay={bday?.birth_day} />
          )}
        </div>
      )}
    </main>
  );
}
