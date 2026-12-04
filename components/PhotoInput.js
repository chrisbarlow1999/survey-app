'use client';

// Two ways to add a photo on the engineer forms: straight from the camera, or
// from the phone's gallery.
//
// A plain <input type="file" accept="image/*"> leaves it to the phone, and
// many Android phones only offer the gallery — especially when several files
// are allowed, which hides the camera option entirely. So "Take photo" is its
// own input with capture="environment" (opens the rear camera directly), and
// "Choose from phone" is a normal picker. On a laptop both just open the file
// chooser.
//
// onFiles gets the FileList; the inputs are cleared afterwards so the same
// photo can be picked again.
export function PhotoInput({ onFiles, multiple = false, takeLabel = 'Take photo', chooseLabel = 'Choose from phone' }) {
  function handle(e) {
    const files = e.target.files;
    if (files && files.length) onFiles(files);
    e.target.value = '';
  }
  return (
    <div className="photo-input">
      <label className="btn btn-primary photo-input-btn">
        <input type="file" accept="image/*" capture="environment" className="visually-hidden" onChange={handle} />
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
          <circle cx="12" cy="13" r="3.5" />
        </svg>
        {takeLabel}
      </label>
      <label className="btn btn-ghost photo-input-btn">
        <input type="file" accept="image/*" multiple={multiple} className="visually-hidden" onChange={handle} />
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="1.5" />
          <path d="M3 16l5-5 4 4 3-3 6 6" />
          <circle cx="15.5" cy="9.5" r="1.5" />
        </svg>
        {chooseLabel}
      </label>
    </div>
  );
}
